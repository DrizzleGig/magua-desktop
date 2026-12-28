/**
 * The single novel-domain service. UI actions and model tools both call this
 * service; only it opens the author-selected library directory. Agent tools
 * can read and propose, but cannot apply or discard a draft.
 */
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import {
  countWords,
  decodeNovelText,
  NovelError,
  NovelLibrary,
  parseNovelText,
  type AddCanonInput, type BackupBookInfo, type BackupChapterInfo, type BackupInfo, type Book, type BookPersona,
  type BookSearchResult, type CanonCheckResult,
  type CanonEntry, type CanonException, type Chapter,
  type ChapterDecision, type ChapterMeta,
  type CreateFanficBranchInput, type FanficBranch, type FanficBranchFile, type WriteFanficBranchChapterInput,
  type FanficBranchRevision, type RestoreFanficBranchRevisionInput,
  type ChapterTrashEntry,
  type ChapterReview, type CreateBackupOptions, type CreateBookInput, type CreateChapterInput, type CreateMaterialInput, type Draft, type DraftReviewSnapshot,
  type DeleteChapterOptions,
  type LegacyImportResult, type Material, type OriginSnapshot, type ProposeDraftInput, type RateChapterInput, type AddCommentInput, type ChapterComment,
  type ContextOverrides, type SetContextOverridesInput, type SetContextFocusRangeInput, type ContextFocusRangeResult,
  type SetContextFocusEntriesInput, type ContextFocusEntriesResult,
  type RecordCanonExceptionInput, type RecordCanonExceptionResult,
  type RecordDecisionInput, type RestoreBackupChapterInput, type RestoreBackupChapterResult,
  type RestoreBackupOptions, type RestoreResult, type RevisionRecord, type SavePersonaInput,
  type TextEncoding, type UndoAvailability, type UndoResult, type RedoAvailability, type RedoResult,
  type UpdateCanonInput, type UpdateMaterialInput,
  type WriteChapterInput,
} from '@magua/novel-core'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The single novel-domain service provided by `@magua/novel-host`. */
    novel: NovelService
  }
}

/** Preview of one plain-text source before the author confirms the import. */
export interface TextBookPreview {
  /** Absolute source path that will be re-read on import. */
  readonly path: string
  /** Source file name shown to the author. */
  readonly fileName: string
  /** Encoding that decoded the source without replacement characters. */
  readonly encoding: TextEncoding
  /** Suggested book title. */
  readonly title: string
  /** Parsed author, or an empty string. */
  readonly author: string
  /** Parsed introduction, or an empty string. */
  readonly description: string
  /** Every chapter record, including the preface. */
  readonly chapterCount: number
  /** Numbered `第N章` headings, excluding the preface. */
  readonly numberedChapterCount: number
  /** Distinct volume headings. */
  readonly volumeCount: number
  /** Volume headings in source order. */
  readonly volumes: string[]
  /** First chapter heading. */
  readonly firstChapterTitle: string
  /** Last chapter heading. */
  readonly lastChapterTitle: string
  /** Non-whitespace characters across every chapter. */
  readonly totalChars: number
  /** Source size in bytes. */
  readonly sourceBytes: number
  /** SHA-256 of the source bytes. */
  readonly sourceHash: string
  /** Non-fatal parser findings. */
  readonly warnings: string[]
  /** Existing book with the same source hash, when one is present. */
  readonly duplicateOf: { readonly id: string; readonly title: string } | null
}

/** Author confirmation for one plain-text import. */
export interface TextBookImportInput {
  /** Absolute source path returned by the preview. */
  readonly path: string
  /** Optional title override; the parsed title is used when empty. */
  readonly title?: string
  /** Preview hash; the import refuses a source that changed after preview. */
  readonly sourceHash?: string
  /** Author explicitly accepted a second copy of the same source. */
  readonly allowDuplicate?: boolean
}

/** Result of one committed plain-text import. */
export interface TextBookImportResult {
  /** The created book. */
  readonly book: Book
  /** Imported chapter records, including the preface. */
  readonly chapterCount: number
  /** Imported volume headings. */
  readonly volumeCount: number
  /** Wall-clock duration of read, parse, and commit. */
  readonly elapsedMs: number
}

/** Largest accepted plain-text source. */
const MAX_TEXT_BYTES = 32 * 1024 * 1024

interface TextSource {
  readonly path: string
  readonly fileName: string
  readonly bytes: number
  readonly hash: string
  readonly text: string
  readonly encoding: TextEncoding
}

function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error
}

/**
 * Read and decode one author-selected plain-text source.
 * @param filePath - path typed or picked by the author.
 * @param format - source family explicitly selected by the import adapter.
 * @returns decoded text, encoding, size, and source hash.
 * @throws `NovelError` when the path, extension, size, or encoding is unsupported.
 */
