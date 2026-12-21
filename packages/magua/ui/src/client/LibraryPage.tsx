/** Magua library: choose a folder, browse books, open the workbench. */
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import type {
  BackupBookInfo, BackupChapterInfo, BackupInfo, Book, ChapterMeta, CreateBackupOptions, RestoreBackupChapterInput,
  RestoreBackupChapterResult, RestoreBackupOptions, RestoreResult,
} from '@magua/novel-core/types'
import type {
  NovelStatus, TextBookImportInput, TextBookImportResult, TextBookPreview,
} from '@magua/api-novel/types'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import css from './LibraryPage.module.css'
import { filterBooks } from './bookSearch.ts'
import { backupKeep } from './preferences.ts'

declare global {
  interface Window {
    /** Desktop bridge proving a picked file's real path; absent in a plain Web page. */
    __DSH_HOST_PATHS__?: { pathFor(file: File): string }
  }
}

/** Library reads and actions the page needs. */
export interface LibraryFace {
  /** @returns whether a library is open. */
  loadStatus(): Promise<NovelStatus>
  /** @returns every book. */
  listBooks(): Promise<Book[]>
  /** @param bookId - book id. @returns chapter metadata for the backup chapter picker. */
  listChapters(bookId: string): Promise<ChapterMeta[]>
  /** @param root - author-selected directory. */
  openLibrary(root: string): Promise<NovelStatus>
  /** @param title - book title. */
  createBook(title: string): Promise<Book>
  /** @param bookId - book to select before opening the workbench. */
  openWorkbench(bookId: string): void
  /** Import the author's legacy v0.1 workspace. */
  importLegacy(): Promise<{ books: number; chapters: number; skipped: number }>
  /** Parse one plain-text file without writing anything. */
  previewTextBook(path: string): Promise<TextBookPreview>
  /** Commit one confirmed plain-text import. */
  importTextBook(input: TextBookImportInput): Promise<TextBookImportResult>
  /** @param bookId - book id. */
  deleteBook(bookId: string): Promise<boolean>
  /** @param bookId - book id. @param title - new book title. @returns the updated book. */
  renameBook(bookId: string, title: string): Promise<Book>
  /** @param bookId - book id. @param archived - hide from the active library. @returns the updated book. */
  setBookArchived(bookId: string, archived: boolean): Promise<Book>
  /** @param bookId - book id. @returns Markdown for the whole book. */
  exportBook(bookId: string): Promise<string>
  /** @param bookId - book id. @returns plain text for the whole book. */
  exportBookText(bookId: string): Promise<string>
  /** @param options - backup options. @returns metadata of the newly written backup. */
  createBackup(options: CreateBackupOptions): Promise<BackupInfo>
  /** @returns backup files newest first. */
  listBackups(): Promise<BackupInfo[]>
  /** @param name - backup file name. @returns whether the file was removed. */
  deleteBackup(name: string): Promise<boolean>
  /** @param name - backup file name. @returns books stored in the backup. */
  listBackupContents(name: string): Promise<BackupBookInfo[]>
  /** @param name - backup file name. @param targetRoot - new library directory. @param options - optional book selection. */
  restoreBackup(name: string, targetRoot: string, options: RestoreBackupOptions): Promise<RestoreResult>
  /** @param name - backup file name. @param bookIndex - 1-based book index. @returns chapters stored in that backup book. */
  listBackupChapters(name: string, bookIndex: number): Promise<BackupChapterInfo[]>
  /** @param name - backup file name. @param input - source location and target book. */
  restoreBackupChapter(name: string, input: RestoreBackupChapterInput): Promise<RestoreBackupChapterResult>
}

/** Full props for the library page. */
export type LibraryPageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<LibraryFace>

/**
 * Render the book library.
 * @param props - runtime, locale, and library actions.
 * @returns the library page.
 */
