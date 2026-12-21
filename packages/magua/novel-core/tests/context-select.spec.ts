import { describe, expect, it } from 'vitest'
import { selectContext, selectRecentChapterSummaries } from '../src/index.ts'
import type { CanonEntry, ChapterMeta, Material } from '../src/types.ts'

function material(
  id: string,
  title: string,
  kind: Material['kind'],
  updatedAt: string,
  bookId: string | null = 'b1',
  body = title,
): Material {
  return { id, title, body, bookId, ...(kind === undefined ? {} : { kind }), createdAt: updatedAt, updatedAt }
}

function entry(id: string, name: string, createdAt: string): CanonEntry {
  return { id, bookId: 'b1', kind: 'entity', name, detail: '', createdAt }
}

describe('selectContext', () => {
  it('ranks canon and memories mentioned by the chapter and exposes reasons', () => {
    const selection = selectContext({
      title: '第一章',
      content: '陈默走到断桩前。',
      bookId: 'b1',
      materials: [
        material('m1', '无关记忆', 'memory', '2026-12-05T06:00:00.000Z', 'b1', '城门'),
        material('m2', '陈默的师父', 'memory', '2026-12-04T01:00:00.000Z', 'b1', '陈默七年前拜师'),
      ],
      canonEntries: [
        entry('c1', '无关角色', '2026-12-05T06:00:00.000Z'),
        entry('c2', '陈默', '2026-12-04T01:00:00.000Z'),
        entry('c3', '断桩', '2026-12-04T02:00:00.000Z'),
      ],
    })
    expect(selection.canonEntries.slice(0, 2).map(item => item.name)).toEqual(['陈默', '断桩'])
    expect(selection.memories[0]?.title).toBe('陈默的师父')
    expect(selection.reasons.m2).toContain('陈默')
    expect(selection.reasons.c2).toContain('陈默')
  })

  it('boosts the chapter focus character without title or prose mentions', () => {
    const selection = selectContext({
      title: '第一章',
      content: '雨停了。',
      bookId: 'b1',
      focus: '唐三',
      materials: [
        material('m1', '无关记忆', 'memory', '2026-12-05T06:00:00.000Z', 'b1', '城门'),
        material('m2', '唐门旧事', 'memory', '2026-12-04T01:00:00.000Z', 'b1', '唐三在唐门长大'),
      ],
      canonEntries: [
        entry('c1', '无关角色', '2026-12-05T06:00:00.000Z'),
        entry('c2', '唐三', '2026-12-04T01:00:00.000Z'),
      ],
    })
    expect(selection.canonEntries[0]?.name).toBe('唐三')
    expect(selection.memories[0]?.id).toBe('m2')
    expect(selection.reasons.c2).toContain('唐三')
    expect(selection.reasons.m2).toContain('唐三')
  })

  it('boosts multiple focus characters separated by punctuation', () => {
    const selection = selectContext({
      title: '第二章',
      content: '雨停了。',
      bookId: 'b1',
      focus: '唐三，小舞、无关',
      materials: [],
      canonEntries: [
        entry('c1', '路人', '2026-12-05T06:00:00.000Z'),
        entry('c2', '唐三', '2026-12-04T01:00:00.000Z'),
        entry('c3', '小舞', '2026-12-03T01:00:00.000Z'),
      ],
    })
    expect(selection.canonEntries.slice(0, 2).map(item => item.name)).toEqual(['唐三', '小舞'])
    expect(selection.reasons.c2).toContain('唐三')
    expect(selection.reasons.c3).toContain('小舞')
  })

  it('ranks a primary focus above a newer secondary focus', () => {
    const selection = selectContext({
      title: '第一章',
      content: '雨停了。',
      bookId: 'b1',
      focus: '次:小舞，主:唐三',
      materials: [
        material('m1', '小舞的近况', 'memory', '2026-12-05T06:00:00.000Z', 'b1', '小舞在史莱克'),
        material('m2', '唐三的旧事', 'memory', '2026-12-01T06:00:00.000Z', 'b1', '唐三在唐门'),
      ],
      canonEntries: [
        entry('c1', '路人', '2026-12-06T00:00:00.000Z'),
        entry('c2', '小舞', '2026-12-05T00:00:00.000Z'),
        entry('c3', '唐三', '2026-12-01T00:00:00.000Z'),
      ],
    })
    expect(selection.canonEntries.slice(0, 2).map(item => item.name)).toEqual(['唐三', '小舞'])
    expect(selection.memories[0]?.id).toBe('m2')
    expect(selection.reasons.c3).toContain('唐三')
    expect(selection.reasons.c2).toContain('小舞')
    expect(selection.reasons.m2).toContain('唐三')
    expect(selection.reasons.m1).toContain('小舞')
  })

  it('treats a plain focus term as primary and orders focus reasons primary-first', () => {
    const selection = selectContext({
      title: '第二章',
      content: '雨停了。',
      bookId: 'b1',
      focus: '小舞，次:唐三',
      materials: [
        material('m1', '三舞同框', 'memory', '2026-12-04T06:00:00.000Z', 'b1', '唐三与小舞'),
      ],
      canonEntries: [
        entry('c1', '唐三', '2026-12-05T00:00:00.000Z'),
        entry('c2', '小舞', '2026-12-01T00:00:00.000Z'),
        entry('c3', '唐三与小舞', '2026-12-02T00:00:00.000Z'),
      ],
    })
    expect(selection.canonEntries.map(item => item.name)).toEqual(['小舞', '唐三与小舞', '唐三'])
    expect(selection.reasons.c3).toEqual(['小舞', '唐三'])
    expect(selection.memories[0]?.id).toBe('m1')
    expect(selection.reasons.m1).toEqual(['小舞', '唐三'])
  })

  it('puts a pinned memory ahead of a matched unpinned memory', () => {
    const selection = selectContext({
      title: '第一章',
      content: '陈默走到断桩前。',
      bookId: 'b1',
      materials: [
        { ...material('pin', '无关记忆', 'memory', '2026-12-01T00:00:00.000Z', 'b1', '城门'), pinned: true },
        material('m2', '陈默的师父', 'memory', '2026-12-04T01:00:00.000Z', 'b1', '陈默七年前拜师'),
      ],
      canonEntries: [entry('c2', '陈默', '2026-12-04T01:00:00.000Z')],
    })
    expect(selection.memories.map(item => item.id)).toEqual(['pin', 'm2'])
    expect(selection.reasons.m2).toContain('陈默')
  })

  it('excludes ids for one chapter without touching the library', () => {
    const selection = selectContext({
      title: '第一章',
      bookId: 'b1',
      materials: [
        material('m1', '一', 'memory', '2026-12-05T06:00:00.000Z'),
        material('m2', '二', 'memory', '2026-12-04T01:00:00.000Z'),
      ],
      canonEntries: [entry('c1', '甲', '2026-12-05T00:00:00.000Z'), entry('c2', '乙', '2026-12-04T00:00:00.000Z')],
      excludeMaterialIds: ['m1'],
      excludeCanonIds: ['c1'],
    })
    expect(selection.memories.map(item => item.id)).toEqual(['m2'])
    expect(selection.canonEntries.map(item => item.id)).toEqual(['c2'])
  })

  it('force-includes ids for one chapter', () => {
    const selection = selectContext({
      title: '第一章',
      bookId: 'b1',
      materials: [
        material('new', '新记忆', 'memory', '2026-12-05T06:00:00.000Z'),
        material('old', '旧记忆', 'memory', '2026-12-01T00:00:00.000Z', 'b1', '城门的钥匙'),
      ],
      canonEntries: [entry('c1', '甲', '2026-12-05T00:00:00.000Z'), entry('c2', '乙', '2026-12-04T00:00:00.000Z')],
      includeMaterialIds: ['old'],
      includeCanonIds: ['c2'],
    })
    expect(selection.memories[0]?.id).toBe('old')
    expect(selection.canonEntries[0]?.id).toBe('c2')
  })

  it('falls back to newest items and excludes the summary', () => {
    const selection = selectContext({
      title: '第一章',
      bookId: 'b1',
      materials: [
        material('summary', '第一章 摘要', 'memory', '2026-12-05T06:00:00.000Z'),
        material('summary-global', '第一章 摘要', 'memory', '2026-12-05T07:00:00.000Z', null),
        material('m1', '一', 'memory', '2026-12-04T01:00:00.000Z'),
        material('m2', '二', 'memory', '2026-12-04T02:00:00.000Z'),
      ],
      canonEntries: [],
    })
    expect(selection.summary?.id).toBe('summary')
    expect(selection.memories.map(item => item.id)).toEqual(['m2', 'm1'])
    expect(selection.reasons).toEqual({})
  })

  it('keeps other books out while allowing library-wide materials', () => {
    const selection = selectContext({
      title: '第一章',
      bookId: 'b1',
      materials: [
        material('other', '别的书', 'memory', '2026-12-05T06:00:00.000Z', 'b2'),
        material('shared', '共享', 'memory', '2026-12-04T01:00:00.000Z', null),
      ],
      canonEntries: [],
    })
    expect(selection.memories.map(item => item.id)).toEqual(['shared'])
  })

  it('excludes archived materials and puts pinned memories first', () => {
    const selection = selectContext({
      title: '第一章',
      bookId: 'b1',
      materials: [
        material('new', '新记忆', 'memory', '2026-12-05T06:00:00.000Z'),
        material('pin', '钉住记忆', 'memory', '2026-12-01T00:00:00.000Z'),
        material('archived', '归档记忆', 'memory', '2026-12-06T00:00:00.000Z'),
      ].map(item => (item.id === 'pin'
        ? { ...item, pinned: true }
        : item.id === 'archived' ? { ...item, archived: true } : item)),
      canonEntries: [],
    })
    expect(selection.memories.map(item => item.id)).toEqual(['pin', 'new'])
  })
})