async function readTextSource(filePath: string, format: 'txt' | 'markdown'): Promise<TextSource> {
  const trimmed = filePath.trim()
  if (trimmed === '') throw new NovelError('INVALID_INPUT', '请填写 TXT 文件路径')
  const resolved = resolve(trimmed)
  const ext = extname(resolved).toLowerCase()
  if (format === 'markdown' ? ext !== '.md' && ext !== '.markdown' : ext !== '.txt') {
    throw new NovelError('INVALID_INPUT', '请选择 TXT 或 Markdown 文件')
  }
  let info
  try {
    info = await stat(resolved)
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      throw new NovelError('INVALID_INPUT', `找不到文件：${resolved}`)
    }
    throw error
  }
  if (!info.isFile()) throw new NovelError('INVALID_INPUT', `不是文件：${resolved}`)
  if (info.size === 0) throw new NovelError('INVALID_INPUT', 'TXT 文件为空')
  if (info.size > MAX_TEXT_BYTES) {
    throw new NovelError('INVALID_INPUT', `TXT 文件超过 ${String(MAX_TEXT_BYTES / 1024 / 1024)} MB 上限`)
  }
  const bytes = await readFile(resolved)
  const decoded = decodeNovelText(new Uint8Array(bytes))
  return {
    path: resolved,
    fileName: basename(resolved),
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
    text: decoded.text,
    encoding: decoded.encoding,
  }
}

