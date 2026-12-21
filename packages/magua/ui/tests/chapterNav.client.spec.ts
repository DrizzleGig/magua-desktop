import { describe, expect, it } from 'vitest'
import type { ChapterMeta } from '@magua/novel-core/types'
import { chapterAtOrdinal, chapterAtPosition, chapterAtVolume, chapterOrdinal, chapterPosition, parseChapterOrdinalInput, parseJumpInput, resolveChapterJump, volumeOrdinal } from '../src/client/chapterNav.ts'

function chapter(id: string, order: number, title = `第${String(order)}章`): ChapterMeta {
  return {
    id,
    bookId: 'b1',
    title,
    order,
    revision: 1,
    wordCount: 10,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  }
}

const chapters = [chapter('a', 1, '引子'), chapter('b', 2, '第1章 开始'), chapter('c', 3, '第12章 中段'), chapter('d', 4, '第12章 重复')]

describe('chapterPosition', () => {
  it('returns neighbors in complete book order', () => {
    const middle = chapterPosition(chapters, 'b')
    expect(middle.index).toBe(1)
    expect(middle.total).toBe(4)
    expect(middle.previous?.id).toBe('a')
    expect(middle.next?.id).toBe('c')
  })

  it('omits missing neighbors at the ends', () => {
    expect(chapterPosition(chapters, 'a').previous).toBeUndefined()
    expect(chapterPosition(chapters, 'a').next?.id).toBe('b')
    expect(chapterPosition(chapters, 'd').next).toBeUndefined()
  })

  it('reports an unknown or absent chapter', () => {
    expect(chapterPosition(chapters, 'missing')).toEqual({ index: -1, total: 4 })
    expect(chapterPosition(chapters, null)).toEqual({ index: -1, total: 4 })
  })
})

describe('chapterAtPosition', () => {
  it('maps a 1-based position', () => {
    expect(chapterAtPosition(chapters, 1)?.id).toBe('a')
    expect(chapterAtPosition(chapters, 4)?.id).toBe('d')
  })

  it('rejects out-of-range and non-integer positions', () => {
    expect(chapterAtPosition(chapters, 0)).toBeUndefined()
    expect(chapterAtPosition(chapters, 5)).toBeUndefined()
    expect(chapterAtPosition(chapters, 1.5)).toBeUndefined()
  })
})

describe('chapterOrdinal', () => {
  it('parses an author chapter number with optional spacing', () => {
    expect(chapterOrdinal('第12章 中段')).toBe(12)
    expect(chapterOrdinal('第 7 章')).toBe(7)
    expect(chapterOrdinal('引子 穿越的唐家三少')).toBeNull()
    expect(chapterOrdinal('第0章')).toBeNull()
  })

  it('parses Chinese numeral chapter titles', () => {
    expect(chapterOrdinal('第一章 开始')).toBe(1)
    expect(chapterOrdinal('第十二章 中段')).toBe(12)
    expect(chapterOrdinal('第一百二十三章 终局')).toBe(123)
  })
})

describe('parseChapterOrdinalInput', () => {
  it('parses Arabic and Chinese numerals with optional markers', () => {
    expect(parseChapterOrdinalInput('123')).toBe(123)
    expect(parseChapterOrdinalInput('第 7 章')).toBe(7)
    expect(parseChapterOrdinalInput('第一百章')).toBe(100)
    expect(parseChapterOrdinalInput('十二')).toBe(12)
    expect(parseChapterOrdinalInput('二十一')).toBe(21)
    expect(parseChapterOrdinalInput('一百零一')).toBe(101)
    expect(parseChapterOrdinalInput('一百二十三')).toBe(123)
    expect(parseChapterOrdinalInput('一千零一')).toBe(1001)
  })

  it('rejects zero, mixed, and unknown input', () => {
    expect(parseChapterOrdinalInput('第0章')).toBeNull()
    expect(parseChapterOrdinalInput('十二3')).toBeNull()
    expect(parseChapterOrdinalInput('abc')).toBeNull()
    expect(parseChapterOrdinalInput('')).toBeNull()
    expect(parseChapterOrdinalInput('第三卷')).toBeNull()
  })
})