describe('selectRecentChapterSummaries', () => {
  function chapter(id: string, title: string, order: number): ChapterMeta {
    return {
      id,
      bookId: 'b1',
      title,
      order,
      revision: 1,
      wordCount: 10,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    }
  }

  it('returns previous chapters with summaries in chronological order', () => {
    const chapters = [chapter('c1', '第一章', 1), chapter('c2', '第二章', 2), chapter('c3', '第三章', 3), chapter('c4', '第四章', 4)]
    const materials = [
      material('s1', '第一章 摘要', 'memory', '2026-12-01T00:00:00.000Z'),
      material('s2', '第二章 摘要', 'memory', '2026-12-02T00:00:00.000Z'),
      material('s3', '第三章 摘要', 'memory', '2026-12-03T00:00:00.000Z'),
    ]
    expect(selectRecentChapterSummaries(chapters, materials, 'c4').map(item => item.title))
      .toEqual(['第一章', '第二章', '第三章'])
    expect(selectRecentChapterSummaries(chapters, materials, 'c4', 2).map(item => item.title))
      .toEqual(['第二章', '第三章'])
    expect(selectRecentChapterSummaries(chapters, materials, 'c1')).toEqual([])
  })

  it('skips previous chapters without a summary and prefers the book-scoped one', () => {
    const chapters = [chapter('c1', '第一章', 1), chapter('c2', '第二章', 2), chapter('c3', '第三章', 3)]
    const materials = [
      material('global', '第一章 摘要', 'memory', '2026-12-05T00:00:00.000Z', null, '全局'),
      material('book', '第一章 摘要', 'memory', '2026-12-04T00:00:00.000Z', 'b1', '本书'),
    ]
    const selected = selectRecentChapterSummaries(chapters, materials, 'c3')
    expect(selected.map(item => item.chapterId)).toEqual(['c1'])
    expect(selected[0]?.summary.id).toBe('book')
  })
})