/** Normalize only ATX chapter headings for splitting. Keep the original source snapshot verbatim. */
function parseManuscript(source: TextSource, format: 'txt' | 'markdown') {
  const text = format === 'markdown'
    ? source.text.replace(/^#{1,6}[ \t]+(?=第[零〇一二三四五六七八九十百千万两0-9]+[章节回卷]|序章|引子|尾声)/gmu, '')
    : source.text
  return parseNovelText(text, source.fileName, source.encoding)
}

/** Host-side novel service over one author-selected library directory. */
/** Compare library roots by their real filesystem location. */
function canonicalLibraryRoot(path: string): string {
  const resolved = resolve(path)
  let real = resolved
  try {
    real = realpathSync.native(resolved)
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return process.platform === 'win32' ? real.toLowerCase() : real
}

export class NovelService {
  #library: NovelLibrary | undefined
  #root: string | undefined
  #stateFile: string | undefined
  #backupRoot: string | undefined
  #workspaceRoot: string | undefined
  readonly #reviewListeners = new Set<(bookId?: string, chapterId?: string) => void>()

  #notifyReviews(bookId?: string, chapterId?: string): void {
    for (const listener of this.#reviewListeners) listener(bookId, chapterId)
  }

  /**
   * Signal the initial read and subsequent invalidations for one manuscript.
   * Each observer holds at most one wakeup, even if several writes finish before it reads.
   * @param bookId - watched book.
   * @param chapterId - watched chapter.
   * @param signal - lifetime of this subscription.
   * @returns wakeups only, with no manuscript or candidate data.
   */
  async *watchDraftReviews(bookId: string, chapterId: string, signal: AbortSignal): AsyncIterable<boolean> {
    if (signal.aborted) return
    let pending = Promise.withResolvers<void>()
    const changed = (book?: string, chapter?: string): void => {
      if (book === undefined || (book === bookId && (chapter === undefined || chapter === chapterId))) {
        pending.resolve()
      }
    }
    const stop = (): void => {
      this.#reviewListeners.delete(changed)
      pending.resolve()
    }
    this.#reviewListeners.add(changed)
    signal.addEventListener('abort', stop, { once: true })
    try {
      while (!signal.aborted) {
        yield true
        await pending.promise
        pending = Promise.withResolvers<void>()
      }
    } finally {
      signal.removeEventListener('abort', stop)
      stop()
    }
  }

  /**
   * @param options - state file, backup root, and the workspace-owned library root.
   */
  constructor(options: { stateFile?: string; backupRoot?: string; libraryRoot?: string } = {}) {
    this.#stateFile = options.stateFile
    this.#backupRoot = options.backupRoot
    this.#workspaceRoot = options.libraryRoot
  }

  /** Author-selected library root, undefined until `open` succeeds. */
  get root(): string | undefined {
    return this.#root
  }

  /** Whether the service has an opened library. */
  get ready(): boolean {
    return this.#library !== undefined
  }

  /**
   * Open or switch the library directory.
   * @param root - author-selected directory.
   */
  async open(root: string): Promise<void> {
    this.assertWorkspaceWritable(root)
    const library = await NovelLibrary.open(root, {
      ...(this.#backupRoot === undefined ? {} : { backupRoot: this.#backupRoot }),
      onReviewChange: (bookId, chapterId) => {
        if (this.#library === library) this.#notifyReviews(bookId, chapterId)
      },
    })
    this.#library = library
    this.#root = root
    this.#notifyReviews()
    await this.#remember(root)
  }

  /**
   * Reopen the library remembered by the state file, when it still exists.
   * @returns whether a remembered library was restored.
   */
  async restoreLast(): Promise<boolean> {
    if (this.#stateFile === undefined) return false
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#stateFile, 'utf8'))
      if (typeof parsed !== 'object' || parsed === null) return false
      const root = (parsed as { root?: unknown }).root
      if (typeof root !== 'string' || root === '' || !existsSync(root)) return false
      await this.open(root)
      return true
    } catch (_unreadableState) {
      // A missing or malformed state file just means "no remembered library".
      return false
    }
  }

  async #remember(root: string): Promise<void> {
    if (this.#stateFile === undefined) return
    try {
      await mkdir(dirname(this.#stateFile), { recursive: true })
      await writeFile(this.#stateFile, JSON.stringify({ root }), 'utf8')
    } catch (_unwritableState) {
      // Remembering the last library is best effort; opening still succeeded.
    }
  }

  private assertWorkspaceWritable(root: string): void {
    if (this.#workspaceRoot === undefined) return
    if (canonicalLibraryRoot(root) !== canonicalLibraryRoot(this.#workspaceRoot)) {
      throw new NovelError('INVALID_INPUT', '当前工作区的书库目录已固定，不能使用其他目录')
    }
  }

  private requireLibrary(): NovelLibrary {
    if (this.#library === undefined) {
      throw new NovelError('INVALID_INPUT', '书库尚未选择：请先在 Magua 设置里选择书库目录')
    }
    return this.#library
  }

  /**
   * Import the author's legacy v0.1 workspace, if present.
   * @returns counts of created and skipped records.
   */
  async importLegacy(): Promise<LegacyImportResult> {
    const library = this.requireLibrary()
    const appData = process.env.APPDATA
    if (appData === undefined) {
      throw new NovelError('INVALID_INPUT', '无法定位旧版数据目录：当前系统没有 APPDATA')
    }
    const legacyRoot = join(appData, 'Magua', 'workspace', '.magua-novel')
    const indexPath = join(legacyRoot, 'books.json')
    if (!existsSync(indexPath)) {
      throw new NovelError('INVALID_INPUT', '没有找到旧版 v0.1 数据')
    }
    const index = JSON.parse(await readFile(indexPath, 'utf8')) as { books?: Array<{ id?: unknown }> }
    let books = 0
    let chapters = 0
    let skipped = 0
    for (const item of index.books ?? []) {
      if (typeof item.id !== 'string') {
        skipped++
        continue
      }
      const metaPath = join(legacyRoot, 'books', item.id, 'book.json')
      if (!existsSync(metaPath)) {
        skipped++
        continue
      }
      const meta = JSON.parse(await readFile(metaPath, 'utf8')) as {
        title?: unknown
        chapters?: Array<{ id?: unknown; title?: unknown }>
      }
      const title = typeof meta.title === 'string' && meta.title.trim() !== '' ? meta.title : '未命名作品'
      const book = await library.createBook({ title })
      books++
      for (const chapter of meta.chapters ?? []) {
        if (typeof chapter.id !== 'string') {
          skipped++
          continue
        }
        const chapterTitle = typeof chapter.title === 'string' && chapter.title.trim() !== '' ? chapter.title : `第 ${chapters + 1} 章`
        const created = await library.createChapter(book.id, { title: chapterTitle })
        chapters++
        const contentPath = join(legacyRoot, 'books', item.id, 'chapters', `${chapter.id}.md`)
        if (!existsSync(contentPath)) continue
        const content = await readFile(contentPath, 'utf8')
        if (content.trim() === '') continue
        await library.writeChapter(book.id, created.id, { content, baseRevision: created.revision, source: 'import' })
      }
    }
    return { books, chapters, skipped }
  }

  /**
   * Read and parse one plain-text source without writing anything.
   * @param filePath - author-selected file.
   * @param format - optional Markdown import for the desktop picker.
   * @returns parsed structure, counts, warnings, and duplicate evidence.
   */
  async previewTextBook(filePath: string, format: 'txt' | 'markdown' = 'txt'): Promise<TextBookPreview> {
    const library = this.requireLibrary()
    const source = await readTextSource(filePath, format)
    const parsed = parseManuscript(source, format)
    const duplicate = (await library.listBooks()).find(book => book.sourceHash === source.hash)
    const totalChars = parsed.chapters.reduce((sum, chapter) => sum + countWords(chapter.content), 0)
    const firstChapter = parsed.chapters[0]
    const lastChapter = parsed.chapters[parsed.chapters.length - 1]
    return {
      path: source.path,
      fileName: source.fileName,
      encoding: source.encoding,
      title: parsed.title,
      author: parsed.author,
      description: parsed.description,
      chapterCount: parsed.chapters.length,
      numberedChapterCount: parsed.numberedChapterCount,
      volumeCount: parsed.volumes.length,
      volumes: parsed.volumes,
      firstChapterTitle: firstChapter?.title ?? '',
      lastChapterTitle: lastChapter?.title ?? '',
      totalChars,
      sourceBytes: source.bytes,
      sourceHash: source.hash,
      warnings: parsed.warnings,
      duplicateOf: duplicate === undefined ? null : { id: duplicate.id, title: duplicate.title },
    }
  }

  /**
   * Commit one confirmed plain-text import as a new book.
   * @param input - source path, optional title, and the preview hash.
   * @param format - the same source family used at preview time.
   * @returns the created book and import counts.
   * @throws `NovelError` when the source changed after preview or parsing fails.
   */
  async importTextBook(input: TextBookImportInput, format: 'txt' | 'markdown' = 'txt'): Promise<TextBookImportResult> {
    const library = this.requireLibrary()
    const started = Date.now()
    const source = await readTextSource(input.path, format)
    if (input.sourceHash !== undefined && input.sourceHash !== source.hash) {
      throw new NovelError('INVALID_INPUT', '文件在预览后已发生变化，请重新预览')
    }
    const parsed = parseManuscript(source, format)
    const duplicate = (await library.listBooks()).find(book => book.sourceHash === source.hash)
    if (duplicate !== undefined && input.allowDuplicate !== true) {
      throw new NovelError('INVALID_INPUT', `这本书已经导入过：${duplicate.title}；如仍要导入，请确认新建副本`)
    }
    const title = input.title?.trim() ?? ''
    const book = await library.importTextBook({
      title: title === '' ? parsed.title : title,
      author: parsed.author,
      description: parsed.description,
      chapters: parsed.chapters,
      sourceHash: source.hash,
      sourceName: source.fileName,
      sourceText: source.text,
    })
    return {
      book,
      chapterCount: parsed.chapters.length,
      volumeCount: parsed.volumes.length,
      elapsedMs: Date.now() - started,
    }
  }

  /** @returns every book, newest edit first. */
  async listBooks(): Promise<Book[]> {
    return this.requireLibrary().listBooks()
  }

  /**
   * @param bookId - book id.
   * @returns the book.
   */
  async getBook(bookId: string): Promise<Book> {
    return this.requireLibrary().getBook(bookId)
  }

  /**
   * Read the immutable original-source snapshot captured at TXT import.
   * @param bookId - book id.
   * @returns the validated snapshot, or null for books without one (older books, hand-created books).
   * @throws `NovelError` when the stored snapshot is corrupt, altered, or belongs to another source.
   */
  async getOriginSnapshot(bookId: string): Promise<OriginSnapshot | null> {
    return this.requireLibrary().getOriginSnapshot(bookId)
  }

  /**
   * @param input - title and optional metadata.
   * @returns the created book.
   */
  async createBook(input: CreateBookInput): Promise<Book> {
    return this.requireLibrary().createBook(input)
  }

  /** @returns material notes, newest edit first. */
  async listMaterials(): Promise<Material[]> {
    return this.requireLibrary().listMaterials()
  }

  /**
   * @param bookId - book id.
   * @returns whether the book was removed.
   */
  async deleteBook(bookId: string): Promise<boolean> {
    return this.requireLibrary().deleteBook(bookId)
  }

  /**
   * Rename one book without touching its chapters, counts, canon, materials, or backups.
   * @param bookId - book id.
   * @param title - new book title.
   * @returns the updated book.
   */
  async renameBook(bookId: string, title: string): Promise<Book> {
    return this.requireLibrary().renameBook(bookId, title)
  }

  /**
   * Archive or restore one book.
   * @param bookId - book id.
   * @param archived - whether the book is hidden from the active library.
   * @returns the updated book.
   */
  async setBookArchived(bookId: string, archived: boolean): Promise<Book> {
    return this.requireLibrary().setBookArchived(bookId, archived)
  }

  /**
   * @param bookId - book id.
   * @returns the book as Markdown.
   */
  async exportBook(bookId: string): Promise<string> {
    return this.requireLibrary().exportBook(bookId)
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the chapter as Markdown.
   */
  async exportChapter(bookId: string, chapterId: string): Promise<string> {
    return this.requireLibrary().exportChapter(bookId, chapterId)
  }

  /**
   * @param bookId - book id.
   * @returns the book as plain text.
   */
  async exportBookText(bookId: string): Promise<string> {
    return this.requireLibrary().exportBookText(bookId)
  }

  /** @returns metadata of the newly written backup. */
  async createBackup(options: CreateBackupOptions = {}): Promise<BackupInfo> {
    return this.requireLibrary().createBackup(options)
  }

  /**
   * Delete one backup file from `backups/`.
   * @param name - backup file name.
   * @returns true when the file was removed; false when it did not exist.
   */
  async deleteBackup(name: string): Promise<boolean> {
    return this.requireLibrary().deleteBackup(name)
  }
  /** @returns backup files newest first. */
  async listBackups(): Promise<BackupInfo[]> {
    return this.requireLibrary().listBackups()
  }

  /**
   * @param name - backup file name.
   * @param targetRoot - new library directory.
   * @returns counts of the restored content.
   */
  async listBackupContents(name: string): Promise<BackupBookInfo[]> {
    return this.requireLibrary().listBackupContents(name)
  }

  /**
   * Restore a backup into a new library; the current library is never written.
   * @param name - backup file name.
   * @param targetRoot - new absolute directory.
   * @param options - optional book selection.
   * @returns restored counts.
   */
  async restoreBackup(name: string, targetRoot: string, options: RestoreBackupOptions = {}): Promise<RestoreResult> {
    this.assertWorkspaceWritable(targetRoot)
    return this.requireLibrary().restoreBackup(name, targetRoot, options)
  }

  /**
   * List the chapters stored in one backup book.
   * @param name - backup file name.
   * @param bookIndex - 1-based book index inside the backup.
   * @returns 1-based chapter metadata in backup order.
   */
  async listBackupChapters(name: string, bookIndex: number): Promise<BackupChapterInfo[]> {
    return this.requireLibrary().listBackupChapters(name, bookIndex)
  }

  /**
   * Restore one chapter from a backup into an existing book.
   * @param name - backup file name.
   * @param input - 1-based source location and target book.
   * @returns the created chapter and source book title.
   */
  async restoreBackupChapter(name: string, input: RestoreBackupChapterInput): Promise<RestoreBackupChapterResult> {
    return this.requireLibrary().restoreBackupChapter(name, input)
  }

  /**
   * @param input - material title, body, and optional owning book.
   * @returns the created material.
   */
  async createMaterial(input: CreateMaterialInput): Promise<Material> {
    return this.requireLibrary().createMaterial(input)
  }

  /**
   * @param id - material id.
   * @param input - optional replacement fields.
   * @returns the updated material.
   */
  async updateMaterial(id: string, input: UpdateMaterialInput): Promise<Material> {
    return this.requireLibrary().updateMaterial(id, input)
  }

  /**
   * @param id - material id.
   * @returns whether a record was removed.
   */
  async deleteMaterial(id: string): Promise<boolean> {
    return this.requireLibrary().deleteMaterial(id)
  }

  /**
   * @param bookId - book id.
   * @returns chapter metadata in book order.
   */
  async listChapters(bookId: string): Promise<ChapterMeta[]> {
    return this.requireLibrary().listChapters(bookId)
  }

  /**
   * Search every chapter's prose.
   * @param bookId - book id.
   * @param query - literal search text.
   * @param limit - maximum hits in this page.
   * @param offset - matches to skip before this page.
   * @returns one page of matches, the total count, and whether later matches remain.
   */
  async searchBook(bookId: string, query: string, limit: number, offset: number = 0): Promise<BookSearchResult> {
    return this.requireLibrary().searchBook(bookId, query, limit, offset)
  }

  /**
   * Scan the whole book once and collect all matches up to a cap.
   * @param bookId - book id.
   * @param query - literal search text.
   * @returns all collected matches, the total count, and whether the cap cut results off.
   */
  async searchBookAll(bookId: string, query: string): Promise<BookSearchResult> {
    return this.requireLibrary().searchBookAll(bookId, query)
  }

  /**
   * @param bookId - book id.
   * @param input - chapter title.
   * @returns the created chapter.
   */
  async createChapter(bookId: string, input: CreateChapterInput): Promise<Chapter> {
    return this.requireLibrary().createChapter(bookId, input)
  }

  /**
   * Move one chapter and its records into the book's trash.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param options - how many trash entries to keep, 1–50; defaults to 10.
   * @returns whether the chapter was removed.
   */
  async deleteChapter(bookId: string, chapterId: string, options: DeleteChapterOptions = {}): Promise<boolean> {
    return this.requireLibrary().deleteChapter(bookId, chapterId, options)
  }

  /**
   * Read the prose of one trashed chapter without restoring it.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the chapter as it was when deleted.
   */
  async readChapterTrash(bookId: string, chapterId: string): Promise<Chapter> {
    return this.requireLibrary().readChapterTrash(bookId, chapterId)
  }
  /**
   * List the chapters kept in a book's trash.
   * @param bookId - book id.
   * @returns trashed chapter entries, newest deletion first.
   */
  async listChapterTrash(bookId: string): Promise<ChapterTrashEntry[]> {
    return this.requireLibrary().listChapterTrash(bookId)
  }

  /**
   * Restore a trashed chapter with its prose, history, snapshots, drafts, and sidecar records.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the restored chapter.
   */
  async restoreChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.requireLibrary().restoreChapter(bookId, chapterId)
  }

  /**
   * Permanently remove one chapter from the trash.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns true when a trashed chapter was removed.
   */
  async purgeChapter(bookId: string, chapterId: string): Promise<boolean> {
    return this.requireLibrary().purgeChapter(bookId, chapterId)
  }
  /**
   * Permanently remove every trashed chapter of one book.
   * @param bookId - book id.
   * @returns how many trash entries were removed.
   */
  async purgeChapterTrash(bookId: string): Promise<number> {
    return this.requireLibrary().purgeChapterTrash(bookId)
  }

  /**
   * Restore every trashed chapter of one book, oldest deletion first.
   * @param bookId - book id.
   * @returns how many chapters were restored.
   */
  async restoreChapterTrash(bookId: string): Promise<number> {
    return this.requireLibrary().restoreChapterTrash(bookId)
  }

  /**
   * Move one chapter one place up or down.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param offset - -1 to move up, 1 to move down.
   * @returns the moved chapter.
   */
  async moveChapter(bookId: string, chapterId: string, offset: number): Promise<Chapter> {
    return this.requireLibrary().moveChapter(bookId, chapterId, offset)
  }

  /**
   * Rename one chapter without touching prose, revisions, or order.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param title - new chapter title.
   * @returns the updated chapter.
   */
  async renameChapter(bookId: string, chapterId: string, title: string): Promise<Chapter> {
    return this.requireLibrary().renameChapter(bookId, chapterId, title)
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns chapter with prose.
   */
  async readChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.requireLibrary().readChapter(bookId, chapterId)
  }

  /** Read a single revision-pinned page without opening an editor. */
  async readChapterPage(bookId: string, chapterId: string, revision: number, page: number): Promise<{
    bookId: string; chapterId: string; revision: number; index: number; last: number
    start: number; end: number; total: number; text: string
  }> {
    return this.requireLibrary().readChapterPage(bookId, chapterId, revision, page)
  }

  /** List revision-pinned draft descriptors without the full texts. */
  proposalIndex(bookId: string, chapterId: string, revision: number): Promise<{
    bookId: string; chapterId: string; id: string; revision: number; baseRevision: number
    createdAt: string; status: string; size: number; tag: string
  }[]> {
    return this.requireLibrary().proposalIndex(bookId, chapterId, revision)
  }

  /** Read one page of a pinned draft without granting edit authority. */
  readProposalPage(bookId: string, chapterId: string, id: string, revision: number, index: number, tag: string): Promise<{
    bookId: string; chapterId: string; id: string; revision: number; index: number
    start: number; end: number; total: number; text: string; tag: string
  }> {
    return this.requireLibrary().readProposalPage(bookId, chapterId, id, revision, index, tag)
  }

  /** Read one active or historical page. Only active pages carry an edit tag. */
  inspectPage(bookId: string, chapterId: string, revision: number, page: number, history: number): Promise<{
    bookId: string; chapterId: string; revision: number; index: number; last: number
    start: number; end: number; total: number; text: string; tag: string
  }> {
    return this.requireLibrary().inspectPage(bookId, chapterId, revision, page, history)
  }

  /** Save an active page with the original full-version check. */
  writeChapterPage(bookId: string, chapterId: string, input: {
    baseRevision: number; index: number; start: number; end: number; tag: string; text: string
  }): Promise<{ chapter: Omit<Chapter, 'content'>; start: number; text: string }> {
    return this.requireLibrary().writeChapterPage(bookId, chapterId, input)
  }

  /** Commit an author edit through the same serialized library writer. */
  async writeChapterEdit(bookId: string, chapterId: string, input: {
    baseRevision: number; size: number; blocks: string[]; changes: { start: number; end: number; text: string }[]
  }): Promise<Chapter> {
    return this.requireLibrary().writeChapterEdit(bookId, chapterId, input)
  }

  /**
   * Check a chapter after an uncertain write, including pending book recovery.
   * @param bookId - book that owns the write.
   * @param chapterId - chapter selected when the write was sent.
   * @returns the settled chapter or a rejection if recovery is incomplete.
   */
  async settleChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.requireLibrary().settleChapter(bookId, chapterId)
  }

  /**
   * Record the author's gate decision on the chapter's current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - approved or rework, plus an optional note.
   * @returns the recorded decision.
   */
  async recordDecision(bookId: string, chapterId: string, input: RecordDecisionInput): Promise<ChapterDecision> {
    return this.requireLibrary().recordDecision(bookId, chapterId, input)
  }

  /**
   * List chapter decisions newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns recorded decisions.
   */
  async listDecisions(bookId: string, chapterId?: string): Promise<ChapterDecision[]> {
    return this.requireLibrary().listDecisions(bookId, chapterId)
  }

  /**
   * Record a reader-perspective rating of the chapter's current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - payoff, prose, and hook scores, plus an optional note.
   * @returns the recorded review.
   */
  async rateChapter(bookId: string, chapterId: string, input: RateChapterInput): Promise<ChapterReview> {
    return this.requireLibrary().rateChapter(bookId, chapterId, input)
  }

  /**
   * List chapter reviews newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns recorded reviews.
   */
  async listReviews(bookId: string, chapterId?: string): Promise<ChapterReview[]> {
    return this.requireLibrary().listReviews(bookId, chapterId)
  }

  /**
   * Add a reader comment on the current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - comment body.
   * @returns the saved comment.
   */
  async addComment(bookId: string, chapterId: string, input: AddCommentInput): Promise<ChapterComment> {
    return this.requireLibrary().addComment(bookId, chapterId, input)
  }

  /**
   * List reader comments newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns saved comments.
   */
  async listComments(bookId: string, chapterId?: string): Promise<ChapterComment[]> {
    return this.requireLibrary().listComments(bookId, chapterId)
  }

  /**
   * Delete one reader comment.
   * @param bookId - book id.
   * @param commentId - comment id.
   * @returns whether a comment was removed.
   */
  async deleteComment(bookId: string, commentId: string): Promise<boolean> {
    return this.requireLibrary().deleteComment(bookId, commentId)
  }

  /**
   * Read one chapter's context exclusions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns excluded material and canon ids.
   */
  async getContextOverrides(bookId: string, chapterId: string): Promise<ContextOverrides> {
    return this.requireLibrary().getContextOverrides(bookId, chapterId)
  }

  /**
   * Replace one chapter's context exclusions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - excluded ids.
   * @returns the saved exclusions.
   */
  async setContextOverrides(
    bookId: string,
    chapterId: string,
    input: SetContextOverridesInput,
  ): Promise<ContextOverrides> {
    return this.requireLibrary().setContextOverrides(bookId, chapterId, input)
  }

  /**
   * Write one focus value across a contiguous chapter range.
   * @param bookId - book id.
   * @param chapterId - first chapter in the range.
   * @param input - focus text and either a chapter count or the last chapter.
   * @returns updated chapter ids and the applied focus, if any.
   */
  async setContextFocusRange(
    bookId: string,
    chapterId: string,
    input: SetContextFocusRangeInput,
  ): Promise<ContextFocusRangeResult> {
    return this.requireLibrary().setContextFocusRange(bookId, chapterId, input)
  }

  /**
   * Write a different focus value to each listed chapter in one file write.
   * @param bookId - book id.
   * @param input - per-chapter focus entries; empty focus clears that chapter.
   * @returns updated chapter ids in book order.
   */
  async setContextFocusEntries(
    bookId: string,
    input: SetContextFocusEntriesInput,
  ): Promise<ContextFocusEntriesResult> {
    return this.requireLibrary().setContextFocusEntries(bookId, input)
  }

  /**
   * Count books and chapters whose focus contains one exact term.
   * @param term - focus term without a prefix.
   * @returns book and chapter counts.
   */
  async focusTermUsage(term: string): Promise<{ books: number; chapters: number }> {
    return this.requireLibrary().focusTermUsage(term)
  }

  /**
   * Rename or remove one exact focus term across every book.
   * @param from - focus term to replace.
   * @param to - replacement term, or null to remove it.
   * @returns changed book ids and chapter count.
   */
  async renameFocusTerm(from: string, to: string | null): Promise<{ books: string[]; chapters: number }> {
    return this.requireLibrary().renameFocusTerm(from, to)
  }

  /**
   * Read the book's persona card.
   * @param bookId - book id.
   * @returns the persona, or null before one is saved.
   */
  async getPersona(bookId: string): Promise<BookPersona | null> {
    return this.requireLibrary().getPersona(bookId)
  }

  /**
   * Save the book's persona card.
   * @param bookId - book id.
   * @param input - protagonist, narrative person, voice, and constraints.
   * @returns the saved persona.
   */
  async savePersona(bookId: string, input: SavePersonaInput): Promise<BookPersona> {
    return this.requireLibrary().savePersona(bookId, input)
  }

  /**
   * Add a structured canon entry.
   * @param bookId - book id.
   * @param input - kind, name, and optional detail.
   * @returns the created entry.
   */
  async addCanon(bookId: string, input: AddCanonInput): Promise<CanonEntry> {
    return this.requireLibrary().addCanon(bookId, input)
  }

  /**
   * List a book's canon entries.
   * @param bookId - book id.
   * @returns canon entries newest first.
   */
  async listCanon(bookId: string): Promise<CanonEntry[]> {
    return this.requireLibrary().listCanon(bookId)
  }

  /**
   * Check one chapter or every chapter against the book's structured canon.
   * @param bookId - book id.
   * @param chapterId - optional chapter id; omitted scans the whole book.
   * @returns deterministic issues and checked entry count; whole-book results also carry chapter fields and counts.
   */
  async checkCanon(bookId: string, chapterId?: string): Promise<CanonCheckResult> {
    return this.requireLibrary().checkCanon(bookId, chapterId)
  }

  /**
   * Check one branch chapter or every branch chapter against the book's structured canon.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - optional branch chapter id; omitted scans the whole branch.
   * @returns findings tagged with the branch chapter and checked entry count.
   */
  async checkFanficBranchCanon(bookId: string, branchId: string, chapterId?: string): Promise<CanonCheckResult> {
    return this.requireLibrary().checkFanficBranchCanon(bookId, branchId, chapterId)
  }

  /**
   * Delete one canon entry.
   * @param bookId - book id.
   * @param entryId - canon entry id.
   */
  async deleteCanon(bookId: string, entryId: string): Promise<void> {
    return this.requireLibrary().deleteCanon(bookId, entryId)
  }

  /**
   * Update one canon entry.
   * @param bookId - book id.
   * @param entryId - canon entry id.
   * @param input - new kind, name, and optional detail.
   * @returns the updated entry.
   */
  async updateCanon(bookId: string, entryId: string, input: UpdateCanonInput): Promise<CanonEntry> {
    return this.requireLibrary().updateCanon(bookId, entryId, input)
  }

  /**
   * List the branch-scoped canon exceptions stored for one book.
   * @param bookId - book id.
   * @returns stored exception records in file order.
   */
  async listCanonExceptions(bookId: string): Promise<CanonException[]> {
    return this.requireLibrary().listCanonExceptions(bookId)
  }

  /**
   * Record or replace one branch-scoped canon exception for a book.
   * @param bookId - book id.
   * @param input - finding, branch, decision, reason, timestamp, and optional pinned chapter revision.
   * @returns the written record and the complete new exception list.
   */
  async recordCanonException(
    bookId: string,
    input: RecordCanonExceptionInput,
  ): Promise<RecordCanonExceptionResult> {
    return this.requireLibrary().recordCanonException(bookId, input)
  }

  /**
   * Revoke one branch-scoped canon exception record by id.
   * @param bookId - book id.
   * @param id - id of the exception to remove.
   * @returns the remaining exception records.
   */
  async revokeCanonException(bookId: string, id: string): Promise<CanonException[]> {
    return this.requireLibrary().revokeCanonException(bookId, id)
  }

  /**
   * List the independent fanfic branches stored for one book.
   * @param bookId - book id.
   * @returns branch metadata, oldest first.
   */
  async listFanficBranches(bookId: string): Promise<FanficBranch[]> {
    return this.requireLibrary().listFanficBranches(bookId)
  }

  /**
   * Read one fanfic branch with its own chapter copies.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @returns the branch record and its independent chapters.
   */
  async readFanficBranch(bookId: string, branchId: string): Promise<FanficBranchFile> {
    return this.requireLibrary().readFanficBranch(bookId, branchId)
  }

  /**
   * Fork one book's chapters into a new independent fanfic branch.
   * @param bookId - book id.
   * @param input - name, optional parent branch, fork anchor, and timestamp.
   * @returns the created branch metadata.
   */
  async createFanficBranch(bookId: string, input: CreateFanficBranchInput): Promise<FanficBranch> {
    return this.requireLibrary().createFanficBranch(bookId, input)
  }

  /**
   * Write one branch-local chapter with optimistic revision checking.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - chapter id inside the branch copy.
   * @param input - new prose and expected branch chapter revision.
   * @returns the updated branch chapter.
   */
  async writeFanficBranchChapter(
    bookId: string,
    branchId: string,
    chapterId: string,
    input: WriteFanficBranchChapterInput,
  ): Promise<Chapter> {
    return this.requireLibrary().writeFanficBranchChapter(bookId, branchId, chapterId, input)
  }

  /**
   * List stored revision snapshots of a fanfic branch's chapters.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - optional chapter filter.
   * @returns revisions ordered by chapter id then revision ascending.
   */
  async listFanficBranchRevisions(
    bookId: string,
    branchId: string,
    chapterId?: string,
  ): Promise<FanficBranchRevision[]> {
    return this.requireLibrary().listFanficBranchRevisions(bookId, branchId, chapterId)
  }

  /**
   * Restore one branch chapter to an earlier stored revision as a new revision.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param input - chapter id, target revision, expected current revision, and optional time.
   * @returns the updated branch chapter.
   */
  async restoreFanficBranchRevision(
    bookId: string,
    branchId: string,
    input: RestoreFanficBranchRevisionInput,
  ): Promise<Chapter> {
    return this.requireLibrary().restoreFanficBranchRevision(bookId, branchId, input)
  }

  /**
   * Rename a fanfic branch without touching its chapters.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param name - new display name.
   * @returns the updated branch metadata.
   */
  async renameFanficBranch(bookId: string, branchId: string, name: string): Promise<FanficBranch> {
    return this.requireLibrary().renameFanficBranch(bookId, branchId, name)
  }

  /**
   * Delete one leaf fanfic branch.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @returns whether a branch file was removed.
   */
  async deleteFanficBranch(bookId: string, branchId: string): Promise<boolean> {
    return this.requireLibrary().deleteFanficBranch(bookId, branchId)
  }

  /**
   * Author-side direct write.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - prose and expected revision.
   * @returns the new revision.
   */
  async writeChapter(bookId: string, chapterId: string, input: WriteChapterInput): Promise<Chapter> {
    return this.requireLibrary().writeChapter(bookId, chapterId, input)
  }

  /**
   * Model-side proposal; never writes prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - candidate prose and expected revision.
   * @returns the stored draft.
   */
  async proposeDraft(bookId: string, chapterId: string, input: ProposeDraftInput): Promise<Draft> {
    return this.requireLibrary().proposeDraft(bookId, chapterId, input)
  }

  /**
   * Author-side application of a draft.
   * @param bookId - book id.
   * @param draftId - reviewed draft.
   * @param chapterId - expected chapter selected by the author.
   * @param baseRevision - draft revision shown at confirmation.
   * @param reviewedContent - exact candidate text displayed for this decision.
   * @returns committed chapter and updated draft.
   */
  async applyDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string | { size: number; blocks: string[] }): Promise<{ chapter: Chapter; draft: Draft }> {
    return this.requireLibrary().applyDraft(bookId, draftId, chapterId, baseRevision, reviewedContent)
  }

  /**
   * Author-side discard.
   * @param bookId - book id.
   * @param draftId - reviewed draft.
   * @param chapterId - expected chapter selected by the author.
   * @param baseRevision - draft revision shown at confirmation.
   * @param reviewedContent - exact candidate text displayed for this decision.
   * @returns the discarded draft.
   */
  async discardDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string | { size: number; blocks: string[] }): Promise<Draft> {
    return this.requireLibrary().discardDraft(bookId, draftId, chapterId, baseRevision, reviewedContent)
  }

  /**
   * Read the chapter and drafts together without completing a pending write.
   * @param bookId - owner of the chapter.
   * @param chapterId - chapter to review.
   * @returns current prose, candidates and available original versions.
   */
  async readDraftReviews(bookId: string, chapterId: string): Promise<DraftReviewSnapshot> {
    return this.requireLibrary().readDraftReviews(bookId, chapterId)
  }

  /**
   * @param bookId - book id.
   * @param chapterId - optional filter.
   * @returns drafts newest first.
   */
  async listDrafts(bookId: string, chapterId?: string): Promise<Draft[]> {
    return this.requireLibrary().listDrafts(bookId, chapterId)
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns revision records oldest first.
   */
  async listRevisions(bookId: string, chapterId: string): Promise<RevisionRecord[]> {
    return this.requireLibrary().listRevisions(bookId, chapterId)
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns whether the latest revision is an undoable AI change.
   */
  async undoInfo(bookId: string, chapterId: string): Promise<UndoAvailability> {
    return this.requireLibrary().undoInfo(bookId, chapterId)
  }

  /**
   * Undo the latest agent revision by committing its pre-change prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  async undoAgentChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult> {
    return this.requireLibrary().undoAgentChange(bookId, chapterId, baseRevision)
  }

  /**
   * Undo the latest author save by committing its pre-save prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  async undoAuthorChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult> {
    return this.requireLibrary().undoAuthorChange(bookId, chapterId, baseRevision)
  }

  /**
   * Undo consecutive agent revisions by committing the pre-change prose as one undo revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @param count - how many consecutive agent revisions to undo.
   * @returns the new chapter and restored revision.
   */
  async undoAgentChanges(
    bookId: string,
    chapterId: string,
    baseRevision: number,
    count: number,
  ): Promise<UndoResult> {
    return this.requireLibrary().undoAgentChanges(bookId, chapterId, baseRevision, count)
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns whether the latest undo can be redone.
   */
  async redoInfo(bookId: string, chapterId: string): Promise<RedoAvailability> {
    return this.requireLibrary().redoInfo(bookId, chapterId)
  }

  /**
   * Redo the latest undo by committing its pre-undo prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  async redoAgentChanges(bookId: string, chapterId: string, baseRevision: number): Promise<RedoResult> {
    return this.requireLibrary().redoAgentChanges(bookId, chapterId, baseRevision)
  }

  /**
   * Restore the prose of one earlier revision as a new revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param revision - earlier revision whose prose should replace the current prose.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  async restoreRevision(
    bookId: string,
    chapterId: string,
    revision: number,
    baseRevision: number,
  ): Promise<UndoResult> {
    return this.requireLibrary().restoreRevision(bookId, chapterId, revision, baseRevision)
  }
}
