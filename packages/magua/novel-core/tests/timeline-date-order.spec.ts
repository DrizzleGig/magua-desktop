import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-timeline-date-order-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function seed(library: NovelLibrary, tangDate: string, xiaoDate: string): Promise<string> {
  const book = await library.createBook({ title: '长夜' })
  await library.createChapter(book.id, { title: '第一章' })
  await library.addCanon(book.id, { kind: 'entity', name: '唐三', detail: '主角' })
  await library.addCanon(book.id, { kind: 'entity', name: '小舞', detail: '女主' })
  await library.addCanon(book.id, {
    kind: 'timeline',
    name: '唐三拜师',
    detail: `${tangDate} 唐三先于小舞拜师`,
  })
  await library.addCanon(book.id, {
    kind: 'timeline',
    name: '小舞拜师',
    detail: `${xiaoDate} 小舞拜师`,
  })
  return book.id
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('timeline date order checks', () => {
  it('reports a claim whose date order is reversed', async () => {
    const library = await makeLibrary()
    const bookId = await seed(library, '2020-05-01', '2020-04-01')
    const result = await library.checkCanon(bookId)
    const order = result.issues.filter(issue => issue.kind === 'timeline-date-order')
    expect(order).toHaveLength(1)
    expect(order[0]?.entryName).toBe('唐三拜师')
    expect(order[0]?.message).toContain('2020-05-01')
    expect(order[0]?.message).toContain('2020-04-01')
  }, 15_000)

  it('keeps a claim whose date order agrees', async () => {
    const library = await makeLibrary()
    const bookId = await seed(library, '2020-03-01', '2020-04-01')
    const result = await library.checkCanon(bookId)
    expect(result.issues.filter(issue => issue.kind === 'timeline-date-order')).toEqual([])
  }, 15_000)

  it('reports a cycle of explicit before claims', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await library.createChapter(book.id, { title: '第一章' })
    await library.addCanon(book.id, { kind: 'timeline', name: '甲事件', detail: '甲事件先于乙事件发生' })
    await library.addCanon(book.id, { kind: 'timeline', name: '乙事件', detail: '乙事件先于丙事件发生' })
    await library.addCanon(book.id, { kind: 'timeline', name: '丙事件', detail: '丙事件先于甲事件发生' })

    const result = await library.checkCanon(book.id)
    const cycles = result.issues.filter(issue => issue.kind === 'timeline-order-cycle')
    expect(cycles).toHaveLength(1)
    expect(cycles[0]?.message).toContain('甲事件')
    expect(cycles[0]?.message).toContain('乙事件')
    expect(cycles[0]?.message).toContain('丙事件')
    expect(cycles[0]?.message).toContain('→')
  }, 15_000)

  it('reports a reversed claim written with Chinese dates', async () => {
    const library = await makeLibrary()
    const bookId = await seed(library, '二〇二〇年五月一日', '二〇二〇年四月一日')
    const result = await library.checkCanon(bookId)
    const order = result.issues.filter(issue => issue.kind === 'timeline-date-order')
    expect(order).toHaveLength(1)
    expect(order[0]?.entryName).toBe('唐三拜师')
    expect(order[0]?.message).toContain('二〇二〇年五月一日')
    expect(order[0]?.message).toContain('二〇二〇年四月一日')
  }, 15_000)
})
