// @vitest-environment jsdom
/** Library backup creation can be limited to the books the author selects. */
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

function props(createBackup: LibraryPageProps['createBackup']): LibraryPageProps {
  return {
    t: ((key: keyof typeof zh) => zh[key]) as LibraryPageProps['t'],
    loadStatus: async () => ({ ready: true, root: 'D:\\library' }),
    listBooks: async () => [book('b1', '长夜'), book('b2', '断桩')],
    listChapters: async () => [],
    openLibrary: async () => ({ ready: true }),
    createBook: async (title: string) => book('b-new', title),
    openWorkbench: () => {},
    importLegacy: async () => ({ books: 0, chapters: 0, skipped: 0 }),
    previewTextBook: async () => ({ chapters: [], title: '' }),
    importTextBook: async () => ({ books: 0, chapters: 0, materials: 0 }),
    deleteBook: async () => true,
    setBookArchived: async (bookValue: Book) => bookValue,
    exportBook: async () => '',
    exportBookText: async () => '',
    createBackup,
    listBackups: async () => [],
    deleteBackup: async () => true,
    listBackupContents: async () => [],
    listBackupChapters: async () => [],
    restoreBackupChapter: async (_name: string, input: { bookId: string }) => ({
      chapter: {
        id: 'restored',
        bookId: input.bookId,
        title: '第一章',
        order: 1,
        revision: 2,
        wordCount: 12,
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

describe('library incremental backup', () => {
  it('passes incremental and reports skipped books', async () => {
    const createBackup = vi.fn(async () => ({
      name: 'backup-20261208-000001.json',
      size: 512,
      createdAt: '2026-12-08T00:00:01.000Z',
      books: 1,
      skippedBooks: 2,
    }))
    render(<LibraryPage {...props(createBackup)} />)
    await screen.findByText('长夜', { selector: 'span' })

    fireEvent.click(screen.getByLabelText('增量（只备份有变化的书）'))
    fireEvent.click(screen.getByRole('button', { name: zh['backup.create'] }))

    await waitFor(() => { expect(createBackup).toHaveBeenCalledTimes(1) })
    expect(createBackup).toHaveBeenCalledWith(expect.objectContaining({ incremental: true }))
    expect(await screen.findByText(/跳过未变化的书： 2/u)).toBeTruthy()
  })
})

describe('library backup retention', () => {
  it('passes the configured automatic backup retention', async () => {
    localStorage.setItem('magua.backupKeep', '3')
    const createBackup = vi.fn(async () => ({
      name: 'backup-20261208-000000.json',
      size: 1024,
      createdAt: '2026-12-08T00:00:00.000Z',
    }))
    render(<LibraryPage {...props(createBackup)} />)
    await screen.findByText('长夜', { selector: 'span' })

    fireEvent.click(screen.getByRole('button', { name: zh['backup.chooseBooks'] }))
    fireEvent.click(screen.getByRole('button', { name: zh['backup.createSelected'] }))

    await waitFor(() => { expect(createBackup).toHaveBeenCalledTimes(1) })
    expect(createBackup).toHaveBeenCalledWith(expect.objectContaining({ keepLatest: 3 }))
  })
})

describe('library backup deletion', () => {
  it('deletes a backup after confirmation', async () => {
    const info = {
      name: 'backup-20261208-000000.json',
      size: 1024,
      createdAt: '2026-12-08T00:00:00.000Z',
    }
    let backups = [info]
    const remove = vi.fn(async () => {
      backups = []
      return true
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<LibraryPage
      {...props(async () => info)}
      listBackups={async () => backups}
      deleteBackup={remove}
    />)
    expect(await screen.findByText('backup-20261208-000000.json')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: zh['backup.delete'] }))

    await waitFor(() => { expect(remove).toHaveBeenCalledWith('backup-20261208-000000.json') })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('永久删除这个备份文件'))
    expect(await screen.findByText(zh['backup.deleted'])).toBeTruthy()
    await waitFor(() => { expect(screen.queryByText('backup-20261208-000000.json')).toBeNull() })
  })
})

describe('library selective backup', () => {
  it('backs up only the checked books', async () => {
    const createBackup = vi.fn(async () => ({
      name: 'backup-20261208-000000.json',
      size: 1024,
      createdAt: '2026-12-08T00:00:00.000Z',
    }))
    render(<LibraryPage {...props(createBackup)} />)
    await screen.findByText('长夜', { selector: 'span' })

    fireEvent.click(screen.getByRole('button', { name: zh['backup.chooseBooks'] }))
    fireEvent.click(screen.getByLabelText('断桩'))
    fireEvent.click(screen.getByRole('button', { name: zh['backup.createSelected'] }))

    await waitFor(() => { expect(createBackup).toHaveBeenCalledTimes(1) })
    expect(createBackup).toHaveBeenCalledWith({
      includeDrafts: false,
      includeHistory: false,
      includeSnapshots: false,
      bookIds: ['b1'],
    })
    expect(await screen.findByText(/backup-20261208-000000\.json/u)).toBeTruthy()
  })

  it('refuses an empty selection', async () => {
    const createBackup = vi.fn(async () => ({
      name: 'unused.json',
      size: 1,
      createdAt: '2026-12-08T00:00:00.000Z',
    }))
    render(<LibraryPage {...props(createBackup)} />)
    await screen.findByText('长夜', { selector: 'span' })

    fireEvent.click(screen.getByRole('button', { name: zh['backup.chooseBooks'] }))
    fireEvent.click(screen.getByLabelText('长夜'))
    fireEvent.click(screen.getByLabelText('断桩'))
    const create = screen.getByRole('button', { name: zh['backup.createSelected'] }) as HTMLButtonElement
    expect(create.disabled).toBe(true)
    expect(createBackup).not.toHaveBeenCalled()
  })

  it('backs up one chapter of a book', async () => {
    const createBackup = vi.fn(async () => ({
      name: 'backup-chapter.json',
      size: 100,
      createdAt: '2026-12-08T00:00:00.000Z',
    }))
    render(<LibraryPage
      {...props(createBackup)}
      listChapters={async () => [{
        id: 'c1',
        bookId: 'b1',
        title: '第一章',
        order: 1,
        revision: 1,
        wordCount: 12,
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: '2026-12-08T00:00:00.000Z',
      }]}
    />)
    await screen.findByText('长夜', { selector: 'span' })

    fireEvent.click(screen.getByRole('button', { name: zh['backup.chooseBooks'] }))
    const toggleChapterLists = screen.getAllByRole('button', { name: zh['backup.showChapters'] })
    fireEvent.click(toggleChapterLists[0] as HTMLElement)
    fireEvent.click(await screen.findByRole('button', { name: zh['backup.backupThisChapter'] }))

    await waitFor(() => {
      expect(createBackup).toHaveBeenCalledWith({
        includeDrafts: false,
        includeHistory: false,
        includeSnapshots: false,
        bookIds: ['b1'],
        chapterIds: ['c1'],
      })
    })
    expect(await screen.findByText(/backup-chapter\.json/u)).toBeTruthy()
  })

  it('restores one chapter from a backup into the chosen book', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const restore = vi.fn(async (_name: string, input: { bookId: string }) => ({
      chapter: {
        id: 'restored',
        bookId: input.bookId,
        title: '第一章',
        order: 1,
        revision: 2,
        wordCount: 12,
        content: '补回来的正文。',
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: '2026-12-08T00:00:00.000Z',
      },
      sourceBook: '长夜',
    }))
    const backupName = 'backup-20261208-000000.json'
    render(<LibraryPage
      {...props(async () => ({ name: backupName, size: 1024, createdAt: '2026-12-08T00:00:00.000Z' }))}
      listBackups={async () => [{ name: backupName, size: 1024, createdAt: '2026-12-08T00:00:00.000Z' }]}
      listBackupContents={async () => [{ index: 1, title: '长夜', author: '', chapters: 1, canon: 0 }]}
      listBackupChapters={async () => [{ index: 1, title: '第一章', wordCount: 12 }]}
      restoreBackupChapter={restore}
    />)
    await screen.findByText(backupName)

    fireEvent.click(screen.getByRole('button', { name: zh['backup.showBooks'] }))
    fireEvent.click(await screen.findByRole('button', { name: zh['backup.showChapters'] }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b1' } })
    fireEvent.click(await screen.findByRole('button', { name: zh['backup.restoreChapter'] }))

    await waitFor(() => {
      expect(restore).toHaveBeenCalledWith(backupName, { bookIndex: 1, chapterIndex: 1, bookId: 'b1' })
    })
    expect(await screen.findByText(new RegExp(`${zh['backup.restoreChapterDone']} 第一章`, 'u'))).toBeTruthy()
  })

  it('confirms the explicit restore scope before restoring selected books', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const translate = ((key: keyof typeof zh, params?: Record<string, string>) => {
      const template = zh[key] ?? key
      return template.replace(/\{(\w+)\}/gu, (_match: string, name: string) => String(params?.[name] ?? ''))
    }) as LibraryPageProps['t']
    const restoreBackup = vi.fn(async () => ({ root: 'D:\\restored', books: 1, chapters: 1, materials: 0 }))
    const backupName = 'backup-20261208-000000.json'
    render(<LibraryPage
      {...props(async () => ({ name: backupName, size: 1024, createdAt: '2026-12-08T00:00:00.000Z' }))}
      t={translate}
      listBackups={async () => [{ name: backupName, size: 1024, createdAt: '2026-12-08T00:00:00.000Z' }]}
      listBackupContents={async () => [
        { index: 1, title: '长夜', author: '', chapters: 1, canon: 0 },
        { index: 2, title: '断桩', author: '', chapters: 1, canon: 0 },
      ]}
      restoreBackup={restoreBackup}
    />)
    await screen.findByText(backupName)
    fireEvent.click(screen.getByRole('button', { name: zh['backup.showBooks'] }))
    fireEvent.click(await screen.findByLabelText(/断桩/u))
    fireEvent.change(screen.getByPlaceholderText(zh['backup.targetPlaceholder']), {
      target: { value: 'D:\\restored' },
    })
    fireEvent.click(screen.getByRole('button', { name: zh['backup.restore'] }))
    await waitFor(() => { expect(confirm).toHaveBeenCalled() })
    const message = String(confirm.mock.calls[0]?.[0] ?? '')
    expect(message).toContain(zh['backup.restoreScope'])
    expect(message).toContain('仅选中的 1/2 本书：长夜')
    expect(message).toContain(zh['backup.scopeExcludeMaterials'])
    await waitFor(() => {
      expect(restoreBackup).toHaveBeenCalledWith(backupName, 'D:\\restored', { bookIndexes: [1] })
    })
  })
})
