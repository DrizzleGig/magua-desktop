/** Library search filtering. */
import { describe, expect, it } from 'vitest'
import type { Book } from '@magua/novel-core/types'
import { filterBooks } from '../src/client/bookSearch.ts'

function book(title: string, author = ''): Book {
  return {
    id: title,
    title,
    author,
    description: '',
    status: 'writing',
    chapterCount: 0,
    wordCount: 0,
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
    chapterIds: [],
  }
}

describe('filterBooks', () => {
  it('matches title and author, ignoring case and surrounding blanks', () => {
    const books = [book('长夜', '陈默'), book('验收稿', '作者乙')]
    expect(filterBooks(books, ' 长夜 ')).toEqual([books[0]])
    expect(filterBooks(books, '陈默')).toEqual([books[0]])
    expect(filterBooks(books, '验收')).toEqual([books[1]])
    expect(filterBooks(books, '没有')).toEqual([])
  })

  it('keeps every book for a blank query', () => {
    const books = [book('长夜'), book('验收稿')]
    expect(filterBooks(books, '   ')).toEqual(books)
  })
})
