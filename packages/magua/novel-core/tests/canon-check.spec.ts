import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkCanonEntries, NovelLibrary, parseChineseNumber } from '../src/index.ts'
import type { CanonEntry } from '../src/types.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-canon-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function entry(overrides: Partial<CanonEntry> & Pick<CanonEntry, 'id' | 'name'>): CanonEntry {
  return {
    bookId: 'book',
    kind: 'fact',
    detail: '',
    createdAt: '2026-12-05T00:00:00.000Z',
    ...overrides,
  }
}

describe('parseChineseNumber', () => {
  it('parses Chinese and Arabic counts used by canon claims', () => {
    expect(parseChineseNumber('七')).toBe(7)
    expect(parseChineseNumber('十二')).toBe(12)
    expect(parseChineseNumber('二十三')).toBe(23)
    expect(parseChineseNumber('一百零三')).toBe(103)
    expect(parseChineseNumber('两千')).toBe(2000)
    expect(parseChineseNumber('一万二千')).toBe(12000)
    expect(parseChineseNumber('2026')).toBe(2026)
    expect(parseChineseNumber('不是数字')).toBeNull()
  })
})

describe('checkCanonEntries', () => {
  it('reports a numeric canon claim that differs from the chapter', () => {
    const entries = [entry({ id: 'a', name: '陈默', detail: '送信人，七封信' })]
    const issues = checkCanonEntries(entries, '陈默手里有六封信。')
    expect(issues.some(issue => issue.kind === 'number-conflict')).toBe(true)
    const conflict = issues.find(issue => issue.kind === 'number-conflict')
    expect(conflict?.message).toContain('七封')
    expect(conflict?.message).toContain('六封')
    expect(conflict?.evidence).toContain('六封信')
  })

  it('accepts matching counts and ignores other subjects', () => {
    const entries = [entry({ id: 'a', name: '陈默', detail: '七封信' })]
    expect(checkCanonEntries(entries, '陈默还有七封信。')).toEqual([])
    expect(checkCanonEntries(entries, '陈默有七封信，只剩六封。')).toEqual([])
    expect(checkCanonEntries(entries, '路人说只剩六封信。')).toEqual([])
  })

  it('reports aliases and base names shared by two entries', () => {
    const entries = [
      entry({ id: 'a', name: '陈默', aliases: ['唐三'] }),
      entry({ id: 'b', name: '唐三' }),
      entry({ id: 'c', name: '陈默（主角）' }),
    ]
    const issues = checkCanonEntries(entries, '')
    expect(issues.filter(issue => issue.kind === 'alias-collision')).toHaveLength(2)
    expect(issues.some(issue => issue.message.includes('唐三'))).toBe(true)
    expect(issues.some(issue => issue.message.includes('陈默'))).toBe(true)
  })

  it('reports conflicting numbers across entries that share a subject', () => {
    const entries = [
      entry({ id: 'a', name: '陈默', detail: '七封信' }),
      entry({ id: 'b', name: '陈默（主角）', detail: '八封信' }),
      entry({ id: 'c', name: '路人', detail: '八封信' }),
    ]
    const issues = checkCanonEntries(entries, '')
    expect(issues.filter(issue => issue.kind === 'conflict')).toHaveLength(1)
    const conflict = issues.find(issue => issue.kind === 'conflict')
    expect(conflict?.message).toContain('七封')
    expect(conflict?.message).toContain('八封')
    expect(conflict?.evidence).toContain('陈默: 七封信')
  })

  it('reports a canon state that the chapter reverses', () => {
    const issues = checkCanonEntries([entry({ id: 'a', name: '断桩', detail: '断桩还活着' })], '断桩已经死了。')
    const state = issues.find(issue => issue.kind === 'state-conflict')
    expect(state?.message).toContain('生死')
    expect(state?.message).toContain('本章写相反状态')
    expect(state?.evidence).toBe('断桩已经死了')
  })

  it('accepts matching or changing prose states', () => {
    const entries = [entry({ id: 'a', name: '断桩', detail: '断桩还活着' })]
    expect(checkCanonEntries(entries, '断桩还活着。').filter(issue => issue.kind === 'state-conflict')).toEqual([])
    expect(checkCanonEntries(entries, '断桩变成了尸体。').filter(issue => issue.kind === 'state-conflict')).toEqual([])
  })

  it('reports reversed timeline order across timeline entries', () => {
    const entries = [
      entry({ id: 'p', name: '唐三', detail: '主角' }),
      entry({ id: 'q', name: '小舞', detail: '女主' }),
      entry({ id: 'a', name: '唐三拜师', kind: 'timeline', detail: '唐三先于小舞拜师' }),
      entry({ id: 'b', name: '小舞拜师', kind: 'timeline', detail: '小舞先于唐三拜师' }),
    ]
    const timeline = checkCanonEntries(entries, '').filter(issue => issue.kind === 'timeline-conflict')
    expect(timeline).toHaveLength(1)
    expect(timeline[0]?.message).toContain('唐三先于小舞拜师')
    expect(timeline[0]?.message).toContain('相反顺序')
    expect(timeline[0]?.evidence).toContain('小舞拜师: 小舞先于唐三拜师')
  })

  it('reports a timeline order that the chapter reverses', () => {
    const entries = [
      entry({ id: 'p', name: '唐三', detail: '主角' }),
      entry({ id: 'q', name: '小舞', detail: '女主' }),
      entry({
        id: 'a',
        name: '唐三拜师',
        kind: 'timeline',
        detail: '唐三先于小舞拜师',
        aliases: ['拜师'],
      }),
    ]
    const issues = checkCanonEntries(entries, '小舞先于唐三拜师。')
    const timeline = issues.filter(issue => issue.kind === 'timeline-conflict')
    expect(timeline).toHaveLength(1)
    expect(timeline[0]?.message).toContain('本章写相反顺序')
    expect(timeline[0]?.evidence).toBe('小舞先于唐三拜师')
  })

  it('accepts matching timeline order and different events', () => {
    const entities = [
      entry({ id: 'p', name: '唐三', detail: '主角' }),
      entry({ id: 'q', name: '小舞', detail: '女主' }),
    ]
    const entryA = entry({
      id: 'a',
      name: '唐三拜师',
      kind: 'timeline',
      detail: '唐三先于小舞拜师',
      aliases: ['拜师'],
    })
    expect(checkCanonEntries([...entities, entryA], '唐三先于小舞拜师。'))
      .not.toContainEqual(expect.objectContaining({ kind: 'timeline-conflict' }))
    expect(checkCanonEntries([...entities, entryA], '小舞先于唐三离开。'))
      .not.toContainEqual(expect.objectContaining({ kind: 'timeline-conflict' }))
    const fact = entry({ id: 'f', name: '旧事', detail: '唐三先于小舞拜师' })
    expect(checkCanonEntries([...entities, fact], '小舞先于唐三拜师。'))
      .not.toContainEqual(expect.objectContaining({ kind: 'timeline-conflict' }))
  })

  it('reports an entry without a detail as information', () => {
    const issues = checkCanonEntries([entry({ id: 'a', name: '空条目' })], '')
    expect(issues).toMatchObject([{ kind: 'empty-detail', severity: 'info' }])
  })

  it('reports opposite life states across entries that share a subject', () => {
    const entries = [
      entry({ id: 'a', name: '断桩', detail: '断桩还活着' }),
      entry({ id: 'b', name: '断桩之死', aliases: ['断桩'], detail: '断桩已经死了' }),
    ]
    const issues = checkCanonEntries(entries, '')
    const state = issues.find(issue => issue.kind === 'state-conflict')
    expect(state?.message).toContain('生死')
    expect(state?.evidence).toContain('还活着')
    expect(state?.evidence).toContain('已经死了')
  })

  it('does not treat a negated verb as the positive state', () => {
    const issues = checkCanonEntries([
      entry({ id: 'a', name: '陈默', detail: '陈默同意' }),
      entry({ id: 'b', name: '陈默（二）', aliases: ['陈默'], detail: '陈默不同意' }),
    ], '')
    expect(issues.some(issue => issue.kind === 'state-conflict')).toBe(true)
  })

  it('ignores state words for other subjects, same side, and mixed entries', () => {
    expect(checkCanonEntries([
      entry({ id: 'a', name: '断桩', detail: '断桩还活着' }),
      entry({ id: 'b', name: '陈默', detail: '陈默已经死了' }),
    ], '')).toEqual([])
    expect(checkCanonEntries([
      entry({ id: 'a', name: '断桩', detail: '断桩还活着' }),
      entry({ id: 'b', name: '断桩（二）', aliases: ['断桩'], detail: '断桩尚在' }),
    ], '').filter(issue => issue.kind === 'state-conflict')).toEqual([])
    expect(checkCanonEntries([
      entry({ id: 'a', name: '断桩', detail: '断桩先活着，后来死了' }),
      entry({ id: 'b', name: '断桩（二）', aliases: ['断桩'], detail: '断桩还活着' }),
    ], '').filter(issue => issue.kind === 'state-conflict')).toEqual([])
  })

  it('reports opposite possession states for the same subject and item', () => {
    const issues = checkCanonEntries([
      entry({ id: 'a', name: '唐三', detail: '唐三持有佛怒唐莲' }),
      entry({ id: 'b', name: '唐三（二）', aliases: ['唐三'], detail: '唐三未持有佛怒唐莲' }),
    ], '')
    const state = issues.find(issue => issue.kind === 'state-conflict')
    expect(state?.message).toContain('持有')
    expect(state?.message).toContain('佛怒唐莲')
  })

  it('does not compare possession of different items', () => {
    expect(checkCanonEntries([
      entry({ id: 'a', name: '唐三', detail: '唐三持有佛怒唐莲' }),
      entry({ id: 'b', name: '唐三（二）', aliases: ['唐三'], detail: '唐三未持有昊天锤' }),
    ], '').filter(issue => issue.kind === 'state-conflict')).toEqual([])
  })

  it('reports a prose possession contradiction for the same item', () => {
    const issues = checkCanonEntries([
      entry({ id: 'a', name: '唐三', detail: '唐三持有佛怒唐莲' }),
    ], '唐三未持有佛怒唐莲。')
    expect(issues.some(issue => issue.kind === 'state-conflict'
      && issue.evidence?.includes('未持有佛怒唐莲'))).toBe(true)
  })

  it('skips a prose possession change', () => {
    expect(checkCanonEntries([
      entry({ id: 'a', name: '唐三', detail: '唐三持有佛怒唐莲' }),
    ], '唐三把佛怒唐莲丢了。').filter(issue => issue.kind === 'state-conflict')).toEqual([])
  })
})

describe('NovelLibrary.checkCanon', () => {
  it('checks the current chapter against the stored canon', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '陈默手里有六封信。',
      baseRevision: 1,
      source: 'author',
    })
    await library.addCanon(book.id, { kind: 'fact', name: '陈默', detail: '七封信' })
    const result = await library.checkCanon(book.id, chapter.id)
    expect(result.checkedEntries).toBe(1)
    const issue = result.issues.find(item => item.kind === 'number-conflict')
    expect(issue).toMatchObject({
      chapterId: chapter.id,
      chapterTitle: '第一章',
      chapterOrder: 1,
    })
    expect(result.checkedAt).not.toBe('')
  })
})