describe('parseJumpInput', () => {
  it('tells chapters and volumes apart', () => {
    expect(parseJumpInput('12')).toEqual({ kind: 'chapter', ordinal: 12 })
    expect(parseJumpInput('第十二回')).toEqual({ kind: 'chapter', ordinal: 12 })
    expect(parseJumpInput('第 7 节')).toEqual({ kind: 'chapter', ordinal: 7 })
    expect(parseJumpInput('第三卷')).toEqual({ kind: 'volume', ordinal: 3 })
    expect(parseJumpInput('第 3 集')).toEqual({ kind: 'volume', ordinal: 3 })
    expect(parseJumpInput('第二部')).toEqual({ kind: 'volume', ordinal: 2 })
    expect(parseJumpInput('第一篇')).toEqual({ kind: 'volume', ordinal: 1 })
    expect(parseJumpInput('第三巻')).toEqual({ kind: 'volume', ordinal: 3 })
  })

  it('rejects invalid targets', () => {
    expect(parseJumpInput('第0卷')).toBeNull()
    expect(parseJumpInput('十二3卷')).toBeNull()
    expect(parseJumpInput('abc')).toBeNull()
    expect(parseJumpInput('')).toBeNull()
  })
})

describe('volumeOrdinal', () => {
  it('parses numbered volume labels', () => {
    expect(volumeOrdinal('第一卷 风起')).toBe(1)
    expect(volumeOrdinal('第3集 斗罗世界')).toBe(3)
    expect(volumeOrdinal('第十二部')).toBe(12)
    expect(volumeOrdinal('无编号卷名')).toBeNull()
  })
})

describe('chapterAtVolume', () => {
  const volumes = [
    { ...chapter('v1', 1, '第一章'), volume: '第一卷 风起' },
    { ...chapter('v2', 2, '第二章'), volume: '第一卷 风起' },
    { ...chapter('v3', 3, '第三章'), volume: '第二卷 云涌' },
  ]

  it('finds the first chapter of a numbered volume', () => {
    expect(chapterAtVolume(volumes, 1)?.id).toBe('v1')
    expect(chapterAtVolume(volumes, 2)?.id).toBe('v3')
  })

  it('returns undefined for missing volumes and invalid numbers', () => {
    expect(chapterAtVolume(volumes, 3)).toBeUndefined()
    expect(chapterAtVolume(volumes, 0)).toBeUndefined()
    expect(chapterAtVolume(volumes, 1.5)).toBeUndefined()
    expect(chapterAtVolume([], 1)).toBeUndefined()
  })

  it('counts unnumbered volumes in first-appearance order', () => {
    const unnumbered = [
      { ...chapter('u1', 1, '第一章'), volume: '起始' },
      { ...chapter('u2', 2, '第二章'), volume: '终章' },
    ]
    expect(chapterAtVolume(unnumbered, 2)?.id).toBe('u2')
  })
})

describe('chapterAtOrdinal', () => {
  it('finds the first chapter with the author number', () => {
    expect(chapterAtOrdinal(chapters, 1)?.id).toBe('b')
    expect(chapterAtOrdinal(chapters, 12)?.id).toBe('c')
  })

  it('rejects missing and invalid author numbers', () => {
    expect(chapterAtOrdinal(chapters, 2)).toBeUndefined()
    expect(chapterAtOrdinal(chapters, 0)).toBeUndefined()
    expect(chapterAtOrdinal(chapters, 1.5)).toBeUndefined()
  })
})
describe('resolveChapterJump', () => {
  it('prefers the author chapter number', () => {
    expect(resolveChapterJump(chapters, 1)).toEqual({ chapter: chapters[1], exact: true })
    expect(resolveChapterJump(chapters, 12)?.chapter.id).toBe('c')
  })

  it('falls back to book order when no title carries the number', () => {
    const fallback = resolveChapterJump(chapters, 4)
    expect(fallback?.chapter.id).toBe('d')
    expect(fallback?.exact).toBe(false)
  })

  it('rejects out-of-range and invalid numbers', () => {
    expect(resolveChapterJump(chapters, 5)).toBeUndefined()
    expect(resolveChapterJump(chapters, 0)).toBeUndefined()
    expect(resolveChapterJump(chapters, 1.5)).toBeUndefined()
  })
})
