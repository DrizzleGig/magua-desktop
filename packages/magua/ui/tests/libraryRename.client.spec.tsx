// @vitest-environment jsdom
/** The library renames one book in place and reloads the list. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryPage, type LibraryPageProps } from '../src/client/LibraryPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { Book } from '@magua/novel-core/types'

function book(id: string, title: string): Book {
  const stamp = '2026-12-08T00:00:00.000Z'
  return {
    id,
    title,
    author: '',
    description: '',
    status: 'writing',
    chapterCount: 1,
    wordCount: 0,
    createdAt: stamp,
    updatedAt: stamp,
    chapterIds: [`${id}-c1`],
  }
}

function props(
  renameBook: LibraryPageProps['renameBook'],
  listBooks: () => Promise<Book[]>,
): LibraryPageProps {
  return {
    t: ((key: keyof typeof zh) => zh[key]) as LibraryPageProps['t'],
    loadStatus: async () => ({ ready: true, root: 'D:\\library' }),
    listBooks,
    listChapters: async () => [],
    openLibrary: async () => ({ ready: true }),
    createBook: async (title: string) => book('b-new', title),
    openWorkbench: () => {},
    importLegacy: async () => ({ books: 0, chapters: 0, skipped: 0 }),
    previewTextBook: async () => ({ chapters: [], title: '' }),
    importTextBook: async () => ({ books: 0, chapters: 0, materials: 0 }),
    deleteBook: async () => true,
    renameBook,
    setBookArchived: async (bookValue: Book) => bookValue,
    exportBook: async () => '',
    exportBookText: async () => '',
    createBackup: async () => ({ name: 'unused.json', size: 1, createdAt: '2026-12-08T00:00:00.000Z' }),
    listBackups: async () => [],
    listBackupContents: async () => [],
    listBackupChapters: async () => [],
    restoreBackupChapter: async (_name: string, input: { bookId: string }) => ({
      chapter: {
        id: 'restored',
        bookId: input.bookId,
        title: '第一章',
        order: 1,
        revision: 1,
        wordCount: 0,
        content: '',
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: '2026-12-08T00:00:00.000Z',
      },
      sourceBook: '长夜',
    }),
    restoreBackup: async () => ({ root: '', books: 0, chapters: 0, materials: 0 }),
  } as LibraryPageProps
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('library book rename', () => {
  it('renames one book and reloads the list', async () => {
    const listBooks = vi.fn()
      .mockResolvedValueOnce([book('b1', '长夜'), book('b2', '断桩')])
      .mockResolvedValueOnce([book('b1', '长夜（新）'), book('b2', '断桩')])
    const renameBook = vi.fn(async (bookId: string, title: string) => book(bookId, title))
    render(<LibraryPage {...props(renameBook, listBooks)} />)
    await screen.findByText('长夜', { selector: 'span' })

    const triggers = screen.getAllByRole('button', { name: zh['library.rename'] })
    expect(triggers).toHaveLength(2)
    fireEvent.click(triggers[0]!)

    const input = screen.getByLabelText(zh['library.rename'])
    const save = screen.getByRole('button', { name: zh['library.renameSave'] }) as HTMLButtonElement
    expect((input as HTMLInputElement).value).toBe('长夜')
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: '   ' } })
    expect(save.disabled).toBe(true)
    expect(renameBook).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '长夜（新）' } })
    fireEvent.click(save)

    await waitFor(() => { expect(renameBook).toHaveBeenCalledWith('b1', '长夜（新）') })
    expect(await screen.findByText('长夜（新）', { selector: 'span' })).toBeTruthy()
    expect(listBooks).toHaveBeenCalledTimes(2)
    expect(screen.queryByLabelText(zh['library.rename'])).toBeNull()
  })
})
