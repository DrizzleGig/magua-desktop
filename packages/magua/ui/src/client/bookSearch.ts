/** Library search over loaded book cards. */
import type { Book } from '@magua/novel-core/types'

/**
 * Filter books by a case-insensitive title or author substring.
 * @param books - loaded book cards.
 * @param query - author-typed search text; blanks keep every book.
 * @returns the books matching the query, in their original order.
 */
export function filterBooks(books: readonly Book[], query: string): readonly Book[] {
  const needle = query.trim().toLocaleLowerCase()
  if (needle === '') return books
  return books.filter(book =>
    book.title.toLocaleLowerCase().includes(needle)
    || book.author.toLocaleLowerCase().includes(needle))
}
