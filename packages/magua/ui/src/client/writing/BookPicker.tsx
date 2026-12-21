/** Book picker and creation control for the writing workbench. */
import type { Book } from '@magua/novel-core/types'
import type { zh } from '../locales.ts'
import css from '../HomePage.module.css'

/** Props for the book picker. */
export interface BookPickerProps {
  readonly books: readonly Book[]
  readonly selectedBookId: string | null
  readonly bookTitle: string
  readonly busy: string | null
  readonly t: (key: keyof typeof zh) => string
  onBookTitleChange(value: string): void
  onCreateBook(): void
  onSelectBook(book: Book): void
}

/**
 * Render the new-book field and the library list.
 * @param props - books, selection, creation draft, and author actions.
 * @returns the book pane.
 */
export function BookPicker(props: BookPickerProps) {
  const { books, selectedBookId, bookTitle, busy, t, onBookTitleChange, onCreateBook, onSelectBook } = props
  return (
    <section className={css.pane}>
      <div className={css.paneHeader}>
        <h2 className={css.sectionTitle}>{t('books')}</h2>
        <div className={css.row}>
          <input
            className={css.input}
            value={bookTitle}
            placeholder={t('newBookPlaceholder')}
            onChange={(event) => { onBookTitleChange(event.target.value) }}
          />
          <button type="button" className={css.button} disabled={busy !== null || bookTitle.trim() === ''} onClick={onCreateBook}>
            {busy === 'create-book' ? t('creating') : t('createBook')}
          </button>
        </div>
      </div>
      <div className={css.paneBody}>
        {books.length === 0
          ? <p className={css.muted}>{t('noBooks')}</p>
          : (
            <ul className={css.list}>
              {books.map(book => (
                <li key={book.id}>
                  <button
                    type="button"
                    className={book.id === selectedBookId ? css.listItemActive : css.listItem}
                    onClick={() => { onSelectBook(book) }}
                  >
                    <span>{book.title}</span>
                    <span className={css.meta}>{book.wordCount} {t('wordCount')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </section>
  )
}
