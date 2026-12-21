import { describe, expect, it } from 'vitest'
import type { ChapterMeta } from '@magua/novel-core/types'
import { filterChapters } from '../src/client/chapterSearch.ts'

function chapter(id: string, title: string, order: number, volume?: string): ChapterMeta {
  return {
    id,
    bookId: 'book',
    title,
    order,
    revision: 1,
    wordCount: 10,
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
    ...(volume === undefined ? {} : { volume }),
  }
}

const chapters = [
  chapter('a', '引子 穿越', 1, '第一集 起始'),
  chapter('b', '第1章 初遇', 2, '第一集 起始'),
  chapter('c', '第2章 远行', 3, '第二集 远方'),
  chapter('d', 'Extra: Return', 4),
]

describe('filterChapters', () => {
  it('returns every chapter in order for an empty filter', () => {
    expect(filterChapters(chapters, '', '').map(item => item.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('matches a title substring case-insensitively', () => {
    expect(filterChapters(chapters, '第2章', '').map(item => item.id)).toEqual(['c'])
    expect(filterChapters(chapters, 'extra', '').map(item => item.id)).toEqual(['d'])
  })

  it('matches the volume heading in the query and by exact volume', () => {
    expect(filterChapters(chapters, '第二集', '').map(item => item.id)).toEqual(['c'])
    expect(filterChapters(chapters, '', '第一集 起始').map(item => item.id)).toEqual(['a', 'b'])
  })

  it('returns no chapter when nothing matches', () => {
    expect(filterChapters(chapters, '不存在', '')).toEqual([])
    expect(filterChapters(chapters, '', '第三集')).toEqual([])
  })

  it('trims the query and keeps the original order', () => {
    expect(filterChapters(chapters, '  引子  ', '').map(item => item.id)).toEqual(['a'])
    expect(filterChapters(chapters, '  第1  ', '').map(item => item.id)).toEqual(['b'])
  })
})