export function LibraryPage(props: LibraryPageProps) {
  const {
    t, loadStatus, listBooks, listChapters, openLibrary, createBook, openWorkbench, importLegacy, previewTextBook, importTextBook,
    deleteBook, renameBook, setBookArchived, exportBook, exportBookText, createBackup, listBackups, deleteBackup,
    listBackupContents, restoreBackup,
    listBackupChapters, restoreBackupChapter,
  } = props
  const [status, setStatus] = useState<NovelStatus | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [backupContents, setBackupContents] = useState<Record<string, BackupBookInfo[]>>({})
  const [backupChapters, setBackupChapters] = useState<Record<string, BackupChapterInfo[]>>({})
  const [restoreTargetBookId, setRestoreTargetBookId] = useState('')
  const [selectedBackupBooks, setSelectedBackupBooks] = useState<Record<string, number[]>>({})
  const [backupTarget, setBackupTarget] = useState('')
  const [includeDrafts, setIncludeDrafts] = useState(false)
  const [includeHistory, setIncludeHistory] = useState(false)
  const [includeSnapshots, setIncludeSnapshots] = useState(false)
  const [incrementalBackup, setIncrementalBackup] = useState(false)
  const [backupSelectOpen, setBackupSelectOpen] = useState(false)
  const [backupSelectedBookIds, setBackupSelectedBookIds] = useState<string[]>([])
  const [bookChapters, setBookChapters] = useState<Record<string, ChapterMeta[]>>({})
  const [restoreIncludeMaterials, setRestoreIncludeMaterials] = useState(false)
  const [restoredRoot, setRestoredRoot] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [root, setRoot] = useState('')
  const [switchRoot, setSwitchRoot] = useState('')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [imported, setImported] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [renameBookId, setRenameBookId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const textFileRef = useRef<HTMLInputElement>(null)
  const [textPath, setTextPath] = useState('')
  const [textTitle, setTextTitle] = useState('')
  const [textPreview, setTextPreview] = useState<TextBookPreview | null>(null)
  const [textBusy, setTextBusy] = useState<'preview' | 'import' | null>(null)
  const [textError, setTextError] = useState<string | null>(null)
  const [textAllowDuplicate, setTextAllowDuplicate] = useState(false)

  const refresh = async (): Promise<void> => {
    const next = await loadStatus()
    setStatus(next)
    setBooks(next.ready ? await listBooks() : [])
    setBackups(next.ready ? await listBackups() : [])
  }

  const previewText = async (path: string): Promise<void> => {
    setTextBusy('preview')
    setTextError(null)
    setNotice(null)
    setTextAllowDuplicate(false)
    try {
      const preview = await previewTextBook(path)
      setTextPreview(preview)
      setTextTitle(preview.title)
      setTextPath(preview.path)
    } catch (caught: unknown) {
      setTextPreview(null)
      setTextError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setTextBusy(null)
    }
  }

  const pickText = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file === undefined) return
    const path = window.__DSH_HOST_PATHS__?.pathFor(file) ?? ''
    if (path === '') {
      setTextError(t('library.importPathUnavailable'))
      return
    }
    setTextPath(path)
    void previewText(path)
  }

  const confirmTextImport = async (): Promise<void> => {
    if (textPreview === null) return
    setTextBusy('import')
    setTextError(null)
    try {
      const result = await importTextBook({
        path: textPreview.path,
        title: textTitle.trim(),
        sourceHash: textPreview.sourceHash,
        allowDuplicate: textAllowDuplicate,
      })
      setTextPreview(null)
      setTextPath('')
      setTextTitle('')
      setTextAllowDuplicate(false)
      setNotice(`${t('library.importTextDone')} ${result.book.title} · ${String(result.chapterCount)} ${t('chapters')} · ${String(result.volumeCount)} ${t('library.volumes')}`)
      await refresh()
    } catch (caught: unknown) {
      setTextError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setTextBusy(null)
    }
  }

  useEffect(() => {
    let live = true
    void refresh().catch((caught: unknown) => {
      if (live) setError(caught instanceof Error ? caught.message : String(caught))
    })
    return () => { live = false }
  }, [])

  const downloadBook = async (id: string, title: string): Promise<void> => {
    setError(null)
    try {
      const markdown = await exportBook(id)
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${title}.md`
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const downloadBookText = async (id: string, title: string): Promise<void> => {
    setError(null)
    try {
      const text = await exportBookText(id)
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${title}.txt`
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const act = async (key: string, operation: () => Promise<unknown>): Promise<void> => {
    setBusy(key)
    setError(null)
    try {
      await operation()
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const openRename = (book: Book): void => {
    setRenameBookId(book.id)
    setRenameDraft(book.title)
    setError(null)
  }

  const closeRename = (): void => {
    setRenameBookId(null)
    setRenameDraft('')
  }

  const confirmRename = async (bookId: string): Promise<void> => {
    const next = renameDraft.trim()
    if (next === '') {
      setError(t('library.renameEmpty'))
      return
    }
    setBusy(`rename:${bookId}`)
    setError(null)
    try {
      await renameBook(bookId, next)
      await refresh()
      closeRename()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const createSnapshot = async (bookIds?: string[]): Promise<void> => {
    setBusy('backup')
    setError(null)
    setNotice(null)
    setRestoredRoot(null)
    try {
      const keepLatest = backupKeep()
      const info = await createBackup({
        includeDrafts,
        includeHistory,
        includeSnapshots,
        ...(incrementalBackup ? { incremental: true } : {}),
        ...(bookIds === undefined ? {} : { bookIds }),
        ...(keepLatest > 0 ? { keepLatest } : {}),
      })
      setBackups(await listBackups())
      setBackupSelectOpen(false)
      const skipped = info.skippedBooks !== undefined && info.skippedBooks > 0
        ? ` · ${t('backup.incrementalSkipped')} ${String(info.skippedBooks)}`
        : ''
      setNotice(`${t('backup.created')} ${info.name}${skipped}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const openBackupSelection = (): void => {
    setBackupSelectedBookIds(books.map(book => book.id))
    setBackupSelectOpen(true)
  }

  const toggleBackupSelectedBook = (bookId: string): void => {
    setBackupSelectedBookIds(previous => previous.includes(bookId)
      ? previous.filter(item => item !== bookId)
      : [...previous, bookId])
  }

  const createSelectedBackup = async (): Promise<void> => {
    if (backupSelectedBookIds.length === 0) {
      setError(t('backup.needBooks'))
      return
    }
    await createSnapshot(backupSelectedBookIds)
  }

  const toggleBookChapters = async (bookId: string): Promise<void> => {
    if (bookChapters[bookId] !== undefined) {
      setBookChapters(previous => Object.fromEntries(
        Object.entries(previous).filter(([key]) => key !== bookId),
      ))
      return
    }
    setBusy('chapters')
    setError(null)
    try {
      const chapters = await listChapters(bookId)
      setBookChapters(previous => ({ ...previous, [bookId]: chapters }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const createChapterSnapshot = async (bookId: string, chapterId: string, chapterTitle: string): Promise<void> => {
    setBusy('backup')
    setError(null)
    setNotice(null)
    try {
      const keepLatest = backupKeep()
      const info = await createBackup({
        includeDrafts,
        includeHistory,
        includeSnapshots,
        bookIds: [bookId],
        chapterIds: [chapterId],
        ...(keepLatest > 0 ? { keepLatest } : {}),
      })
      setBackups(await listBackups())
      setNotice(`${t('backup.chapterBackedUp')} ${chapterTitle} · ${info.name}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const deleteSnapshot = async (name: string): Promise<void> => {
    if (!window.confirm(`${t('backup.deleteConfirm')}「${name}」？`)) return
    setBusy('delete-backup')
    setError(null)
    setNotice(null)
    try {
      await deleteBackup(name)
      setBackups(await listBackups())
      setBackupContents(previous => Object.fromEntries(
        Object.entries(previous).filter(([key]) => key !== name),
      ))
      setBackupChapters(previous => Object.fromEntries(
        Object.entries(previous).filter(([key]) => !key.startsWith(`${name}#`)),
      ))
      setNotice(t('backup.deleted'))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const toggleBackupContents = async (name: string): Promise<void> => {
    if (backupContents[name] !== undefined) {
      setBackupContents(previous => Object.fromEntries(
        Object.entries(previous).filter(([key]) => key !== name),
      ))
      return
    }
    setBusy('contents')
    setError(null)
    try {
      const contents = await listBackupContents(name)
      setBackupContents(previous => ({ ...previous, [name]: contents }))
      setSelectedBackupBooks(previous => ({ ...previous, [name]: contents.map(book => book.index) }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const toggleBackupBook = (name: string, index: number): void => {
    setSelectedBackupBooks((previous) => {
      const current = previous[name] ?? []
      const next = current.includes(index)
        ? current.filter(item => item !== index)
        : [...current, index].sort((left, right) => left - right)
      return { ...previous, [name]: next }
    })
  }

  const backupChapterKey = (name: string, bookIndex: number): string => `${name}#${String(bookIndex)}`

  const toggleBackupChapters = async (name: string, bookIndex: number): Promise<void> => {
    const key = backupChapterKey(name, bookIndex)
    if (backupChapters[key] !== undefined) {
      setBackupChapters(previous => Object.fromEntries(
        Object.entries(previous).filter(([item]) => item !== key),
      ))
      return
    }
    setBusy('chapters')
    setError(null)
    try {
      const chapters = await listBackupChapters(name, bookIndex)
      setBackupChapters(previous => ({ ...previous, [key]: chapters }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const restoreChapterFromSnapshot = async (
    name: string,
    bookIndex: number,
    chapterIndex: number,
    chapterTitle: string,
  ): Promise<void> => {
    if (restoreTargetBookId === '') {
      setError(t('backup.needRestoreTarget'))
      return
    }
    if (!window.confirm(`${t('backup.restoreChapterConfirm')}「${chapterTitle}」`)) return
    setBusy('restore-chapter')
    setError(null)
    setNotice(null)
    try {
      const result = await restoreBackupChapter(name, {
        bookIndex,
        chapterIndex,
        bookId: restoreTargetBookId,
      })
      setNotice(`${t('backup.restoreChapterDone')} ${result.chapter.title} · ${result.sourceBook}`)
      setBooks(await listBooks())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const restoreSnapshot = async (name: string): Promise<void> => {
    const target = backupTarget.trim()
    if (target === '') {
      setError(t('backup.needTarget'))
      return
    }
    const contents = backupContents[name]
    const selected = selectedBackupBooks[name] ?? []
    if (contents !== undefined && selected.length === 0) {
      setError(t('backup.needBooks'))
      return
    }
    const selective = contents !== undefined && selected.length < contents.length
    const scope = selective
      ? `${t('backup.scopeSelected', {
        count: String(selected.length),
        total: String(contents?.length ?? 0),
        books: (contents ?? []).filter(book => selected.includes(book.index)).map(book => book.title).join('、'),
      })}，${restoreIncludeMaterials ? t('backup.scopeIncludeMaterials') : t('backup.scopeExcludeMaterials')}`
      : t('backup.scopeWhole')
    if (!window.confirm(`${t('backup.restoreScope')}：${scope}\n${t('backup.confirm')}`)) return
    setBusy('restore')
    setError(null)
    setNotice(null)
    setRestoredRoot(null)
    try {
      const options: RestoreBackupOptions = selective
        ? { bookIndexes: selected, ...(restoreIncludeMaterials ? { includeMaterials: true } : {}) }
        : {}
      const result = await restoreBackup(name, target, options)
      setRestoredRoot(result.root)
      setNotice(`${t('backup.restored')} ${result.root} · ${String(result.books)} / ${String(result.chapters)} / ${String(result.materials)}`)
      setBackupTarget('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const visibleBooks = books.filter(book => showArchived || book.archived !== true)
  const matchedBooks = filterBooks(visibleBooks, query)

  return (
    <div className={css.page}>
      <h1 className={css.title}>{t('nav.library')}</h1>
      <p className={css.subtitle}>{t('library.subtitle')}</p>
      {error !== null && <p className={css.error}>{error}</p>}

      {status !== null && !status.ready && (
        <section className={css.openCard}>
          <p className={css.note}>{t('libraryNotReady')}</p>
          <div className={css.row}>
            <input
              className={css.input}
              value={root}
              placeholder={t('libraryPlaceholder')}
              onChange={(event) => { setRoot(event.target.value) }}
            />
            <button
              type="button"
              className={css.button}
              disabled={busy !== null || root.trim() === ''}
              onClick={() => { void act('open', () => openLibrary(root.trim())) }}
            >
              {busy === 'open' ? t('opening') : t('openLibrary')}
            </button>
          </div>
        </section>
      )}

      {status?.ready === true && (
        <>
          <div className={css.switchRow}>
            <span className={css.currentRoot}>{t('library.current')}: {status.root}</span>
            <input
              className={css.input}
              value={switchRoot}
              placeholder={t('library.switchPlaceholder')}
              onChange={(event) => { setSwitchRoot(event.target.value) }}
            />
            <button
              type="button"
              className={css.secondary}
              disabled={busy !== null || switchRoot.trim() === ''}
              onClick={() => {
                void act('switch', async () => {
                  await openLibrary(switchRoot.trim())
                  setSwitchRoot('')
                })
              }}
            >
              {busy === 'switch' ? t('opening') : t('library.switch')}
            </button>
          </div>
          <div className={css.createRow}>
            <input
              className={css.input}
              value={title}
              placeholder={t('newBookPlaceholder')}
              onChange={(event) => { setTitle(event.target.value) }}
            />
            <button
              type="button"
              className={css.button}
              disabled={busy !== null || title.trim() === ''}
              onClick={() => { void act('create', async () => { await createBook(title.trim()); setTitle('') }) }}
            >
              {busy === 'create' ? t('creating') : t('createBook')}
            </button>
          </div>
          <div className={css.importTextRow}>
            <button
              type="button"
              className={css.secondary}
              disabled={busy !== null || textBusy !== null}
              onClick={() => { textFileRef.current?.click() }}
            >
              {textBusy === 'preview' ? t('library.previewing') : t('library.importText')}
            </button>
            <input
              ref={textFileRef}
              className={css.fileInput}
              type="file"
              accept=".txt,text/plain"
              onChange={pickText}
            />
            <input
              className={css.input}
              value={textPath}
              placeholder={t('library.textPathPlaceholder')}
              onChange={(event) => {
                setTextPath(event.target.value)
                setTextPreview(null)
                setTextError(null)
              }}
            />
            <button
              type="button"
              className={css.secondary}
              disabled={textPath.trim() === '' || busy !== null || textBusy !== null}
              onClick={() => { void previewText(textPath) }}
            >
              {t('library.preview')}
            </button>
          </div>
          {textError !== null && <p className={css.error}>{textError}</p>}
          {textPreview !== null && (
            <section className={css.importPreview}>
              <div className={css.previewHeader}>
                <h2 className={css.previewTitle}>{t('library.importPreviewTitle')}</h2>
                <button
                  type="button"
                  className={css.secondary}
                  disabled={textBusy !== null}
                  onClick={() => { setTextPreview(null); setTextError(null) }}
                >
                  {t('library.importCancel')}
                </button>
              </div>
              <input
                className={`${css.input} ${css.previewTitleInput}`}
                value={textTitle}
                placeholder={t('library.titlePlaceholder')}
                onChange={(event) => { setTextTitle(event.target.value) }}
              />
              <div className={css.previewGrid}>
                <span>{t('library.importEncoding')}: {textPreview.encoding.toUpperCase()}</span>
                <span>{t('library.importSize')}: {(textPreview.sourceBytes / 1024 / 1024).toFixed(2)} MB</span>
                <span>{t('library.importChapters')}: {textPreview.chapterCount}</span>
                <span>{t('library.importNumbered')}: {textPreview.numberedChapterCount}</span>
                <span>{t('library.importVolumes')}: {textPreview.volumeCount}</span>
                <span>{t('library.importChars')}: {textPreview.totalChars}</span>
                <span>{t('library.importFirst')}: {textPreview.firstChapterTitle}</span>
                <span>{t('library.importLast')}: {textPreview.lastChapterTitle}</span>
              </div>
              {textPreview.duplicateOf !== null && (
                <>
                  <p className={css.warning}>{t('library.importDuplicate')} {textPreview.duplicateOf.title}</p>
                  <label className={css.duplicateRow}>
                    <input
                      type="checkbox"
                      checked={textAllowDuplicate}
                      onChange={(event) => { setTextAllowDuplicate(event.target.checked) }}
                    />
                    <span>{t('library.importDuplicateAllow')}</span>
                  </label>
                </>
              )}
              {textPreview.warnings.map(warning => <p key={warning} className={css.warning}>{warning}</p>)}
              <div className={css.previewActions}>
                <button
                  type="button"
                  className={css.button}
                  disabled={textBusy !== null || textTitle.trim() === '' || (textPreview.duplicateOf !== null && !textAllowDuplicate)}
                  onClick={() => { void confirmTextImport() }}
                >
                  {textBusy === 'import' ? t('library.importing') : t('library.importConfirm')}
                </button>
                <button
                  type="button"
                  className={css.secondary}
                  disabled={textBusy !== null}
                  onClick={() => { setTextPreview(null) }}
                >
                  {t('library.importCancel')}
                </button>
              </div>
            </section>
          )}
          <div className={css.importRow}>
            <button
              type="button"
              className={css.secondary}
              disabled={busy !== null}
              onClick={() => {
                void act('import', async () => {
                  const result = await importLegacy()
                  setImported(`${String(result.books)} / ${String(result.chapters)}`)
                })
              }}
            >
              {busy === 'import' ? t('library.importing') : t('library.importLegacy')}
            </button>
            {imported !== null && <span className={css.note}>{t('library.importDone')} +{imported}</span>}
            <button
              type="button"
              className={css.secondary}
              onClick={() => { setShowArchived(current => !current) }}
            >
              {showArchived ? t('library.hideArchived') : t('library.showArchived')}
            </button>
          </div>
          <div className={css.importRow}>
            <input
              className={css.input}
              value={query}
              placeholder={t('library.searchPlaceholder')}
              onChange={(event) => { setQuery(event.target.value) }}
            />
          </div>
          {books.length === 0
            ? <p className={css.note}>{t('library.empty')}</p>
            : matchedBooks.length === 0
              ? <p className={css.note}>{t('library.noMatches')}</p>
              : (
                <ul className={css.grid}>
                  {matchedBooks.map(book => (
                    <li key={book.id} className={css.cardWrap} data-archived={book.archived === true}>
                      <button type="button" className={css.book} onClick={() => { openWorkbench(book.id) }}>
                        <span className={css.bookTitle}>{book.title}</span>
                        <span className={css.bookMeta}>{book.wordCount} {t('wordCount')}</span>
                        {book.archived === true && <span className={css.archivedBadge}>{t('library.archived')}</span>}
                        <span className={css.open}>{t('library.open')} <MaguaIcon name="arrow" size={16} /></span>
                      </button>
                      <button
                        type="button"
                        className={css.renameBook}
                        onClick={() => { openRename(book) }}
                      >
                        {t('library.rename')}
                      </button>
                      <button
                        type="button"
                        className={css.archiveBook}
                        onClick={() => { void act(`archive:${book.id}`, () => setBookArchived(book.id, book.archived !== true)) }}
                      >
                        {book.archived === true ? t('library.unarchive') : t('library.archive')}
                      </button>
                      <button
                        type="button"
                        className={css.exportText}
                        onClick={() => { void downloadBookText(book.id, book.title) }}
                      >
                        {t('library.exportText')}
                      </button>
                      <button
                        type="button"
                        className={css.exportBook}
                        onClick={() => { void downloadBook(book.id, book.title) }}
                      >
                        {t('library.exportBook')}
                      </button>
                      <button
                        type="button"
                        className={css.deleteBook}
                        onClick={() => {
                          if (!window.confirm(`${t('library.confirmDelete')} ${book.title}`)) return
                          void act(`delete:${book.id}`, () => deleteBook(book.id))
                        }}
                      >
                        {t('library.deleteBook')}
                      </button>
                      {renameBookId === book.id && (
                        <div className={css.renameRow}>
                          <input
                            className={css.input}
                            value={renameDraft}
                            aria-label={t('library.rename')}
                            autoFocus
                            onChange={(event) => { setRenameDraft(event.target.value) }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                void confirmRename(book.id)
                              }
                              if (event.key === 'Escape') {
                                event.preventDefault()
                                closeRename()
                              }
                            }}
                          />
                          <button
                            type="button"
                            className={css.button}
                            disabled={busy !== null || renameDraft.trim() === ''}
                            onClick={() => { void confirmRename(book.id) }}
                          >
                            {t('library.renameSave')}
                          </button>
                          <button
                            type="button"
                            className={css.secondary}
                            disabled={busy !== null}
                            onClick={closeRename}
                          >
                            {t('library.importCancel')}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          <section className={css.backupCard}>
            <div className={css.backupHeader}>
              <h2 className={css.backupTitle}>{t('backup.title')}</h2>
              <label className={css.backupOption}>
                <input
                  type="checkbox"
                  checked={includeDrafts}
                  onChange={(event) => { setIncludeDrafts(event.target.checked) }}
                />
                {t('backup.includeDrafts')}
              </label>
              <label className={css.backupOption}>
                <input
                  type="checkbox"
                  checked={includeHistory}
                  onChange={(event) => { setIncludeHistory(event.target.checked) }}
                />
                {t('backup.includeHistory')}
              </label>
              <label className={css.backupOption}>
                <input
                  type="checkbox"
                  checked={includeSnapshots}
                  onChange={(event) => { setIncludeSnapshots(event.target.checked) }}
                />
                {t('backup.includeSnapshots')}
              </label>
              <label className={css.backupOption}>
                <input
                  type="checkbox"
                  checked={incrementalBackup}
                  onChange={(event) => { setIncrementalBackup(event.target.checked) }}
                />
                {t('backup.incremental')}
              </label>
              <button
                type="button"
                className={css.secondary}
                disabled={busy !== null}
                onClick={() => { void createSnapshot() }}
              >
                {busy === 'backup' ? t('backup.creating') : t('backup.create')}
              </button>
            </div>
            <p className={css.note}>{t('backup.hint')}</p>
            <p className={css.note}>{t('backup.selectHint')}</p>
            <div className={css.backupHeader}>
              <button
                type="button"
                className={css.secondary}
                disabled={busy !== null || books.length === 0}
                onClick={() => {
                  if (backupSelectOpen) setBackupSelectOpen(false)
                  else openBackupSelection()
                }}
              >
                {backupSelectOpen ? t('backup.cancelSelection') : t('backup.chooseBooks')}
              </button>
              {backupSelectOpen && (
                <button
                  type="button"
                  className={css.secondary}
                  disabled={busy !== null || backupSelectedBookIds.length === 0}
                  onClick={() => { void createSelectedBackup() }}
                >
                  {t('backup.createSelected')}
                </button>
              )}
            </div>
            {backupSelectOpen && (
              <ul className={css.backupBooks}>
                {books.map((book) => {
                  const chapters = bookChapters[book.id]
                  return (
                    <li key={book.id} className={css.backupBook}>
                      <label>
                        <input
                          type="checkbox"
                          checked={backupSelectedBookIds.includes(book.id)}
                          onChange={() => { toggleBackupSelectedBook(book.id) }}
                        />
                        {book.title}
                      </label>
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={busy !== null}
                        onClick={() => { void toggleBookChapters(book.id) }}
                      >
                        {chapters === undefined ? t('backup.showChapters') : t('backup.hideChapters')}
                      </button>
                      {chapters !== undefined && (
                        <ul className={css.backupBooks}>
                          {chapters.map(chapter => (
                            <li key={chapter.id} className={css.backupBook}>
                              <span>{chapter.title} · {chapter.wordCount} {t('wordCount')}</span>
                              <button
                                type="button"
                                className={css.secondary}
                                disabled={busy !== null}
                                onClick={() => { void createChapterSnapshot(book.id, chapter.id, chapter.title) }}
                              >
                                {t('backup.backupThisChapter')}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {notice !== null && <p className={css.note}>{notice}</p>}
            <div className={css.backupHeader}>
              <span className={css.note}>{t('backup.restoreTarget')}</span>
              <select
                className={css.input}
                value={restoreTargetBookId}
                onChange={(event) => { setRestoreTargetBookId(event.target.value) }}
              >
                <option value="">{t('backup.restoreTargetPlaceholder')}</option>
                {books.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </div>
            {restoredRoot !== null && (
              <button
                type="button"
                className={css.secondary}
                disabled={busy !== null}
                onClick={() => { void act('open-restored', () => openLibrary(restoredRoot)) }}
              >
                {t('backup.open')}
              </button>
            )}
            {backups.length === 0
              ? <p className={css.note}>{t('backup.empty')}</p>
              : (
                <ul className={css.backupList}>
                  {backups.map(item => (
                    <li key={item.name} className={css.backupItem}>
                      <span className={css.backupName}>{item.name}</span>
                      <span className={css.bookMeta}>
          {t('backup.sizeMeta')
            .replace('{kilobytes}', (item.size / 1024).toFixed(0))
            .replace('{time}', new Date(item.createdAt).toLocaleString())}
                      </span>
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={busy !== null}
                        onClick={() => { void toggleBackupContents(item.name) }}
                      >
                        {busy === 'contents'
                          ? t('backup.loadingBooks')
                          : backupContents[item.name] === undefined ? t('backup.showBooks') : t('backup.hideBooks')}
                      </button>
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={busy !== null}
                        onClick={() => { void restoreSnapshot(item.name) }}
                      >
                        {busy === 'restore' ? t('backup.restoring') : t('backup.restore')}
                      </button>
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={busy !== null}
                        onClick={() => { void deleteSnapshot(item.name) }}
                      >
                        {busy === 'delete-backup' ? t('backup.deleting') : t('backup.delete')}
                      </button>
                      {backupContents[item.name] !== undefined && (
                        <ul className={css.backupBooks}>
                          {backupContents[item.name]?.map((book) => {
                            const chapterKey = backupChapterKey(item.name, book.index)
                            const chapters = backupChapters[chapterKey]
                            return (
                              <li key={book.index} className={css.backupBook}>
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={(selectedBackupBooks[item.name] ?? []).includes(book.index)}
                                    onChange={() => { toggleBackupBook(item.name, book.index) }}
                                  />
              {book.title} · {book.chapters} {t('backup.chapters')}{t('backup.canonIncluded').replace('{count}', String(book.canon))}
                                </label>
                                <button
                                  type="button"
                                  className={css.secondary}
                                  disabled={busy !== null}
                                  onClick={() => { void toggleBackupChapters(item.name, book.index) }}
                                >
                                  {chapters === undefined ? t('backup.showChapters') : t('backup.hideChapters')}
                                </button>
                                {chapters !== undefined && (
                                  <ul className={css.backupBooks}>
                                    {chapters.map(chapterItem => (
                                      <li key={chapterItem.index} className={css.backupBook}>
                                        <span>{chapterItem.title} · {chapterItem.wordCount} {t('wordCount')}</span>
                                        <button
                                          type="button"
                                          className={css.secondary}
                                          disabled={busy !== null}
                                          onClick={() => {
                                            void restoreChapterFromSnapshot(
                                              item.name,
                                              book.index,
                                              chapterItem.index,
                                              chapterItem.title,
                                            )
                                          }}
                                        >
                                          {t('backup.restoreChapter')}
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            <div className={css.row}>
              <input
                className={css.input}
                value={backupTarget}
                placeholder={t('backup.targetPlaceholder')}
                onChange={(event) => { setBackupTarget(event.target.value) }}
              />
            </div>
            <label className={css.backupOption}>
              <input
                type="checkbox"
                checked={restoreIncludeMaterials}
                onChange={(event) => { setRestoreIncludeMaterials(event.target.checked) }}
              />
              {t('backup.includeMaterials')}
            </label>
          </section>
        </>
      )}
    </div>
  )
}
