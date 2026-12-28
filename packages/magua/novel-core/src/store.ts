/**
 * File-backed novel store. `NovelLibrary` is the only writer of a library
 * directory: books, chapters, candidate drafts and append-only revisions.
 * Callers pass a `baseRevision` for every write; a stale revision is rejected
 * rather than overwritten.
 *
 * Layout:
 *   <root>/books/<bookId>/book.json
 *   <root>/books/<bookId>/chapters/<chapterId>.json
 *   <root>/books/<bookId>/drafts/<draftId>.json
 *   <root>/books/<bookId>/revisions/<chapterId>.jsonl
 */
import { createHash, randomUUID } from 'node:crypto'
import { access, appendFile, lstat, mkdir, open as openFile, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { constants as zlib, deflateRaw, inflateRawSync } from 'node:zlib'
import { NovelConflictError, NovelError, NovelNotFoundError } from './errors.ts'
import { checkCanonEntries, checkChapterDateOrder, isFanficBranchId } from './canon-check.ts'
import {
  remapRestoredCanonExceptions,
  recordCanonException as recordCanonExceptionRecord,
  revokeCanonException as revokeCanonExceptionRecords,
} from './canon-exceptions.ts'
import { boundDraftEvidence, isDraftEvidence } from './draft-evidence.ts'
import { fanficBranchName, isFanficBranchFile } from './fanfic-branches.ts'
import type {
  AddCanonInput, AddCommentInput, BackupBook, BackupBookInfo, BackupCanonEntry, BackupChapter, BackupChapterInfo,
  BackupDraft, BackupInfo, BackupMaterial,
  BackupRevision,
  BackupSnapshot,
  Book, BookPersona, BookSearchHit,
  BookSearchResult, BookStatus,
  CanonCheckResult, CanonEntry, CanonException, CanonIssue, Chapter, ChapterComment, ChapterDecision, ChapterMeta, ChapterReview, ChapterTrashEntry, ContextOverrides,
  CreateBackupOptions, CreateBookInput, CreateChapterInput, DeleteChapterOptions,
  CreateFanficBranchInput, FanficBranch, FanficBranchFile, FanficBranchForkAnchor, WriteFanficBranchChapterInput,
  FanficBranchRevision, RestoreFanficBranchRevisionInput,
  CreateMaterialInput, DecisionOption, Draft, DraftReviewSnapshot,
  LibraryBackup, Material, OriginSnapshot, ProposeDraftInput, RateChapterInput, RecordDecisionInput,
  RecordCanonExceptionInput, RecordCanonExceptionResult,
  RestoreBackupChapterInput, RestoreBackupChapterResult, RestoreBackupOptions, RestoreResult, RevisionRecord, RevisionSnapshot,
  RevisionSource,
  RenameFocusResult, FocusTermUsage, SavePersonaInput, SetContextOverridesInput,
  SetContextFocusRangeInput, ContextFocusRangeResult, ContextFocusEntriesResult, SetContextFocusEntriesInput, UndoAvailability,
  UndoResult, RedoAvailability, RedoResult, UpdateCanonInput, UpdateMaterialInput, WriteChapterInput,
} from './types.ts'
import type { ImportTextBookInput } from './text-import.ts'

const LIBRARY_VERSION = 1

/** Upper bound on issues returned by one full-book canon scan. */
const MAX_BOOK_CANON_ISSUES = 500

/** Trashed chapters kept per book; older deletions are removed when the cap is exceeded. */
const MAX_CHAPTER_TRASH = 10

/** Largest per-book trash retention the author may choose. */
const MAX_TRASH_KEEP = 50

/** Largest trash age limit the author may choose, in days. */
const MAX_TRASH_AGE_DAYS = 3650

/** Directory under the library root that holds backup files. */
const BACKUP_DIRECTORY = 'backups'
/** Accepted backup file names; never a path. */
const BACKUP_FILE = /^backup-\d{8}-\d{6}(?:-\d+)?\.json$/

/** Largest number of backups `keepLatest` may retain. */
const MAX_BACKUP_KEEP = 100

/** Longest paragraph excerpt accepted as focus. */
const MAX_FOCUS_EXCERPT = 300

/** File name of the immutable origin snapshot inside one book directory. */
const ORIGIN_SNAPSHOT_FILE = 'origin-snapshot.json'

/** Largest origin snapshot text accepted at import, measured as UTF-8 bytes. */
const MAX_ORIGIN_TEXT_BYTES = 64 * 1024 * 1024

/** Lowercase SHA-256 hex digest. */
const SHA256_HEX = /^[0-9a-f]{64}$/

/** Exact key set of a version 1 origin snapshot file. */
const ORIGIN_SNAPSHOT_KEYS: ReadonlySet<string> = new Set([
  'version', 'sourceName', 'sourceHash', 'capturedAt', 'chars', 'textHash', 'text',
])

/** One path segment the store may join under its root; UUIDs and imported slugs use this alphabet. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

/** Finding categories a stored branch canon exception may carry. */
const CANON_EXCEPTION_ISSUE_KINDS: ReadonlySet<string> = new Set([
  'number-conflict', 'alias-collision', 'empty-detail', 'conflict', 'state-conflict',
  'timeline-conflict', 'timeline-reference', 'timeline-date', 'timeline-date-order',
  'timeline-date-range', 'timeline-order-cycle', 'timeline-date-chain', 'prose-date-order',
])

/** Keep baseline verification data private to the library and its backups. */
type DraftFile = Draft & Pick<BackupDraft, 'baseChapterId' | 'baseContentHash'>

function publicDraft({ baseChapterId: _owner, baseContentHash: _hash, ...draft }: DraftFile): Draft {
  return draft
}

/** A commit that has been journaled but may not have reached every file. */
interface CommitJournal {
  readonly version: 1
  readonly chapter: Chapter
  readonly revision: RevisionRecord
  readonly book: BookFile
  readonly draft?: DraftFile
  /** Pre-change prose for an agent commit, recovered before the chapter. */
  readonly snapshot?: RevisionSnapshot
}

/** Internal book file shape; counts are stored so listing does not read prose. */
interface BookFile extends Book {
  version: number
}

/** One chapter in the persistent search corpus; the lowercase copy is derived on load. */
interface SearchCorpusEntryFile {
  readonly id: string
  readonly mtimeMs: number
  readonly size: number
  readonly meta: ChapterMeta
  readonly content: string
}

/** One chapter prepared for matching; `lower` is never persisted because it doubles the file. */
interface SearchCorpusEntry extends SearchCorpusEntryFile {
  readonly lower: string
}

/** Persistent prose cache for one book. */
interface SearchCorpusFile {
  readonly version: 2
  readonly bookId: string
  readonly bookUpdatedAt: string
  readonly entries: readonly SearchCorpusEntryFile[]
}

/** One cached chapter metadata entry. */
interface ChapterIndexEntry {
  readonly id: string
  readonly ctimeMs?: number
  readonly ino?: number
  readonly mtimeMs: number
  readonly size: number
  readonly meta: ChapterMeta
}

/** Persistent chapter metadata cache for one book. */
interface ChapterIndexFile {
  readonly version: 1
  readonly bookId: string
  readonly bookUpdatedAt: string
  readonly entries: readonly ChapterIndexEntry[]
}

/** Serializes writers for one library root inside this process. */
class Mutex {
  private tail: Promise<void> = Promise.resolve()

  async run<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.tail
    let release: () => void = () => {}
    this.tail = new Promise<void>((resolveTail) => { release = resolveTail })
    await previous
    try {
      return await task()
    } finally {
      release()
    }
  }
}

const mutexes = new Map<string, Mutex>()

function mutexFor(root: string): Mutex {
  const key = resolve(root).toLowerCase()
  let mutex = mutexes.get(key)
  if (mutex === undefined) {
    mutex = new Mutex()
    mutexes.set(key, mutex)
  }
  return mutex
}

function now(): string {
  return new Date().toISOString()
}

/** Next book/chapter timestamp, strictly later than every timestamp it replaces. */
function nextTimestamp(...previous: readonly (string | undefined)[]): string {
  let millis = Date.now()
  for (const value of previous) {
    if (value === undefined) continue
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed) && parsed >= millis) millis = parsed + 1
  }
  return new Date(millis).toISOString()
}

/** Product word count: non-whitespace code points, so CJK prose counts per character. */
export function countWords(content: string): number {
  // Start with UTF-16 length and subtract whitespace and the second
  // code unit of each surrogate pair. Never build an array of the book.
  let count = content.length
  const skip = /\s|[\uD800-\uDBFF][\uDC00-\uDFFF]/g
  while (skip.test(content)) count--
  return count
}

/** SHA-256 of the exact prose bytes used for revision integrity. */
export function hashContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBook(value: unknown): value is BookFile {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.author === 'string'
    && typeof value.description === 'string'
    && typeof value.status === 'string'
    && Array.isArray(value.chapterIds)
    && value.chapterIds.every(id => typeof id === 'string')
    && typeof value.chapterCount === 'number'
    && typeof value.wordCount === 'number'
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string'
    && (value.archived === undefined || typeof value.archived === 'boolean')
    && (value.sourceHash === undefined || typeof value.sourceHash === 'string')
    && (value.sourceName === undefined || typeof value.sourceName === 'string')
    && typeof value.version === 'number'
}

function isChapter(value: unknown): value is Chapter {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.title === 'string'
    && typeof value.order === 'number'
    && typeof value.revision === 'number'
    && typeof value.wordCount === 'number'
    && typeof value.content === 'string'
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string'
    && (value.volume === undefined || typeof value.volume === 'string')
}

/** Records removed with a trashed chapter; restoring appends them back to their book files. */
interface ChapterTrashSidecar {
  readonly version: 1
  readonly comments: readonly unknown[]
  readonly reviews: readonly unknown[]
  readonly decisions: readonly unknown[]
  readonly contextOverride: unknown | null
}

function isChapterTrashSidecar(value: unknown): value is ChapterTrashSidecar {
  return isRecord(value)
    && value.version === 1
    && Array.isArray(value.comments)
    && Array.isArray(value.reviews)
    && Array.isArray(value.decisions)
    && (value.contextOverride === null || isRecord(value.contextOverride))
}

function isChapterTrashEntry(value: unknown): value is ChapterTrashEntry {
  return isRecord(value)
    && value.version === 1
    && typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.title === 'string'
    && typeof value.order === 'number'
    && typeof value.wordCount === 'number'
    && typeof value.revision === 'number'
    && typeof value.deletedAt === 'string'
}

function isChapterMeta(value: unknown): value is ChapterMeta {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.title === 'string'
    && typeof value.order === 'number'
    && typeof value.revision === 'number'
    && typeof value.wordCount === 'number'
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string'
    && (value.volume === undefined || typeof value.volume === 'string')
}

function isSearchCorpus(value: unknown): value is SearchCorpusFile {
  if (!isRecord(value)) return false
  return value.version === 2
    && typeof value.bookId === 'string'
    && typeof value.bookUpdatedAt === 'string'
    && Array.isArray(value.entries)
    && value.entries.every(entry => isRecord(entry)
      && typeof entry.id === 'string'
      && typeof entry.mtimeMs === 'number'
      && typeof entry.size === 'number'
      && isChapterMeta(entry.meta)
      && typeof entry.content === 'string')
}

function isChapterIndex(value: unknown): value is ChapterIndexFile {
  if (!isRecord(value)) return false
  return value.version === 1
    && typeof value.bookId === 'string'
    && typeof value.bookUpdatedAt === 'string'
    && Array.isArray(value.entries)
    && value.entries.every(entry => isRecord(entry)
      && typeof entry.id === 'string'
      && typeof entry.mtimeMs === 'number'
      && typeof entry.size === 'number'
      && isChapterMeta(entry.meta))
}

function isRevisionScope(value: unknown): boolean {
  return value === undefined || value === 'source' || value === 'local'
}

function isDraft(value: unknown): value is DraftFile {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.baseRevision === 'number'
    && (value.baseChapterId === undefined || typeof value.baseChapterId === 'string')
    && (value.baseContentHash === undefined || typeof value.baseContentHash === 'string')
    && isRevisionScope(value.revisionScope)
    && typeof value.content === 'string'
    && (value.status === 'proposed' || value.status === 'applied' || value.status === 'discarded')
    && typeof value.createdAt === 'string'
    && (value.evidence === undefined || isDraftEvidence(value.evidence))
}

function isDecisionOption(value: unknown): value is DecisionOption {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.label === 'string'
    && typeof value.cost === 'string'
    && typeof value.risk === 'string'
}

function isDecision(value: unknown): value is ChapterDecision {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.revision === 'number'
    && (value.decision === 'approved' || value.decision === 'rework')
    && typeof value.note === 'string'
    && typeof value.createdAt === 'string'
    && (value.options === undefined
      || (Array.isArray(value.options) && value.options.every(isDecisionOption)))
    && (value.chosenOptionId === undefined || typeof value.chosenOptionId === 'string')
}

function isReview(value: unknown): value is ChapterReview {
  if (!isRecord(value)) return false
  const score = (input: unknown): boolean => typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= 5
  return typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.revision === 'number'
    && score(value.payoff) && score(value.prose) && score(value.hook)
    && typeof value.note === 'string'
    && typeof value.createdAt === 'string'
}

function isComment(value: unknown): value is ChapterComment {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.revision === 'number'
    && typeof value.body === 'string'
    && (value.quote === undefined || typeof value.quote === 'string')
    && (value.quoteOffset === undefined || typeof value.quoteOffset === 'number')
    && typeof value.createdAt === 'string'
}

function isContextOverrides(value: unknown): value is ContextOverrides {
  return isRecord(value)
    && Array.isArray(value.materialIds)
    && value.materialIds.every(id => typeof id === 'string')
    && Array.isArray(value.canonIds)
    && value.canonIds.every(id => typeof id === 'string')
    && (value.includeMaterialIds === undefined
      || (Array.isArray(value.includeMaterialIds) && value.includeMaterialIds.every(id => typeof id === 'string')))
    && (value.includeCanonIds === undefined
      || (Array.isArray(value.includeCanonIds) && value.includeCanonIds.every(id => typeof id === 'string')))
    && (value.focus === undefined || typeof value.focus === 'string')
    && (value.focusExcerpt === undefined || typeof value.focusExcerpt === 'string')
}

function isCanon(value: unknown): value is CanonEntry {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && (value.kind === 'entity' || value.kind === 'fact' || value.kind === 'timeline')
    && typeof value.name === 'string'
    && typeof value.detail === 'string'
    && (value.aliases === undefined
      || (Array.isArray(value.aliases) && value.aliases.every(alias => typeof alias === 'string')))
    && (value.constraints === undefined || typeof value.constraints === 'string')
    && typeof value.createdAt === 'string'
}

/** On-disk wrapper for one book's branch canon exceptions. */
interface CanonExceptionsFile {
  readonly version: 1
  readonly bookId: string
  readonly exceptions: readonly CanonException[]
}

/** Strict persisted-record validation: legacy or unrecognized data must fail loudly, never read as empty. */
function isCanonException(value: unknown): value is CanonException {
  if (!isRecord(value)) return false
  const hasEntryId = value.entryId !== undefined
  const hasEntryName = value.entryName !== undefined
  return typeof value.id === 'string' && value.id.trim() !== ''
    && typeof value.branchId === 'string' && value.branchId.trim() !== ''
    && (!hasEntryId || (typeof value.entryId === 'string' && value.entryId.trim() !== ''))
    && (!hasEntryName || (typeof value.entryName === 'string' && value.entryName.trim() !== ''))
    && (hasEntryId || hasEntryName)
    && typeof value.issueKind === 'string' && CANON_EXCEPTION_ISSUE_KINDS.has(value.issueKind)
    && (value.chapterId === null || (typeof value.chapterId === 'string' && value.chapterId.trim() !== ''))
    && (value.evidenceHash === null || (typeof value.evidenceHash === 'string' && value.evidenceHash !== ''))
    && typeof value.issueFingerprint === 'string' && value.issueFingerprint.trim() !== ''
    && (value.chapterRevision === undefined
      || (typeof value.chapterRevision === 'number' && Number.isInteger(value.chapterRevision) && value.chapterRevision >= 1))
    && (value.decision === 'allow' || value.decision === 'deviation')
    && typeof value.reason === 'string' && value.reason.trim() !== ''
    && typeof value.createdAt === 'string' && value.createdAt.trim() !== ''
    && typeof value.updatedAt === 'string' && value.updatedAt.trim() !== ''
    && typeof value.revision === 'number' && Number.isInteger(value.revision) && value.revision >= 1
}

function isCanonExceptionsFile(value: unknown): value is CanonExceptionsFile {
  return isRecord(value)
    && value.version === 1
    && typeof value.bookId === 'string'
    && Array.isArray(value.exceptions)
    && value.exceptions.every(isCanonException)
}

function normalizeAliases(input: readonly string[] | undefined): string[] {
  const seen = new Set<string>()
  for (const raw of input ?? []) {
    const alias = raw.trim().slice(0, 50)
    if (alias !== '' && !seen.has(alias)) seen.add(alias)
    if (seen.size >= 10) break
  }
  return [...seen]
}

function isPersona(value: unknown): value is BookPersona {
  if (!isRecord(value)) return false
  return typeof value.bookId === 'string'
    && typeof value.protagonist === 'string'
    && (value.person === 'first' || value.person === 'third-limited' || value.person === 'omniscient')
    && typeof value.voice === 'string'
    && typeof value.constraints === 'string'
    && typeof value.updatedAt === 'string'
}

function isRevision(value: unknown): value is RevisionRecord {
  if (!isRecord(value)) return false
  return typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.revision === 'number'
    && typeof value.contentHash === 'string'
    && (value.previousContentHash === null || typeof value.previousContentHash === 'string')
    && typeof value.at === 'string'
    && (value.source === 'author' || value.source === 'agent' || value.source === 'import'
      || value.source === 'undo' || value.source === 'redo')
    && (value.draftId === undefined || typeof value.draftId === 'string')
    && (value.undoneRevision === undefined || typeof value.undoneRevision === 'number')
    && (value.restoredRevision === undefined || typeof value.restoredRevision === 'number')
    && (value.redoRevisions === undefined
      || (Array.isArray(value.redoRevisions) && value.redoRevisions.every(revision => typeof revision === 'number')))
    && (value.undoneDraftId === undefined || typeof value.undoneDraftId === 'string')
    && (value.undoneCount === undefined || typeof value.undoneCount === 'number')
    && (value.undoneDraftIds === undefined
      || (Array.isArray(value.undoneDraftIds) && value.undoneDraftIds.every(id => typeof id === 'string')))
}

function isRevisionSnapshot(value: unknown): value is RevisionSnapshot {
  if (!isRecord(value)) return false
  return value.version === 1
    && typeof value.bookId === 'string'
    && typeof value.chapterId === 'string'
    && typeof value.revision === 'number'
    && typeof value.content === 'string'
    && typeof value.contentHash === 'string'
    && typeof value.at === 'string'
}

function isCommitJournal(value: unknown): value is CommitJournal {
  if (!isRecord(value) || value.version !== 1) return false
  return isChapter(value.chapter)
    && isRevision(value.revision)
    && isBook(value.book)
    && (value.draft === undefined || isDraft(value.draft))
    && (value.snapshot === undefined || isRevisionSnapshot(value.snapshot))
}

interface PageEdit {
  baseRevision: number
  index: number
  start: number
  end: number
  tag: string
  text: string
}

const pageWidth = 32768
const pageEdge = 4096
function pageCut(window: string, from: number, total: number, at: number) {
  if (at <= 0 || at >= total) return Math.min(total, at)
  const begin = at - from - pageEdge
  const around = window.slice(begin, begin + 2 * pageEdge)
  const segment = new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(around).containing(pageEdge)
  return at - pageEdge + (segment?.index ?? pageEdge)
}

function replacePage(content: string, edit: PageEdit) {
  const { index, start, end, text, tag } = edit
  if (!Number.isSafeInteger(index) || index < 0 || index * pageWidth >= content.length ||
      typeof text !== 'string' || text.length > 65536 ||
      start !== pageCut(content, 0, content.length, index * pageWidth) ||
      end !== pageCut(content, 0, content.length, (index + 1) * pageWidth) ||
      tag !== pieceHash(content)) throw damaged()
  return content.slice(0, start) + text + content.slice(end)
}

interface DraftProof { size: number; blocks: string[] }

function matchesReview(content: string, reviewed: string | DraftProof): boolean {
  if (typeof reviewed === 'string') return content === reviewed
  if (!reviewed || reviewed.size !== content.length || !Array.isArray(reviewed.blocks) ||
      reviewed.blocks.length !== Math.ceil(content.length / PIECE_SIZE)) return false
  for (let i = 0; i < content.length; i += PIECE_SIZE) {
    if (pieceHash(content.slice(i, i + PIECE_SIZE)) !== reviewed.blocks[i / PIECE_SIZE]) return false
  }
  return true
}

interface AuthorEdit {
  baseRevision: number
  size: number
  blocks: string[]
  changes: { start: number; end: number; text: string }[]
}

// Bind every offset to exact original UTF-16 units, including unpaired surrogates.
// Validate before creating any snapshot. Never retry a rejected edit as a full write.
function applyAuthorEdit(base: string, edit: AuthorEdit): string {
  if (edit.size !== base.length || base.length < 1_000_000 ||
      edit.blocks.length !== Math.ceil(base.length / PIECE_SIZE) ||
      !edit.changes.length || edit.changes.length > 64) throw damaged()
  for (let i = 0; i < base.length; i += PIECE_SIZE) {
    if (pieceHash(base.slice(i, i + PIECE_SIZE)) !== edit.blocks[i / PIECE_SIZE]) throw damaged()
  }
  let at = 0
  let inserted = 0
  const parts: string[] = []
  for (const { start, end, text } of edit.changes) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < at || end < start || end > base.length || typeof text !== 'string') throw damaged()
    inserted += text.length
    if (inserted > 65536) throw damaged()
    parts.push(base.slice(at, start), text)
    at = end
  }
  parts.push(base.slice(at))
  return parts.join('')
}

// Large chapters and their history share immutable, chapter-local pieces.
// The on-disk content is an object, never an empty or truncated string that
// an older library could mistake for editable prose. Backups expand to text.
const PIECE_SIZE = 131072
const PACK_AT = 8 * PIECE_SIZE
const MAX_PIECES = 8192
interface Piece { hash: string; size: number }
interface PackedText { format: 'magua-pieces-1'; length: number; hash: string; pieces: Piece[] }
const layouts = new WeakMap<object, PackedText>()
// Reads stay read-only. A later explicit save can rebuild a bad first
// copy from the independently checked second copy before sharing it again.
const repairOnSave = new WeakMap<PackedText, Map<string, string>>()

function damaged(): NovelError {
  return new NovelError('INVALID_INPUT', '长章分块或历史无法核对。请保留书库和恢复记录，从独立备份核实原稿。')
}

// UTF-16 preserves source offsets, CRLF and even split surrogate pairs.
function pieceHash(text: string): string {
  return createHash('sha256').update(text, 'utf16le').digest('hex')
}

function isPacked(value: unknown): value is PackedText {
  if (!isRecord(value) || value.format !== 'magua-pieces-1' ||
      !Number.isSafeInteger(value.length) || typeof value.hash !== 'string' ||
      !Array.isArray(value.pieces) || value.pieces.length > MAX_PIECES) return false
  let total = 0
  for (const piece of value.pieces) {
    if (!isRecord(piece) || typeof piece.hash !== 'string' || !/^[a-f0-9]{64}$/.test(piece.hash) ||
        typeof piece.size !== 'number' || !Number.isSafeInteger(piece.size) ||
        piece.size < 1 || piece.size > PIECE_SIZE) return false
    total += piece.size
  }
  return total === value.length && total <= 0x1fffffe8
}

// The browser imports pure helpers from this module. Keep zlib host-only.
const makeCompressor = () => promisify(deflateRaw)
let compressor: ReturnType<typeof makeCompressor> | undefined
async function encodePiece(text: string): Promise<string> {
  const raw = Buffer.from(text, 'utf16le')
  const compress = compressor ??= makeCompressor()
  // A long block with little repetition spends most of its time searching
  // for matches. Sample several regions, keeping ordinary prose, whitespace
  // and short edits on the regular deflater. Both paths are raw DEFLATE.
  let strategy = zlib.Z_DEFAULT_STRATEGY
  if (raw.length >= 128 * 1024) {
    const sample = Buffer.allocUnsafe(8192)
    for (let i = 0; i < 4; i++) {
      const start = Math.floor((raw.length - 2048) * i / 6) * 2
      raw.copy(sample, i * 2048, start, start + 2048)
    }
    const trial = await compress(sample, { level: 1 })
    if (trial.length > sample.length * 0.84) strategy = zlib.Z_HUFFMAN_ONLY
  }
  const bytes = await compress(raw, { level: 1, strategy })
  return bytes.toString('base64')
}

// History scans share decoded text only after comparing the actual encoded bytes.
type DecodedPieces = Map<string, { encodedHash: string; text: string }>

// A second chapter may borrow compressed bytes, never another whole
// decoded chapter. Only the segmented writer can populate this bounded map.
type EditorBlocks = Map<string, { stamp: string; checked: number; encoded: string }>

function recentBlock(entries: EditorBlocks | undefined, file: string, stamp: string | undefined) {
  const item = stamp && entries?.get(file)
  if (item && item.stamp === stamp && performance.now() - item.checked < 30000) return item
  return undefined
}

async function pieceCopy(file: string, piece: Piece, cache?: DecodedPieces, encoded?: string): Promise<string | undefined> {
  try {
    const value = encoded ?? await readJson(file)
    if (typeof value !== 'string' || value.length > 4 * PIECE_SIZE) return
    const hit = cache?.get(piece.hash)
    const encodedHash = cache ? hashContent(value) : ''
    if (hit && hit.text.length === piece.size && hit.encodedHash === encodedHash) return hit.text
    const raw = inflateRawSync(Buffer.from(value, 'base64'), { maxOutputLength: piece.size * 2 })
    if (raw.length !== piece.size * 2) return
    const text = raw.toString('utf16le')
    if (pieceHash(text) !== piece.hash) return
    if (cache) {
      if (cache.size >= 64) cache.delete(cache.keys().next().value!)
      cache.set(piece.hash, { encodedHash, text })
    }
    return text
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(isRecord(error) &&
        (error.code === 'Z_DATA_ERROR' || error.code === 'Z_BUF_ERROR' || error.code === 'ERR_BUFFER_TOO_LARGE'))) throw error
  }
  return undefined
}

const openedPieces = new WeakMap<PackedText, EditHead['stamps']>()

async function expandProse(value: unknown, directory: string, cache?: DecodedPieces, capture = false,
  preview?: PagePrefix, editor?: EditorBlocks): Promise<unknown> {
  if (!isRecord(value) || typeof value.content === 'string') return value
  const packed = value.content
  if (!isPacked(packed)) throw damaged()
  const fallback = new Map<string, string>()
  // Only the current editor may reuse an inspection. Read the stamp before
  // verifying bytes. Any later replacement forces revalidation on save.
  const stamps: EditHead['stamps'] | undefined = capture && packed.length <= 8 * 1024 * 1024 &&
    packed.pieces.length <= 128 ? new Map() : undefined
  const parts: string[] = []
  // Limit simultaneous reads even for very large chapters.
  for (let i = 0; i < packed.pieces.length; i += 4) {
    parts.push(...await Promise.all(packed.pieces.slice(i, i + 4).map(async piece => {
      const path = join(directory, 'blocks', piece.hash)
      const checked = performance.now()
      const stamp = stamps && await pieceStamp(path + '.a').catch(() => undefined)
      // Only a live editor may borrow a page writer's checked blocks.
      // Verify every file and the assembled chapter. Recovery never uses it.
      const recent = stamp && preview && checked - preview.checked < 30000 && preview.stamps.get(piece.hash) === stamp
        ? preview.chunks.get(piece.hash) : undefined
      const block = recentBlock(editor, path + '.a', stamp)
      const first = recent ?? await pieceCopy(path + '.a', piece, cache, block?.encoded)
      if (first !== undefined) {
        const verified = recent !== undefined && preview ? preview.checked : block?.checked ?? checked
        if (stamp) stamps?.set(piece.hash, { stamp, checked: verified })
        return first
      }
      const second = await pieceCopy(path + '.b', piece, cache)
      if (second === undefined) throw damaged()
      fallback.set(piece.hash, second)
      return second
    })))
  }
  const content = parts.join('')
  if (content.length !== packed.length || pieceHash(content) !== packed.hash) throw damaged()
  if (typeof value.contentHash === 'string' && hashContent(content) !== value.contentHash) throw damaged()
  if (fallback.size) repairOnSave.set(packed, fallback)
  else if (stamps) openedPieces.set(packed, stamps)
  const result = { ...value, content }
  layouts.set(result, packed)
  return result
}

// One short-lived, private baseline per library. The public Chapter returned
// from a save is mutable and must never become the baseline.
interface EditHead {
  file: string
  revision: number
  packed: PackedText
  text: string
  digest?: string
  stamps: Map<string, { stamp: string; checked: number }>
}

// Only a digest, never another copy of the text. For a newly written block
// the first follow-up save still reads disk, but needn't inflate matching
// bytes. Reads after restart and ordinary reads always decode independently.
const writtenPieces = new WeakMap<Piece, string>()
const pieceCounts = new WeakMap<Piece, number>()
function packedWordCount(text: string, layout: PackedText): number {
  let offset = 0, count = 0
  for (const part of layout.pieces) {
    let words = pieceCounts.get(part)
    if (words === undefined) {
      words = countWords(text.slice(offset, offset + part.size))
      pieceCounts.set(part, words)
    }
    // A pair spanning a boundary counts once, even if either neighbour
    // was retained from a previous revision. Lone halves count separately.
    if (offset && (text.charCodeAt(offset - 1) & 0xfc00) === 0xd800 &&
        (text.charCodeAt(offset) & 0xfc00) === 0xdc00) count--
    count += words
    offset += part.size
  }
  return count
}

async function pieceStamp(file: string): Promise<string | undefined> {
  const meta = await lstat(file, { bigint: true })
  if (!meta.isFile() || meta.nlink !== 1n || !meta.ino || !meta.ctimeNs || !meta.mtimeNs ||
      (meta.mtimeNs % 1000000n === 0n && meta.ctimeNs % 1000000n === 0n)) return
  return [meta.dev, meta.ino, meta.size, meta.birthtimeNs, meta.ctimeNs, meta.mtimeNs].join(':')
}

// Only for a subsequent author save. Cold reads, recovery and export always
// verify materialized bytes. Missing, changed or untrusted copies fall back
// to normal two-copy verification and repair, never a stale successful save.
async function checkedEditHead(raw: unknown, directory: string, head: EditHead): Promise<Chapter | undefined> {
  if (!isRecord(raw) || raw.revision !== head.revision || !isDeepStrictEqual(raw.content, head.packed)) return
  const unique = new Map<string, { piece: Piece; offset: number }>()
  let offset = 0
  for (const piece of head.packed.pieces) {
    if (!unique.has(piece.hash)) unique.set(piece.hash, { piece, offset })
    offset += piece.size
  }
  const verified: EditHead['stamps'] = new Map()
  // Refresh older copies in small groups during continuous writing, so
  // they don't all expire together. Thirty seconds is still a hard limit.
  const now = performance.now()
  const due = [...head.stamps].filter(([hash, item]) => unique.has(hash) && now - item.checked >= 15000)
  due.sort((a, b) => a[1].checked - b[1].checked)
  const refresh = new Set(due.slice(0, Math.ceil(unique.size / 12)).map(([hash]) => hash))
  const entries = [...unique.values()]
  for (let i = 0; i < entries.length; i += 8) {
    const results = await Promise.all(entries.slice(i, i + 8).map(async ({ piece, offset }) => {
      const path = join(directory, 'blocks', piece.hash + '.a')
      const stamp = await pieceStamp(path).catch(() => undefined)
      const known = head.stamps.get(piece.hash)
      if (stamp && known?.stamp === stamp && performance.now() - known.checked < 30000 && !refresh.has(piece.hash)) {
        verified.set(piece.hash, known)
      } else {
        const written = writtenPieces.get(piece)
        if (written) {
          writtenPieces.delete(piece)
          const value = await readJson(path).catch(() => undefined)
          if (typeof value !== 'string' || value.length > 4 * PIECE_SIZE || hashContent(value) !== written) return false
        } else {
          const text = await pieceCopy(path, piece)
          if (text === undefined || !head.text.startsWith(text, offset)) return false
        }
        if (stamp) verified.set(piece.hash, { stamp, checked: now })
      }
      return true
    }))
    if (results.includes(false)) return
  }
  const chapter = { ...raw, content: head.text }
  if (!isChapter(chapter)) return
  head.stamps = verified
  layouts.set(chapter, head.packed)
  return chapter
}

// The durable format still requires both whole-text hashes. Feed them verified
// pieces, keeping a dangling high surrogate for UTF-8 across a physical cut.
class ProseScan {
  private units = createHash('sha256')
  private utf8 = createHash('sha256')
  private carry = ''
  words = 0

  push(text: string): void {
    if (!text.length) return
    this.units.update(text, 'utf16le')
    this.words += countWords(text)
    if (this.carry && (text.charCodeAt(0) & 0xfc00) === 0xdc00) this.words--
    const chunk = this.carry + text
    this.carry = (chunk.charCodeAt(chunk.length - 1) & 0xfc00) === 0xd800 ? chunk.slice(-1) : ''
    this.utf8.update(this.carry ? chunk.slice(0, -1) : chunk, 'utf8')
  }

  fork(): ProseScan {
    const copy = new ProseScan()
    copy.units = this.units.copy()
    copy.utf8 = this.utf8.copy()
    copy.carry = this.carry
    copy.words = this.words
    return copy
  }

  finish() {
    return { hash: this.units.digest('hex'), digest: this.utf8.update(this.carry, 'utf8').digest('hex'), words: this.words }
  }
}

interface PagePrefix {
  file: string
  revision: number
  layout: PackedText
  end: number
  checked: number
  stamps: Map<string, string>
  chunks: Map<string, string>
  scan: ProseScan
  verified: ReturnType<ProseScan['finish']>
}

// Newly converted pages reuse only primary files published by this writer.
// Copy each slice so replacing a block cannot retain its whole former chapter.
const publishedBlocks = new WeakMap<Piece, { stamp: string; checked: number }>()

function conversionView(file: string, chapter: Chapter, layout: PackedText, digest: string): PagePrefix | undefined {
  if (layout.length > 5 * 1024 * 1024 || layout.pieces.length > 64) return
  const stamps = new Map<string, string>()
  const chunks = new Map<string, string>()
  let checked = performance.now(), start = 0
  for (const piece of layout.pieces) {
    const identity = publishedBlocks.get(piece)
    if (identity) {
      const text = chapter.content.slice(start, start + piece.size)
      chunks.set(piece.hash, Buffer.from(text, 'utf16le').toString('utf16le'))
      stamps.set(piece.hash, identity.stamp)
      checked = Math.min(checked, identity.checked)
    }
    start += piece.size
  }
  if (!chunks.size) return
  return { file, revision: chapter.revision, layout, end: 0, checked, stamps, chunks, scan: new ProseScan(),
    verified: { hash: layout.hash, digest, words: chapter.wordCount } }
}

async function prefixIntact(directory: string, prefix: PagePrefix): Promise<boolean> {
  if (performance.now() - prefix.checked >= 30000) return false
  const entries = [...prefix.stamps]
  for (let i = 0; i < entries.length; i += 8) {
    const checks = await Promise.all(entries.slice(i, i + 8).map(async ([hash, expected]) =>
      await pieceStamp(join(directory, 'blocks', hash + '.a')).catch(() => undefined) === expected))
    if (checks.includes(false)) return false
  }
  return true
}

// A packed edit never installs a partial Chapter or expands the entire text.
// Reuse a matching hash prefix and at most 5 Mi UTF-16 units of individually
// verified blocks. Never join the cache into a chapter or use it on recovery.
async function rewriteSection(directory: string, file: string, layout: PackedText, page: PageEdit, editor: EditorBlocks, previous?: PagePrefix) {
  const { index, start, end, text } = page
  const total = layout.length
  if (layout.hash !== page.tag || !Number.isSafeInteger(index) || index < 0 || index * pageWidth >= total ||
      typeof text !== 'string' || text.length > 65536) throw damaged()
  const from = Math.max(0, index * pageWidth - pageEdge)
  const until = Math.min(total, (index + 1) * pageWidth + pageEdge)
  const pieces = layout.pieces
  let left = 0, offset = 0
  while (left < pieces.length && offset + pieces[left]!.size <= from) offset += pieces[left++]!.size
  let right = left, limit = offset
  while (limit < until) limit += pieces[right++]!.size
  const warm = previous && previous.file === file && previous.revision === page.baseRevision &&
    isDeepStrictEqual(previous.layout, layout) && await prefixIntact(directory, previous) ? previous : undefined
  const reusable = warm && warm.end === left ? warm : undefined
  let checked = warm?.checked ?? performance.now()
  const small = total <= 5 * 1024 * 1024 && pieces.length <= 64
  const stamps = new Map<string, string>()
  const chunks = new Map<string, string>()
  // Only retain entries still named by the current layout. The age is never
  // extended across saves. A changed stamp discards the entire previous view.
  if (warm) {
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]!
      const stamp = warm.stamps.get(piece.hash)
      if (!stamp) continue
      if (small || i < left) stamps.set(piece.hash, stamp)
      const prior = small && warm.chunks.get(piece.hash)
      if (prior && prior.length === piece.size) chunks.set(piece.hash, prior)
    }
  }
  const read = async (piece: Piece, remember: boolean) => {
    const path = join(directory, 'blocks', piece.hash)
    const hit = chunks.get(piece.hash)
    if (hit !== undefined && hit.length === piece.size) return hit
    const stamp = (remember || small) && await pieceStamp(path + '.a').catch(() => undefined)
    const block = recentBlock(editor, path + '.a', stamp || undefined)
    if (block) checked = Math.min(checked, block.checked)
    const value = await pieceCopy(path + '.a', piece, undefined, block?.encoded)
    if (value !== undefined) {
      if (stamp) {
        stamps.set(piece.hash, stamp)
        if (small) chunks.set(piece.hash, value)
      }
      return value
    }
    const other = await pieceCopy(path + '.b', piece)
    if (other === undefined) throw damaged()
    await writeJson(path + '.a', await encodePiece(other), true)
    return other
  }
  const scan = async (begin: number, finish: number, old: ProseScan, next?: ProseScan, remember = false) => {
    for (let i = begin; i < finish; i += 4) {
      const group = pieces.slice(i, Math.min(finish, i + 4))
      for (const value of await Promise.all(group.map(piece => read(piece, remember && left <= 128)))) {
        old.push(value)
        next?.push(value)
      }
    }
  }
  let middle = ''
  for (const piece of pieces.slice(left, right)) middle += await read(piece, false)
  if (start !== pageCut(middle, offset, total, index * pageWidth) ||
      end !== pageCut(middle, offset, total, (index + 1) * pageWidth)) throw damaged()
  const replacement = middle.slice(0, start - offset) + text + middle.slice(end - offset)
  const prefix = reusable?.scan ?? new ProseScan()
  if (!reusable) await scan(0, left, prefix, undefined, true)
  // The last successful publish already calculated both old hashes. Skip the
  // duplicate pass only on the identical verified layout. Every suffix block
  // still has its stamp or contents verified while computing the new hashes.
  const old = warm ? undefined : prefix.fork()
  const next = prefix.fork()
  old?.push(middle)
  next.push(replacement)
  if (old) await scan(right, pieces.length, old, next)
  else await scan(right, pieces.length, next)
  const before = warm?.verified ?? old!.finish(), after = next.finish()
  if (before.hash !== layout.hash) throw damaged()
  const local = { ...layout, hash: pieceHash(middle), length: middle.length, pieces: pieces.slice(left, right) }
  const written = await persistProse(directory, replacement, local, middle, undefined, editor)
  const packed = { ...layout, hash: after.hash, length: total + replacement.length - middle.length,
    pieces: [...pieces.slice(0, left), ...written.pieces, ...pieces.slice(right)] }
  if (!isPacked(packed)) throw damaged()
  const cache = (left > 0 || small) && left <= 128 && pieces.slice(0, left).every(piece => stamps.has(piece.hash))
    ? { file, revision: page.baseRevision, layout, end: left, checked, stamps, chunks, scan: prefix, verified: after } : undefined
  return { packed, before, after, cache, echo: replacement.slice(start - offset, start - offset + text.length) }
}

interface ConversionPreparation {
  start?: () => void
  file: string
  revision: number
  encoded: Map<string, string>
}

const balancedSize = (remaining: number) => Math.ceil(remaining / Math.ceil(remaining / PIECE_SIZE))

// Speculative CPU work only. No I/O, no waiting for it at save time. Yield
// after one piece so switching chapters can cancel the remainder.
async function prepareConversion(text: string, encoded: Map<string, string>, active: () => boolean) {
  let size = 0
  for (let at = 0; at < text.length && active();) {
    const next = at + balancedSize(text.length - at)
    const part = text.slice(at, next)
    const key = pieceHash(part)
    if (!encoded.has(key)) {
      const value = await encodePiece(part)
      if (!active() || (size += value.length) > 12 * 1024 * 1024) return
      encoded.set(key, value)
    }
    at = next
  }
}

// Keep both ends anchored. Inserting one character near the start must not
// shift every following block. Rebalance only the middle, including tiny edges.
async function persistProse(
  directory: string,
  content: string,
  previous?: PackedText,
  prior?: string,
  prepared?: ReadonlyMap<string, string>,
  editor?: EditorBlocks,
): Promise<PackedText> {
  const root = join(directory, 'blocks')
  const fresh = await mkdir(root, { recursive: true }) !== undefined
  if (previous) {
    const fallback = repairOnSave.get(previous)
    if (fallback) {
      for (const [hash, text] of fallback) {
        await writeJson(join(root, hash + '.a'), await encodePiece(text), true)
      }
      repairOnSave.delete(previous)
    }
  }
  const source = previous?.pieces ?? []
  let start = 0, end = content.length
  let left = 0, right = source.length
  const min = 8192
  // prior is the immutable, fully checked previous chapter, not a UI hint.
  const shift = content.length - (prior?.length ?? 0)
  const same = (piece: Piece, at: number, offset: number) => prior !== undefined
    ? content.startsWith(prior.slice(offset, offset + piece.size), at)
    : pieceHash(content.slice(at, at + piece.size)) === piece.hash
  while (left < right) {
    const part = source[left]!
    if (part.size < min || start + part.size > end || !same(part, start, start)) break
    start += part.size
    left++
  }
  while (left < right) {
    const part = source[right - 1]!
    if (part.size < min || end - part.size < start || !same(part, end - part.size, end - part.size - shift)) break
    end -= part.size
    right--
  }
  if (end > start && end - start < min) {
    if (left) start -= source[--left]!.size
    else if (right < source.length) end += source[right++]!.size
  }
  const pieces = source.slice(0, left)
  const pending = new Map<string, { at: number; piece: Piece }>()
  const ready = new Set(source.map(piece => piece.hash))
  const span = (limit: number) => {
    while (start < limit) {
      const remaining = limit - start
      const size = balancedSize(remaining)
      const hash = pieceHash(content.slice(start, start + size))
      const piece = { size, hash }
      if (!ready.has(hash)) {
        pending.set(hash, { at: start, piece })
        ready.add(hash)
      }
      pieces.push(piece)
      start += size
    }
  }
  // Two or more edits can leave most of the middle intact, but shifted.
  // Search only a small window at each old offset, never the remaining
  // chapter. Reuse requires an exact match against the verified prior text.
  // Larger shifts and very fragmented layouts take the normal span path.
  if (prior !== undefined && right - left >= 3 && source.length <= 128 &&
      content.length <= 8 * 1024 * 1024 && Math.abs(shift) <= min) {
    let offset = start + source[left]!.size
    for (let i = left + 1; i < right - 1; i++) {
      const piece = source[i]!
      const from = Math.max(start, offset - min)
      const to = Math.min(end, offset + piece.size + min)
      const old = prior.slice(offset, offset + piece.size)
      offset += piece.size
      if (piece.size < min || to - from < piece.size) continue
      const index = content.slice(from, to).indexOf(old)
      if (index < 0) continue
      const at = from + index
      if ((at !== start && at - start < min) || end - at - piece.size < min) continue
      span(at)
      pieces.push(piece)
      start += piece.size
    }
  }
  // Keep a small working span around a localized change. Edits in the
  // same paragraph then retain both cold sides. Never split tiny pieces
  // indefinitely or exceed the old reader's directory limit.
  if (prior !== undefined && end - start >= 4 * min && end - start <= PIECE_SIZE + min &&
      source.length < MAX_PIECES - 3 && Math.abs(shift) <= min) {
    let at = start
    const boundary = Math.min(end, end - shift)
    while (at + min <= boundary && content.startsWith(prior.slice(at, at + min), at)) at += min
    while (at < boundary && content.charCodeAt(at) === prior.charCodeAt(at)) at++
    const begin = Math.max(start, Math.min(end - 2 * min, at - min))
    const finish = Math.min(end, begin + 2 * min)
    if (begin - start >= min) span(begin)
    if (end - finish >= min) span(finish)
  }
  span(end)
  pieces.push(...source.slice(right))
  const packed: PackedText = { format: 'magua-pieces-1', length: content.length, hash: pieceHash(content), pieces }
  if (!isPacked(packed)) throw damaged()
  const jobs = [...pending.values()]
  const persist = async ({ at, piece }: { at: number; piece: Piece }) => {
    const text = content.slice(at, at + piece.size)
    const path = join(root, piece.hash)
    // Only an exclusively created directory can have no older copies.
    // A retry after a short write must check both existing copies.
    const files = [path + '.a', path + '.b']
    const copiesOnDisk = fresh ? [] : await Promise.all(files.map(file => pieceCopy(file, piece)))
    const targets = files.filter((_, i) => copiesOnDisk[i] !== text)
    if (!targets.length) return
    // The key was recomputed from the current on-disk base. Never use
    // offsets or revision alone to select speculative compressed bytes.
    const encoded = prepared?.get(piece.hash) ?? await encodePiece(text)
    const copies = await Promise.allSettled(targets.map(file =>
      writeJson(file, encoded, true, editor && file === files[0] ? piece : undefined)))
    for (const result of copies) if (result.status === 'rejected') throw result.reason
    if (targets.includes(files[0]!)) writtenPieces.set(piece, hashContent(encoded))
    const identity = publishedBlocks.get(piece)
    if (editor && identity && encoded.length <= 8192) {
      if (editor.size >= 128) editor.delete(editor.keys().next().value!)
      editor.set(files[0]!, { ...identity, encoded })
    }
  }
  // Three workers, at most six durable writes. Drain every in-flight
  // operation before releasing the lock, even on a partial ENOSPC.
  let cursor = 0, stopped = false
  const worker = async () => {
    while (!stopped && cursor < jobs.length) {
      try {
        await persist(jobs[cursor++]!)
      } catch (error) {
        stopped = true
        throw error
      }
    }
  }
  const results = await Promise.allSettled(Array.from({ length: Math.min(3, jobs.length) }, worker))
  for (const result of results) if (result.status === 'rejected') throw result.reason
  return packed
}

function storedSnapshot(record: RevisionSnapshot) {
  const content = layouts.get(record)
  return content ? { ...record, content } : record
}

function preserveLayout(record: Chapter, original: Chapter) {
  const content = layouts.get(original)
  return content ? { ...record, content } : record
}

// For inline chapters only the transient journal changes. The author snapshot and the
// final chapter remain readable by older versions. An old reader refuses
// a pending v2 journal, so it cannot publish a partial edit as full prose.
function authorJournal(journal: CommitJournal, previous: string) {
  const { chapter, revision } = journal
  const next = chapter.content
  if (revision.source !== 'author' || journal.snapshot || journal.draft ||
      previous.length < 262144 || next.length < 262144 || previous === next) return journal
  const limit = Math.min(previous.length, next.length)
  let start = 0
  let tail = 0
  while (start + 8192 <= limit && next.startsWith(previous.slice(start, start + 8192), start)) start += 8192
  while (start < limit && previous.charCodeAt(start) === next.charCodeAt(start)) start++
  while (tail + 8192 <= limit - start &&
      next.endsWith(previous.slice(previous.length - tail - 8192, previous.length - tail), next.length - tail)) tail += 8192
  while (tail < limit - start && previous.charCodeAt(previous.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)) tail++
  if (next.length - start - tail > 65536) return journal
  return {
    version: 2, book: journal.book, revision, chapter: { ...chapter, content: undefined },
    edit: { start, tail, inserted: next.slice(start, next.length - tail) },
  }
}

/** Reject ids that could escape the book directory before any path is joined. */
function assertSafeId(value: string, field: string): string {
  if (!SAFE_ID.test(value)) throw new NovelError('INVALID_INPUT', `${field} is not a valid identifier`)
  return value
}

async function readJson(path: string, missing: unknown = null): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return missing
    throw error
  }
}

async function writeJson(path: string, value: unknown, durable = false, block?: Piece): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  const file = await openFile(temporary, 'wx')
  try {
    try {
      await file.writeFile(`${JSON.stringify(value, null, 2)}\n`, 'utf8')
      if (durable) await file.sync()
    } finally {
      await file.close()
    }
  } catch (error) {
    // Reclaim only this incomplete write. The destination and its journal survive.
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
  // Bind the primary to the fsynced temporary file. A rename can change
  // ctime, but must not change device, inode, size, birth time or mtime.
  const before = block && await pieceStamp(temporary).catch(() => undefined)
  // Windows readers that omit FILE_SHARE_DELETE can briefly block replacement.
  // Keep the same temporary file, journal, and writer lock throughout. Never
  // remove the destination, replay the edit, or report success before rename.
  const backoff = [15, 35, 70, 140, 220, 350]
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temporary, path)
      if (block && before) {
        const stamp = await pieceStamp(path).catch(() => undefined)
        const stable = (key: string) => {
          const [device, inode, size, birth, , modified] = key.split(':')
          return [device, inode, size, birth, modified].join(':')
        }
        if (stamp && stable(before) === stable(stamp)) publishedBlocks.set(block, { stamp, checked: performance.now() })
      }
      return
    } catch (error) {
      // A failed directory update can run out of metadata space even
      // after fsync. The destination and the recovery journal must survive.
      if (isRecord(error) && (error.code === 'ENOSPC' || error.code === 'EDQUOT')) {
        await rm(temporary, { force: true }).catch(() => undefined)
        throw error
      }
      const delay = backoff[attempt]
      if (process.platform !== 'win32' || delay === undefined || !isRecord(error) ||
          (error.code !== 'EPERM' && error.code !== 'EBUSY' && error.code !== 'EACCES')) throw error
      await new Promise<void>(resolve => setTimeout(resolve, delay))
    }
  }
}

// JSON remains the only authoritative draft for old clients, backup and adoption.
// These byte ranges address the escaped text *in that file*, never a second copy.
// A missing range table or an unreliable file identity costs a cold read only.
type ProposalRange = { start: number; end: number; offset: number; bytes: number; hash: string }
interface ProposalMap {
  version: 1
  stamp: string
  bookId: string
  chapterId: string
  id: string
  baseRevision: number
  createdAt: string
  status: string
  size: number
  tag: string
  ranges: ProposalRange[]
}

function describeProposal(item: DraftFile) {
  return { bookId: item.bookId, chapterId: item.chapterId, id: item.id,
    baseRevision: item.baseRevision, status: item.status, createdAt: item.createdAt,
    size: item.content.length, tag: pieceHash(item.content) }
}

async function indexProposal(file: string, item: DraftFile, stamp: string, source?: string) {
  const total = item.content.length
  if (total < pageWidth || total > pageWidth * 8192) return
  // Nested evidence is indented more deeply. Match only the top-level JSON property.
  const marker = '\n  "content": "'
  const encoded = source ?? JSON.stringify({ ...item, content: '' }, null, 2)
  const at = encoded.indexOf(marker)
  if (at < 0) return
  let cursor = at + marker.length
  let offset = Buffer.byteLength(encoded.slice(0, cursor))
  const ranges: ProposalRange[] = []
  for (let start = 0, index = 1; start < total; index++) {
    const end = pageCut(item.content, 0, total, index * pageWidth)
    if (end <= start || end - start > pageWidth + pageEdge) return
    const text = item.content.slice(start, end)
    const part = JSON.stringify(text).slice(1, -1)
    if (source && !source.startsWith(part, cursor)) return
    const bytes = Buffer.byteLength(part)
    ranges.push({ start, end, offset, bytes, hash: pieceHash(text) })
    start = end
    cursor += part.length
    offset += bytes
  }
  if (source && source[cursor] !== '"') return
  if (stamp !== await pieceStamp(file)) return
  const data: ProposalMap = { version: 1, stamp, ...describeProposal(item), ranges }
  await writeJson(file + '.ranges', { data, check: hashContent(JSON.stringify(data)) })
}

async function saveProposal(file: string, draft: DraftFile, durable = false) {
  await writeJson(file, draft, durable)
  if (draft.content.length < pageWidth) return
  // A failed optional index cannot turn an already committed proposal into a failed save.
  try {
    const stamp = await pieceStamp(file)
    if (stamp) await indexProposal(file, draft, stamp)
  } catch { /* low space or unsupported volume: authoritative JSON is still complete */ }
}

async function cachedProposal(file: string, bookId: string, id: string): Promise<ProposalMap | undefined> {
  try {
    const meta = await lstat(file + '.ranges')
    if (!meta.isFile() || meta.size > 3 * 1024 * 1024 || meta.nlink !== 1) return
    const value = await readJson(file + '.ranges')
    if (!isRecord(value) || !isRecord(value.data)) return
    const data = value.data
    if (data.version !== 1 || data.bookId !== bookId || data.id !== id ||
        typeof data.stamp !== 'string' || !Array.isArray(data.ranges) ||
        typeof data.size !== 'number' || !Number.isSafeInteger(data.size) || data.size < pageWidth ||
        data.ranges.length !== Math.ceil(data.size / pageWidth) || typeof data.tag !== 'string' ||
        !isDraft({ ...data, content: '' }) || value.check !== hashContent(JSON.stringify(data)) ||
        data.stamp !== await pieceStamp(file)) return
    return data as unknown as ProposalMap
  } catch { return }
}

async function readProposalRange(file: string, info: ProposalMap, index: number) {
  const range = info.ranges[index]
  if (!range) throw damaged()
  const { start, end, offset, bytes, hash } = range
  if (![start, end, offset, bytes].every(Number.isSafeInteger) || offset < 0 || bytes <= 0 ||
      bytes > 6 * (pageWidth + pageEdge) || start < 0 || end <= start || end > info.size ||
      end - start > pageWidth + pageEdge || Math.abs(start - index * pageWidth) > pageEdge) throw damaged()
  const fileHandle = await openFile(file, 'r')
  try {
    const raw = Buffer.allocUnsafe(bytes)
    for (let n = 0; n < bytes;) {
      const chunk = await fileHandle.read(raw, n, bytes - n, offset + n)
      if (!chunk.bytesRead) throw damaged()
      n += chunk.bytesRead
    }
    const text: unknown = JSON.parse('"' + raw.toString('utf8') + '"')
    if (typeof text !== 'string' || text.length !== end - start || pieceHash(text) !== hash ||
        info.stamp !== await pieceStamp(file)) throw damaged()
    return { start, end, text }
  } finally { await fileHandle.close() }
}

/** Compact local timestamp for a backup file name. */
function backupTimestamp(at: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
}

/** Return a backup name that does not collide with an existing file. */
async function uniqueBackupName(directory: string, at: Date): Promise<string> {
  const base = `backup-${backupTimestamp(at)}`
  for (let index = 1; ; index += 1) {
    const name = index === 1 ? `${base}.json` : `${base}-${index}.json`
    try {
      await access(join(directory, name))
    } catch (_missing) {
      return name
    }
  }
}

/**
 * Verify against the source chapter before mapping ids. Revision numbers, dates and
 * the destination's prose cannot identify the chapter that supplied a legacy proposal.
 */
function proposalBaseHash(
  draft: BackupDraft,
  origin: 'file' | 'backup',
  chapterId: string | undefined,
  head: number | undefined,
  headHash: string,
  revisions: ReadonlyMap<number, BackupRevision>,
): string | undefined {
  const base = draft.baseRevision
  if (draft.revisionScope === 'source' || !chapterId || head === undefined || base > head) return undefined
  const record = revisions.get(base)
  const nextHash = revisions.get(base + 1)?.previousContentHash
  const hash = base === head ? headHash : record?.contentHash ?? nextHash
  if (!hash || (nextHash && nextHash !== hash)) return undefined
  if (draft.baseContentHash !== undefined && draft.baseContentHash !== hash) return undefined
  if (draft.baseChapterId !== undefined) {
    return draft.baseChapterId === chapterId ? draft.baseContentHash : undefined
  }

  // Old exports could infer a hash from an unrelated copy. An unbound file
  // may have lost its restore marker. Never let its hash override a conflicting
  // current-text citation. Verified remaps above keep their original citations.
  if (draft.revisionScope !== undefined) return undefined
  const citations = draft.evidence?.citations.filter(citation => citation.section === 'current') ?? []
  const ref = citations[0]
  if (citations.length > 1 || (ref && (ref.sourceKind !== 'current' || ref.sourceId !== chapterId
    || (ref.chapterId !== undefined && ref.chapterId !== chapterId)
    || (ref.revision !== undefined && ref.revision !== base)))) return undefined
  if (origin === 'file' && draft.baseContentHash !== undefined) return draft.baseContentHash

  // Older generated proposals may independently identify the original revision.
  // A focus excerpt, a different chapter, or a revision without a record cannot do so.
  if (!record || record.contentHash !== hash || !(Date.parse(draft.createdAt) >= Date.parse(record.at))) return undefined
  return ref?.revision === base ? record.contentHash : undefined
}

function isBackupDraft(value: unknown): value is BackupDraft {
  return isRecord(value)
    && (value.sourceId === undefined || typeof value.sourceId === 'string')
    && typeof value.content === 'string'
    && typeof value.baseRevision === 'number'
    && Number.isInteger(value.baseRevision) && value.baseRevision >= 1
    && (value.baseChapterId === undefined || typeof value.baseChapterId === 'string')
    && (value.baseContentHash === undefined || typeof value.baseContentHash === 'string')
    && (value.status === 'proposed' || value.status === 'applied' || value.status === 'discarded')
    && typeof value.createdAt === 'string'
    && isRevisionScope(value.revisionScope)
    && (value.appliedRevision === undefined
      || (typeof value.appliedRevision === 'number' && Number.isInteger(value.appliedRevision)))
    && (value.evidence === undefined || isDraftEvidence(value.evidence))
}

function isBackupSnapshot(value: unknown): value is BackupSnapshot {
  return isRecord(value)
    && typeof value.revision === 'number' && Number.isInteger(value.revision) && value.revision >= 1
    && typeof value.content === 'string'
    && typeof value.contentHash === 'string'
}

/**
 * Strict version 1 origin snapshot validation. Rejects unknown keys, non-canonical hashes or
 * timestamps, a `chars` count that disagrees with `text`, and a `textHash` that does not match `text`.
 */
function isOriginSnapshot(value: unknown): value is OriginSnapshot {
  if (!isRecord(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== ORIGIN_SNAPSHOT_KEYS.size || keys.some(key => !ORIGIN_SNAPSHOT_KEYS.has(key))) return false
  if (value.version !== 1) return false
  if (typeof value.sourceName !== 'string' || value.sourceName.trim() === '') return false
  if (typeof value.sourceHash !== 'string' || !SHA256_HEX.test(value.sourceHash)) return false
  if (typeof value.capturedAt !== 'string') return false
  const captured = Date.parse(value.capturedAt)
  if (Number.isNaN(captured) || new Date(captured).toISOString() !== value.capturedAt) return false
  if (typeof value.text !== 'string' || value.text.length === 0 || value.text.length > MAX_ORIGIN_TEXT_BYTES) return false
  if (typeof value.chars !== 'number' || !Number.isInteger(value.chars) || value.chars !== countWords(value.text)) return false
  if (typeof value.textHash !== 'string' || value.textHash !== hashContent(value.text)) return false
  return true
}

function isBackupRevision(value: unknown): value is BackupRevision {
  return isRecord(value)
    && typeof value.revision === 'number' && Number.isInteger(value.revision) && value.revision >= 1
    && typeof value.contentHash === 'string'
    && (value.previousContentHash === null || typeof value.previousContentHash === 'string')
    && typeof value.at === 'string'
    && (value.source === 'author' || value.source === 'agent' || value.source === 'import'
      || value.source === 'undo' || value.source === 'redo')
    && (value.draftId === undefined || typeof value.draftId === 'string')
    && (value.undoneRevision === undefined
      || (typeof value.undoneRevision === 'number' && Number.isInteger(value.undoneRevision)))
    && (value.restoredRevision === undefined
      || (typeof value.restoredRevision === 'number' && Number.isInteger(value.restoredRevision)))
    && (value.redoRevisions === undefined
      || (Array.isArray(value.redoRevisions) && value.redoRevisions.every(item => typeof item === 'number')))
    && (value.undoneDraftId === undefined || typeof value.undoneDraftId === 'string')
    && (value.undoneCount === undefined
      || (typeof value.undoneCount === 'number' && Number.isInteger(value.undoneCount)))
    && (value.undoneDraftIds === undefined
      || (Array.isArray(value.undoneDraftIds) && value.undoneDraftIds.every(item => typeof item === 'string')))
    && (value.snapshot === undefined || isBackupSnapshot(value.snapshot))
}

function isBackupChapter(value: unknown): value is BackupChapter {
  return isRecord(value)
    && (value.sourceId === undefined || (typeof value.sourceId === 'string' && value.sourceId.trim() !== ''))
    && (value.sourceRevision === undefined
      || (typeof value.sourceRevision === 'number' && Number.isInteger(value.sourceRevision) && value.sourceRevision >= 1))
    && typeof value.title === 'string'
    && typeof value.content === 'string'
    && (value.contextOverrides === undefined || isContextOverrides(value.contextOverrides))
    && (value.drafts === undefined || (Array.isArray(value.drafts) && value.drafts.every(isBackupDraft)))
    && (value.revisions === undefined || (Array.isArray(value.revisions) && value.revisions.every(isBackupRevision)))
    && (value.authorSnapshots === undefined
      || (Array.isArray(value.authorSnapshots) && value.authorSnapshots.every(isBackupSnapshot)))
}

function isBackupCanonEntry(value: unknown): value is BackupCanonEntry {
  return isRecord(value)
    && typeof value.sourceId === 'string'
    && (value.kind === 'entity' || value.kind === 'fact' || value.kind === 'timeline')
    && typeof value.name === 'string'
    && typeof value.detail === 'string'
    && (value.aliases === undefined
      || (Array.isArray(value.aliases) && value.aliases.every(alias => typeof alias === 'string')))
    && (value.constraints === undefined || typeof value.constraints === 'string')
}

function isBackupBook(value: unknown): value is BackupBook {
  return isRecord(value)
    && typeof value.title === 'string'
    && typeof value.author === 'string'
    && typeof value.description === 'string'
    && (value.status === 'writing' || value.status === 'paused' || value.status === 'completed')
    && Array.isArray(value.chapters)
    && value.chapters.every(isBackupChapter)
    && (value.canon === undefined || (Array.isArray(value.canon) && value.canon.every(isBackupCanonEntry)))
    && (value.canonExceptions === undefined
      || (Array.isArray(value.canonExceptions) && value.canonExceptions.every(isCanonException)))
    && (value.originSnapshot === undefined || isOriginSnapshot(value.originSnapshot))
    && (value.branches === undefined
      || (Array.isArray(value.branches) && value.branches.every(isFanficBranchFile)))
}

function isBackupMaterial(value: unknown): value is BackupMaterial {
  return isRecord(value)
    && (value.sourceId === undefined || typeof value.sourceId === 'string')
    && typeof value.title === 'string'
    && typeof value.body === 'string'
    && (value.kind === 'note' || value.kind === 'voice' || value.kind === 'memory' || value.kind === 'canon')
    && (value.bookTitle === null || typeof value.bookTitle === 'string')
    && (value.pinned === undefined || typeof value.pinned === 'boolean')
    && (value.archived === undefined || typeof value.archived === 'boolean')
}

function isLibraryBackup(value: unknown): value is LibraryBackup {
  return isRecord(value)
    && (value.schemaVersion === 1 || value.schemaVersion === 2)
    && typeof value.createdAt === 'string'
    && Array.isArray(value.books)
    && value.books.every(isBackupBook)
    && Array.isArray(value.materials)
    && value.materials.every(isBackupMaterial)
}

async function readLibraryBackup(backupRoot: string, name: string): Promise<LibraryBackup> {
  if (!BACKUP_FILE.test(name)) throw new NovelError('INVALID_INPUT', `Invalid backup name: ${name}`)
  let raw: string
  try {
    raw = await readFile(join(backupRoot, name), 'utf8')
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') throw new NovelError('INVALID_INPUT', `备份不存在：${name}`)
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (_notJson) {
    throw new NovelError('INVALID_INPUT', '备份文件不是有效的 JSON')
  }
  if (!isLibraryBackup(parsed)) throw new NovelError('INVALID_INPUT', '备份文件格式或版本不受支持')
  return parsed
}

function requireTitle(value: string, field: string): string {
  const trimmed = value.trim()
  if (trimmed.length === 0) throw new NovelError('INVALID_INPUT', `${field} must not be empty`)
  return trimmed
}

function uniqueContextIds(ids: readonly string[]): string[] {
  return [...new Set(ids.map(id => id.trim()).filter(id => SAFE_ID.test(id)))].slice(0, 200)
}

/** File-backed novel library rooted at one author-selected directory. */
export class NovelLibrary {
  private constructor(
    readonly root: string,
    readonly backupRoot: string,
    private readonly onReviewChange?: (bookId: string, chapterId?: string) => void,
  ) {}

  /** A reader failure cannot change the outcome of a durable manuscript operation. */
  private reviewsChanged(bookId: string, chapterId?: string): void {
    try {
      this.onReviewChange?.(bookId, chapterId)
    } catch (failure) {
      console.warn('magua: draft review notification failed', failure)
    }
  }

  /** Persistent corpus reused across searches; `book.updatedAt` and file stats invalidate entries. */
  private readonly searchCorpusCache = new Map<string, {
    readonly signature: string
    readonly entries: ReadonlyMap<string, SearchCorpusEntry>
  }>

  private readonly indexLoads = new Map<string, { signature: string; pending: Promise<ChapterMeta[]> }>()

  /** Chapter metadata reused across listings; `book.updatedAt` and file stats invalidate entries. */
  private readonly chapterIndexCache = new Map<string, {
    readonly signature: string
    readonly metas: readonly ChapterMeta[]
  }>()

  /**
   * Open (and create when absent) a novel library.
   * @param root - author-selected directory.
   * @param options - backup directory and optional observer of published manuscript changes.
   * @returns the opened library.
   */
  static async open(root: string, options: {
    backupRoot?: string
    onReviewChange?: (bookId: string, chapterId?: string) => void
  } = {}): Promise<NovelLibrary> {
    const resolved = resolve(root)
    const library = new NovelLibrary(
      resolved, resolve(options.backupRoot ?? join(resolved, BACKUP_DIRECTORY)), options.onReviewChange,
    )
    await mkdir(join(library.root, 'books'), { recursive: true })
    await rm(join(library.root, '.imports'), { recursive: true, force: true })
    const entries = await readdir(join(library.root, 'books'), { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory() && SAFE_ID.test(entry.name)) await library.recover(entry.name)
    }
    return library
  }

  private bookDir(bookId: string): string {
    return join(this.root, 'books', assertSafeId(bookId, 'bookId'))
  }

  private chapterFile(bookId: string, chapterId: string): string {
    return join(this.bookDir(bookId), 'chapters', `${assertSafeId(chapterId, 'chapterId')}.json`)
  }

  private searchCorpusFile(bookId: string): string {
    return join(this.bookDir(bookId), '.search-corpus.json')
  }

  private chapterIndexFile(bookId: string): string {
    return join(this.bookDir(bookId), '.chapters-index.json')
  }

  private draftFile(bookId: string, draftId: string): string {
    return join(this.bookDir(bookId), 'drafts', `${assertSafeId(draftId, 'draftId')}.json`)
  }

  private revisionFile(bookId: string, chapterId: string): string {
    return join(this.bookDir(bookId), 'revisions', `${assertSafeId(chapterId, 'chapterId')}.jsonl`)
  }

  private decisionsFile(bookId: string): string {
    return join(this.bookDir(bookId), 'decisions.json')
  }

  private reviewsFile(bookId: string): string {
    return join(this.bookDir(bookId), 'reviews.json')
  }

  private commentsFile(bookId: string): string {
    return join(this.bookDir(bookId), 'comments.json')
  }

  private contextOverridesFile(bookId: string): string {
    return join(this.bookDir(bookId), 'context-overrides.json')
  }

  private snapshotsDir(bookId: string, chapterId: string): string {
    return join(this.bookDir(bookId), 'snapshots', assertSafeId(chapterId, 'chapterId'))
  }

  private trashDir(bookId: string, chapterId: string): string {
    return join(this.bookDir(bookId), '.trash', assertSafeId(chapterId, 'chapterId'))
  }

  /** Whether a path exists; a missing path is expected, any other failure is not. */
  private async exists(path: string): Promise<boolean> {
    return access(path).then(() => true, () => false)
  }

  private personaFile(bookId: string): string {
    return join(this.bookDir(bookId), 'persona.json')
  }

  private canonFile(bookId: string): string {
    return join(this.bookDir(bookId), 'canon.json')
  }

  private canonExceptionsFile(bookId: string): string {
    return join(this.bookDir(bookId), 'canon-exceptions.json')
  }

  private originSnapshotFile(bookId: string): string {
    return join(this.bookDir(bookId), ORIGIN_SNAPSHOT_FILE)
  }

  private fanficBranchesDir(bookId: string): string {
    return join(this.bookDir(bookId), 'branches')
  }

  private fanficBranchFile(bookId: string, branchId: string): string {
    return join(this.fanficBranchesDir(bookId), `${assertSafeId(branchId, 'branchId')}.json`)
  }

  private journalFile(bookId: string): string {
    return join(this.bookDir(bookId), '.commit.json')
  }

  private snapshotFile(bookId: string, chapterId: string, revision: number): string {
    return join(this.bookDir(bookId), 'snapshots', assertSafeId(chapterId, 'chapterId'), `${String(revision)}.json`)
  }

  private authorSnapshotFile(bookId: string, chapterId: string, revision: number): string {
    return join(this.bookDir(bookId), 'snapshots', assertSafeId(chapterId, 'chapterId'), `author-${String(revision)}.json`)
  }

  private async requireBook(bookId: string): Promise<BookFile> {
    const value = await readJson(join(this.bookDir(bookId), 'book.json'))
    if (value === null || !isBook(value) || value.id !== bookId) {
      throw new NovelNotFoundError('BOOK_NOT_FOUND', `Book ${bookId} does not exist`)
    }
    return value
  }

  // One short-lived, read-only inspection per library. Writers, recovery and
  // settled reads still open the file under their own lock. Never retain failure.
  private inspection: undefined | {
    file: string
    stamp: string
    result: Promise<Chapter>
    history: boolean
    timer?: ReturnType<typeof setTimeout>
  }

  private async inspectChapter(bookId: string, chapterId: string, history = false): Promise<Chapter> {
    const book = await this.requireBook(bookId)
    const file = this.chapterFile(bookId, chapterId)
    const preview = history ? undefined : this.pagePrefix
    const fresh = () => this.readBookChapter(book, chapterId, undefined, !history, undefined, preview,
      history ? undefined : this.editorBlocks)
    if (!book.chapterIds.includes(chapterId)) return fresh()
    const stamp = async () => {
      const s = await stat(file, { bigint: true }).catch(() => undefined)
      if (!s?.isFile() || !s.ino || s.size > 20_971_520n) return
      return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/')
    }
    const key = await stamp()
    const previous = this.inspection
    if (key && previous?.file === file && previous.stamp === key) {
      const chapter = await previous.result
      // Simultaneous editors or history views can join one in-flight head. A packed
      // entry is removed as soon as it resolves. Only readers that already
      // joined this in-flight inspection can use it. Never reuse a finished
      // result for packed prose or trust the manifest stamp on a later call.
      const layout = layouts.get(chapter)
      const joined = previous.history === history && !!layout
      // A replacement during the first read invalidates its followers too.
      if (key !== await stamp() || (!joined && previous !== this.inspection) ||
          Object.values(chapter).some(value => value !== null && typeof value === 'object')) return fresh()
      const copy = { ...chapter }
      if (layout) layouts.set(copy, layout)
      return copy
    }
    clearTimeout(previous?.timer)
    this.inspection = undefined
    if (!key) return fresh()
    const entry: NonNullable<NovelLibrary['inspection']> = { file, stamp: key, result: fresh(), history }
    this.inspection = entry
    try {
      const chapter = await entry.result
      const packed = layouts.get(chapter)
      if (packed) {
        // Never expose the promise's mutable result to a caller before a
        // follower has copied it. Retain the write validator on both copies.
        const copy = { ...chapter }
        layouts.set(copy, packed)
        return copy
      }
      if (Object.values(chapter).some(value => value !== null && typeof value === 'object') ||
          key !== await stamp() || this.inspection !== entry) return chapter
      entry.timer = setTimeout(() => {
        if (this.inspection === entry) this.inspection = undefined
      }, 1500)
      entry.timer.unref()
      return { ...chapter }
    } finally {
      if (!entry.timer && this.inspection === entry) this.inspection = undefined
    }
  }

  private conversion: ConversionPreparation | undefined
  private conversionTimer?: ReturnType<typeof setTimeout>

  private stopConversion(): void {
    clearTimeout(this.conversionTimer)
    this.conversion = undefined
  }

  private offerConversion(chapter: Chapter): void {
    const file = this.chapterFile(chapter.bookId, chapter.id)
    const { content, revision } = chapter
    if (layouts.has(chapter) || content.length < PACK_AT || content.length > 8 * 1024 * 1024) {
      this.stopConversion()
      return
    }
    if (this.conversion?.file === file && this.conversion.revision === revision) return
    this.stopConversion()
    const plan: ConversionPreparation = { file, revision, encoded: new Map() }
    this.conversion = plan
    plan.start = () => {
      if (this.conversion !== plan || !plan.start) return
      delete plan.start
      clearTimeout(this.conversionTimer)
      this.conversionTimer = setTimeout(() => {
        if (this.conversion === plan) this.conversion = undefined
      }, 45000)
      this.conversionTimer.unref()
      void prepareConversion(content, plan.encoded, () => this.conversion === plan).catch(() => {
        if (this.conversion === plan) this.stopConversion()
      })
    }
    this.conversionTimer = setTimeout(plan.start, 180)
    this.conversionTimer.unref()
  }

  private editHead: EditHead | undefined
  private readonly editorBlocks: EditorBlocks = new Map()
  private pagePrefix: PagePrefix | undefined
  private pageExpiry?: ReturnType<typeof setTimeout>

  private rememberPage(view?: PagePrefix): void {
    clearTimeout(this.pageExpiry)
    this.pagePrefix = view
    if (!view) return
    const remaining = Math.max(0, 30000 - (performance.now() - view.checked))
    this.pageExpiry = setTimeout(() => {
      if (this.pagePrefix === view) this.pagePrefix = undefined
    }, remaining)
    this.pageExpiry.unref()
  }
  private piecesUntil?: ReturnType<typeof setTimeout>

  private rememberEdit(head: EditHead): void {
    clearTimeout(this.piecesUntil)
    this.editHead = head
    this.piecesUntil = setTimeout(() => { this.editHead = undefined }, 10000)
    this.piecesUntil.unref()
  }

  /** Read-only, per chapter. Count distinct blocks, not occurrences within a version. */
  async chapterStoragePlan(bookId: string, chapterId: string) {
    return this.withPublishedBook(bookId, async () => (await this.scanChapterBlocks(bookId, chapterId)).plan)
  }

  /** Explicit maintenance on an exclusively owned library. Never prune snapshots
   * or infer that a file is expendable from age, revision number or low space. */
  async reclaimChapterStorage(bookId: string, chapterId: string, token: string): Promise<number> {
    return this.withPublishedBook(bookId, async () => {
      const { plan, candidates } = await this.scanChapterBlocks(bookId, chapterId)
      if (token !== plan.token) throw new NovelError('INVALID_INPUT', '章节或历史已变化，请重新检查可释放空间。')
      await this.requirePublishedBook(bookId)
      for (const file of candidates) await rm(file)
      return plan.unreferencedBytes
    })
  }

  private async scanChapterBlocks(bookId: string, chapterId: string) {
    const directory = this.snapshotsDir(bookId, chapterId)
    const blocks = join(directory, 'blocks')
    const file = this.chapterFile(bookId, chapterId)
    const checkPath = async (path: string) => {
      if (resolve(await realpath(path)) !== resolve(path)) throw damaged()
    }
    await checkPath(file)
    const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    })
    if (entries.length) await checkPath(directory)
    const hasBlocks = entries.some(e => e.name === 'blocks')
    if (hasBlocks) await checkPath(blocks)
    const files = hasBlocks ? await readdir(blocks, { withFileTypes: true }) : []
    const pattern = /^([a-f0-9]{64})\.([ab])$/
    if (files.some(e => pattern.test(e.name) && !e.isFile())) throw damaged()
    const head = await this.requireChapter(bookId, chapterId)
    const references = new Map<string, number>()
    const fingerprint = createHash('sha256')
    const track = (name: string, value: Chapter | RevisionSnapshot) => {
      const packed = layouts.get(value)
      for (const id of new Set(packed?.pieces.map(part => part.hash))) {
        references.set(id, (references.get(id) ?? 0) + 1)
      }
      fingerprint.update(JSON.stringify([name, value.revision, packed ?? pieceHash(value.content)]))
    }
    fingerprint.update(JSON.stringify([this.root, bookId, chapterId]))
    track('head', head)
    const history = new Map<string, string>()
    const cache: DecodedPieces = new Map()
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === 'blocks' && entry.isDirectory()) continue
      const match = /^(?:author-)?([1-9]\d*)\.json$/.exec(entry.name)
      if (!match || !entry.isFile()) throw damaged()
      const record = await expandProse(await readJson(join(directory, entry.name)), directory, cache)
      if (!isRevisionSnapshot(record) || record.bookId !== bookId || record.chapterId !== chapterId ||
          String(record.revision) !== match[1] || hashContent(record.content) !== record.contentHash) throw damaged()
      track(entry.name, record)
      history.set(entry.name, record.contentHash)
    }
    // A lost author snapshot might have been the last owner of a block.
    const revisions = await this.readRevisionRecords(bookId, chapterId)
    let last: RevisionRecord | undefined
    for (const record of revisions) {
      if (record.chapterId !== chapterId || record.bookId !== bookId || record.revision > head.revision ||
          (last && (record.revision !== last.revision + 1 || record.previousContentHash !== last.contentHash))) throw damaged()
      last = record
      if ((record.source === 'undo' || (record.source === 'agent' && record.draftId)) &&
          history.get(String(record.revision - 1) + '.json') !== record.previousContentHash) throw damaged()
      if (record.source === 'author' && record.previousContentHash && record.previousContentHash !== record.contentHash &&
          history.get('author-' + String(record.revision) + '.json') !== record.previousContentHash) throw damaged()
    }
    if (head.revision > 1 && (last?.revision !== head.revision || last.contentHash !== hashContent(head.content))) throw damaged()
    fingerprint.update(JSON.stringify(revisions))
    let storedBytes = 0, unreferencedBytes = 0
    const candidates: string[] = []
    for (const entry of files.sort((a, b) => a.name.localeCompare(b.name))) {
      const match = pattern.exec(entry.name)
      if (!match) continue
      const path = join(blocks, entry.name)
      const meta = await stat(path)
      storedBytes += meta.size
      if (references.has(match[1]!) || meta.nlink !== 1 || meta.size > 4 * PIECE_SIZE) continue
      // A matching name alone is insufficient evidence of ownership.
      const encoded = await readJson(path)
      if (typeof encoded !== 'string') throw damaged()
      const raw = inflateRawSync(Buffer.from(encoded, 'base64'), { maxOutputLength: PIECE_SIZE * 2 })
      if (!raw.length || raw.length % 2 || pieceHash(raw.toString('utf16le')) !== match[1]) throw damaged()
      fingerprint.update(JSON.stringify([entry.name, meta.ino, meta.ctimeMs, meta.size, hashContent(encoded)]))
      unreferencedBytes += meta.size
      candidates.push(path)
    }
    const plan = {
      token: fingerprint.digest('hex'), revision: head.revision, historyRecords: history.size, storedBytes,
      referencedBlocks: references.size, sharedBlocks: [...references.values()].filter(count => count > 1).length,
      unreferencedFiles: candidates.length, unreferencedBytes,
    }
    return { plan, candidates }
  }

  private async requireChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.readBookChapter(await this.requireBook(bookId), chapterId)
  }

  /** Reuse the same book snapshot for every member of a whole-book scan. */
  private async readBookChapter(book: Book, chapterId: string, head?: EditHead, capture = false,
    locked?: { raw: unknown }, preview?: PagePrefix, editor?: EditorBlocks): Promise<Chapter> {
    const bookId = book.id
    const file = this.chapterFile(bookId, chapterId)
    let raw: unknown = null
    if (book.chapterIds.includes(chapterId)) raw = locked ? locked.raw : await readJson(file)
    const directory = this.snapshotsDir(bookId, chapterId)
    const warm = head && head.file === file
      ? await checkedEditHead(raw, directory, head) : undefined
    const recent = preview && preview.file === file && isRecord(raw) && raw.revision === preview.revision &&
      isDeepStrictEqual(preview.layout, raw.content) ? preview : undefined
    const value = warm ?? await expandProse(raw, directory, undefined, capture, recent, editor)
    if (value === null || !isChapter(value) || value.bookId !== bookId || value.id !== chapterId) {
      throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist in book ${bookId}`)
    }
    return value
  }

  private async requireDraft(bookId: string, draftId: string): Promise<DraftFile> {
    await this.requireBook(bookId)
    const value = await readJson(this.draftFile(bookId, draftId))
    if (value === null || !isDraft(value) || value.bookId !== bookId || value.id !== draftId) {
      throw new NovelNotFoundError('DRAFT_NOT_FOUND', `Draft ${draftId} does not exist in book ${bookId}`)
    }
    return value
  }

  /**
   * A proposal is consumed once. Undo changes the chapter head but never reverses that decision.
   * Old backups may omit history. An existing, contradictory entry must not be silently ignored.
   */
  private async reviewHistory(chapter: Chapter, drafts: readonly DraftFile[]) {
    return this.checkedDrafts(chapter, drafts, await this.listRevisions(chapter.bookId, chapter.id))
  }

  private checkedDrafts(chapter: Chapter, drafts: readonly DraftFile[], history: readonly RevisionRecord[]) {
    const conflict = new NovelError('INVALID_INPUT', '候选稿与版本记录不一致，已保留原文件，请核对后再处理。')
    const revisions = new Map<number, RevisionRecord>()
    const applied = new Map<string, RevisionRecord>()
    for (const record of history) {
      if (record.bookId !== chapter.bookId || record.chapterId !== chapter.id
        || revisions.has(record.revision) || record.revision > chapter.revision) throw conflict
      revisions.set(record.revision, record)
      if (record.draftId !== undefined) {
        if (applied.has(record.draftId) || record.source !== 'agent') throw conflict
        applied.set(record.draftId, record)
      }
    }
    const head = revisions.get(chapter.revision)
    const headHash = hashContent(chapter.content)
    if (head && head.contentHash !== headHash) throw conflict
    const ids = new Set<string>()
    const checked = drafts.map((draft): DraftFile => {
      if (draft.bookId !== chapter.bookId || draft.chapterId !== chapter.id || ids.has(draft.id)
        || !Number.isSafeInteger(draft.baseRevision) || draft.baseRevision < 1) throw conflict
      ids.add(draft.id)
      const record = applied.get(draft.id)
      if (draft.appliedRevision !== undefined && (draft.status !== 'applied'
        || draft.appliedRevision !== draft.baseRevision + 1)) throw conflict
      if (record && (draft.status !== 'applied' || draft.revisionScope === 'source'
        || draft.appliedRevision !== record.revision || record.contentHash !== hashContent(draft.content))) throw conflict
      if (draft.status === 'proposed') {
        const baseContentHash = proposalBaseHash(draft, 'file', chapter.id, chapter.revision, headHash, revisions)
        return baseContentHash === undefined
          ? { ...publicDraft(draft), revisionScope: 'source' }
          : { ...draft, baseChapterId: chapter.id, baseContentHash }
      }
      if (!record && draft.revisionScope === undefined && draft.status === 'applied') {
        return { ...draft, revisionScope: 'source' }
      }
      if (draft.revisionScope === 'local' && draft.status === 'applied' && !record) throw conflict
      return draft
    })
    return { revisions, drafts: checked }
  }

  /** Called only under the library mutex. Stale drafts may still be explicitly discarded. */
  private async reviewedDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string | DraftProof) {
    if (typeof chapterId !== 'string' || !chapterId.trim() || !Number.isSafeInteger(baseRevision) || baseRevision < 1) {
      throw new NovelError('INVALID_INPUT', 'Reopen the draft and confirm its chapter and base revision')
    }
    const book = await this.requireBook(bookId)
    const draft = await this.requireDraft(bookId, draftId)
    if (draft.chapterId !== chapterId || draft.baseRevision !== baseRevision
      || !matchesReview(draft.content, reviewedContent) || !book.chapterIds.includes(chapterId)) {
      throw new NovelError('INVALID_INPUT', 'Draft target changed. Reopen the chapter and review the draft again')
    }
    if (draft.status !== 'proposed') {
      throw new NovelError('DRAFT_NOT_PROPOSED', `Draft ${draftId} is ${draft.status}, not proposed`)
    }
    const chapter = await this.requireChapter(bookId, chapterId)
    const { drafts } = await this.reviewHistory(chapter, [draft])
    if (drafts[0]?.revisionScope === 'source') {
      throw new NovelError('INVALID_INPUT', '无法核实候选稿依据的本章原文，仅供查看。请按当前正文重新提案。')
    }
    return { book, chapter, draft }
  }

  private async saveBook(book: BookFile, ...published: Chapter[]): Promise<void> {
    await writeJson(join(this.bookDir(book.id), 'book.json'), book, true)
    for (const chapter of published) this.reviewsChanged(book.id, chapter.id)
  }

  private async publishDraft(draft: DraftFile): Promise<Draft> {
    await saveProposal(this.draftFile(draft.bookId, draft.id), draft)
    this.reviewsChanged(draft.bookId, draft.chapterId)
    return publicDraft(draft)
  }

  /**
   * Restore one validated backup snapshot into a freshly created book and copy its provenance
   * onto the book record. Only `restoreBackup` calls this; there is no public snapshot writer.
   */
  private async writeRestoredOriginSnapshot(bookId: string, snapshot: OriginSnapshot): Promise<void> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      if (book.sourceHash !== undefined || book.sourceName !== undefined || await this.exists(this.originSnapshotFile(bookId))) {
        throw new NovelError('INVALID_INPUT', '恢复目标书籍已存在来源记录，拒绝覆盖原文来源快照')
      }
      if (!isOriginSnapshot(snapshot)) {
        throw new NovelError('INVALID_INPUT', '备份中的原文来源快照已损坏或不受支持')
      }
      await writeJson(this.originSnapshotFile(bookId), snapshot)
      book.sourceHash = snapshot.sourceHash
      book.sourceName = snapshot.sourceName
      await this.saveBook(book)
    })
  }

  /** Read and validate one book's branch exceptions; a missing file is an older book with none. */
  private async readCanonExceptions(bookId: string): Promise<CanonException[]> {
    await this.requireBook(bookId)
    let text: string
    try {
      text = await readFile(this.canonExceptionsFile(bookId), 'utf8')
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    let raw: unknown
    try {
    raw = JSON.parse(text)
    } catch (_notJson) {
      throw new NovelError('INVALID_INPUT', `书 ${bookId} 的分支例外文件不是有效的 JSON，未修改原文件`)
    }
    if (!isCanonExceptionsFile(raw) || raw.bookId !== bookId) {
      throw new NovelError('INVALID_INPUT', `书 ${bookId} 的分支例外文件格式、版本或归属无效，未修改原文件`)
    }
    return [...raw.exceptions]
  }

  /** Atomically replace one book's branch exception file; callers hold the library writer lock. */
  private async writeCanonExceptions(bookId: string, exceptions: readonly CanonException[]): Promise<void> {
    const file: CanonExceptionsFile = { version: 1, bookId, exceptions: [...exceptions] }
    await writeJson(this.canonExceptionsFile(bookId), file)
  }

  private async appendRevision(record: RevisionRecord): Promise<void> {
    const directory = join(this.bookDir(record.bookId), 'revisions')
    await mkdir(directory, { recursive: true })
    await appendFile(this.revisionFile(record.bookId, record.chapterId), `${JSON.stringify(record)}\n`, { flush: true })
  }

  /** List every book, newest edit first. */
  async listBooks(): Promise<Book[]> {
    let entries
    try {
      entries = await readdir(join(this.root, 'books'), { withFileTypes: true })
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    const books: BookFile[] = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const value = await readJson(join(this.root, 'books', entry.name, 'book.json'))
      if (isBook(value)) books.push(value)
    }
    books.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    return books
  }

  /**
   * Load one book.
   * @param bookId - book id.
   * @returns the book.
   */
  async getBook(bookId: string): Promise<Book> {
    return this.requireBook(bookId)
  }

  /**
   * Read the immutable original-source snapshot captured at TXT import.
   * A missing file is an older or non-TXT-imported book and returns null. A present file is
   * validated strictly: malformed JSON, unsupported fields or version, a `chars`/`textHash`
   * mismatch, or provenance that differs from the book record throws `NovelError`
   * (`INVALID_INPUT`) instead of returning altered text.
   * @param bookId - book id.
   * @returns the validated snapshot, or null when none was captured.
   * @throws `NovelError` when the book is missing or the stored snapshot is corrupt or foreign.
   */
  async getOriginSnapshot(bookId: string): Promise<OriginSnapshot | null> {
    const book = await this.requireBook(bookId)
    let raw: string
    try {
      raw = await readFile(this.originSnapshotFile(bookId), 'utf8')
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return null
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (_notJson) {
      throw new NovelError('INVALID_INPUT', '原文来源快照已损坏：不是有效的 JSON')
    }
    if (!isOriginSnapshot(parsed)) {
      throw new NovelError('INVALID_INPUT', '原文来源快照已损坏：格式或版本不受支持，或文本校验不一致')
    }
    if (book.sourceHash === undefined || book.sourceName === undefined
      || parsed.sourceHash !== book.sourceHash || parsed.sourceName !== book.sourceName) {
      throw new NovelError('INVALID_INPUT', '原文来源快照不属于当前书籍：来源哈希或文件名不一致')
    }
    return parsed
  }

  /**
   * Create a book and its directory skeleton.
   * @param input - title and optional metadata.
   * @returns the created book.
   */
  /** @returns material notes, newest edit first. */
  async listMaterials(): Promise<Material[]> {
    const raw = await readJson(join(this.root, 'materials.json'))
    const list = Array.isArray(raw) ? raw as Material[] : []
    return [...list].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  }

  /**
   * @param input - material title, body, and optional owning book.
   * @returns the created material.
   */
  async createMaterial(input: CreateMaterialInput): Promise<Material> {
    return mutexFor(this.root).run(async () => {
      const title = input.title.trim()
      if (title === '') throw new NovelError('INVALID_INPUT', '素材标题不能为空')
      const at = now()
      const material: Material = {
        id: randomUUID(),
        title,
        body: input.body ?? '',
        bookId: input.bookId ?? null,
        kind: input.kind ?? 'note',
        ...(input.pinned === true ? { pinned: true } : {}),
        ...(input.archived === true ? { archived: true } : {}),
        createdAt: at,
        updatedAt: at,
      }
      const list = await this.listMaterials()
      await writeJson(join(this.root, 'materials.json'), [material, ...list])
      return material
    })
  }

  /**
   * @param id - material id.
   * @param input - optional replacement fields.
   * @returns the updated material.
   */
  async updateMaterial(id: string, input: UpdateMaterialInput): Promise<Material> {
    return mutexFor(this.root).run(async () => {
      const list = await this.listMaterials()
      const index = list.findIndex(item => item.id === id)
      const current = list[index]
      if (index < 0 || current === undefined) throw new NovelError('INVALID_INPUT', '素材不存在')
      const title = input.title === undefined ? current.title : input.title.trim()
      if (title === '') throw new NovelError('INVALID_INPUT', '素材标题不能为空')
      const next: Material = {
        ...current,
        title,
        body: input.body ?? current.body,
        bookId: input.bookId === undefined ? current.bookId : input.bookId,
        kind: input.kind ?? current.kind ?? 'note',
        ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
        ...(input.archived === undefined ? {} : { archived: input.archived }),
        updatedAt: now(),
      }
      list[index] = next
      await writeJson(join(this.root, 'materials.json'), list)
      return next
    })
  }

  /**
   * @param id - material id.
   * @returns whether a record was removed.
   */
  async deleteMaterial(id: string): Promise<boolean> {
    return mutexFor(this.root).run(async () => {
      const list = await this.listMaterials()
      const next = list.filter(item => item.id !== id)
      if (next.length === list.length) return false
      await writeJson(join(this.root, 'materials.json'), next)
      return true
    })
  }

  /**
   * Remove one book and its chapters, drafts, and revisions.
   * @param bookId - book id.
   * @returns whether a book directory was removed.
   */
  async deleteBook(bookId: string): Promise<boolean> {
    return this.withSettledBook(bookId, async () => {
      const directory = this.bookDir(bookId)
      try {
        await rm(directory, { recursive: true, force: false })
        this.searchCorpusCache.delete(bookId)
        this.reviewsChanged(bookId)
        return true
      } catch (error) {
        if (isRecord(error) && error.code === 'ENOENT') return false
        throw error
      }
    })
  }

  /**
   * Rename one book without touching its chapters, counts, canon, materials, or backups.
   * @param bookId - book id.
   * @param title - new book title.
   * @returns the updated book.
   */
  async renameBook(bookId: string, title: string): Promise<Book> {
    const nextTitle = requireTitle(title, 'title')
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      if (book.title === nextTitle) return book
      const next: BookFile = { ...book, title: nextTitle, updatedAt: now() }
      await this.saveBook(next)
      this.reviewsChanged(bookId)
      return next
    })
  }

  /**
   * Archive or restore one book without deleting its data.
   * @param bookId - book id.
   * @param archived - whether the book is hidden from the active library.
   * @returns the updated book.
   */
  async setBookArchived(bookId: string, archived: boolean): Promise<Book> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const next: BookFile = { ...book, archived }
      await this.saveBook(next)
      return next
    })
  }

  /**
   * Render one book as a Markdown document with every chapter in order.
   * @param bookId - book id.
   * @returns the exported Markdown.
   */
  async exportBook(bookId: string): Promise<string> {
    const book = await this.getBook(bookId)
    const parts = [`# ${book.title}`]
    for (const meta of await this.listChapters(bookId)) {
      const chapter = await this.requireChapter(bookId, meta.id)
      parts.push(`## ${chapter.title}`, chapter.content)
    }
    return parts.join('\n\n')
  }

  /**
   * Render one chapter as a Markdown document with its book title.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the exported Markdown.
   */
  async exportChapter(bookId: string, chapterId: string): Promise<string> {
    const book = await this.getBook(bookId)
    const chapter = await this.requireChapter(bookId, chapterId)
    return [`# ${book.title}`, `## ${chapter.title}`, chapter.content].join('\n\n')
  }

  /**
   * Render one book as plain text with every chapter in order.
   * @param bookId - book id.
   * @returns the exported text.
   */
  async exportBookText(bookId: string): Promise<string> {
    const book = await this.getBook(bookId)
    const parts = [book.title]
    for (const meta of await this.listChapters(bookId)) {
      const chapter = await this.requireChapter(bookId, meta.id)
      parts.push(chapter.title, chapter.content)
    }
    return parts.join('\n\n')
  }

  /**
   * Snapshot the library's content into a backup file under `backups/`.
   * @param options - which books and chapters to include, and whether to include drafts, history, and snapshots.
   * @returns metadata of the written backup.
   */
  async createBackup(options: CreateBackupOptions = {}): Promise<BackupInfo> {
    const keepLatest = options.keepLatest ?? 0
    if (!Number.isInteger(keepLatest) || keepLatest < 0 || keepLatest > MAX_BACKUP_KEEP) {
      throw new NovelError('INVALID_INPUT', `备份保留份数需为 0–${String(MAX_BACKUP_KEEP)} 的整数`)
    }
    return mutexFor(this.root).run(async () => {
      const createdAt = now()
      const previous = options.incremental === true ? (await this.listBackups())[0] : undefined
      const since = previous?.createdAt
      const allBooks = await this.listBooks()
      let selectedIds: Set<string> | null = null
      if (options.bookIds !== undefined) {
        if (!Array.isArray(options.bookIds) || options.bookIds.length === 0) {
          throw new NovelError('INVALID_INPUT', '备份至少需要选择一本书')
        }
        selectedIds = new Set(options.bookIds)
        const known = new Set(allBooks.map(book => book.id))
        for (const bookId of selectedIds) {
          if (!known.has(bookId)) throw new NovelError('INVALID_INPUT', `书不存在：${bookId}`)
        }
      }
      const booksToBackup = selectedIds === null
        ? allBooks
        : allBooks.filter(book => selectedIds.has(book.id))
      let selectedChapters: Set<string> | null = null
      if (options.chapterIds !== undefined) {
        if (!Array.isArray(options.chapterIds) || options.chapterIds.length === 0) {
          throw new NovelError('INVALID_INPUT', '备份至少需要选择一章')
        }
        selectedChapters = new Set(options.chapterIds)
      }
      const books: BackupBook[] = []
      const titles = new Map<string, string>()
      let skippedBooks = 0
      for (const book of booksToBackup) {
        await this.requirePublishedBook(book.id)
        const chapterFilter = selectedChapters
        const metas = await this.listChapters(book.id)
        const allExceptions = await this.readCanonExceptions(book.id)
        const branchFiles = await this.readFanficBranchFiles(book.id)
        if (since !== undefined
          && book.updatedAt <= since
          && metas.every(meta => meta.updatedAt <= since)
          && allExceptions.length === 0
          && !(await this.exists(this.canonExceptionsFile(book.id)))
          // A book with branches is always included in an incremental backup so
          // branch content and branch deletions are represented in the delta.
          && branchFiles.length === 0) {
          skippedBooks += 1
          continue
        }
        const included = chapterFilter === null ? metas : metas.filter(meta => chapterFilter.has(meta.id))
        if (included.length === 0) continue
        const canonExceptions = allExceptions
        if (chapterFilter !== null) {
          for (const meta of included) chapterFilter.delete(meta.id)
        }
        titles.set(book.id, book.title)
        const chapters: BackupChapter[] = []
        for (const meta of included) {
          const chapter = await this.requireChapter(book.id, meta.id)
          const context = await this.getContextOverrides(book.id, meta.id)
          const hasContext = (context.focus ?? '') !== ''
            || (context.focusExcerpt ?? '') !== ''
            || context.materialIds.length > 0
            || context.canonIds.length > 0
            || (context.includeMaterialIds?.length ?? 0) > 0
            || (context.includeCanonIds?.length ?? 0) > 0
          const drafts = options.includeDrafts === true
            ? (await this.reviewHistory(chapter, await this.readDraftFiles(book.id, meta.id))).drafts.map(draft => ({
              sourceId: draft.id,
              ...(draft.baseChapterId === undefined ? {} : { baseChapterId: draft.baseChapterId }),
              ...(draft.baseContentHash === undefined ? {} : { baseContentHash: draft.baseContentHash }),
              ...(draft.revisionScope === undefined ? {} : { revisionScope: draft.revisionScope }),
              content: draft.content,
              baseRevision: draft.baseRevision,
              status: draft.status,
              createdAt: draft.createdAt,
              ...(draft.appliedRevision === undefined ? {} : { appliedRevision: draft.appliedRevision }),
              ...(draft.evidence === undefined ? {} : { evidence: draft.evidence }),
            }))
            : []
          const revisions: BackupRevision[] = []
          const authorSnapshots: BackupSnapshot[] = []
          if (options.includeHistory === true) {
            for (const record of await this.listRevisions(book.id, meta.id)) {
              const snapshot = options.includeSnapshots === true
                ? await this.readSnapshot(book.id, meta.id, record.revision)
                : null
              if (options.includeSnapshots === true && record.source === 'author') {
                const authorSnapshot = await this.readAuthorSnapshot(book.id, meta.id, record.revision)
                if (authorSnapshot !== null) {
                  authorSnapshots.push({
                    revision: authorSnapshot.revision,
                    content: authorSnapshot.content,
                    contentHash: authorSnapshot.contentHash,
                  })
                }
              }
              revisions.push({
                revision: record.revision,
                contentHash: record.contentHash,
                previousContentHash: record.previousContentHash,
                at: record.at,
                source: record.source,
                ...(record.draftId === undefined ? {} : { draftId: record.draftId }),
                ...(record.undoneRevision === undefined ? {} : { undoneRevision: record.undoneRevision }),
                ...(record.restoredRevision === undefined ? {} : { restoredRevision: record.restoredRevision }),
                ...(record.redoRevisions === undefined ? {} : { redoRevisions: record.redoRevisions }),
                ...(record.undoneDraftId === undefined ? {} : { undoneDraftId: record.undoneDraftId }),
                ...(record.undoneCount === undefined ? {} : { undoneCount: record.undoneCount }),
                ...(record.undoneDraftIds === undefined ? {} : { undoneDraftIds: record.undoneDraftIds }),
                ...(snapshot === null
                  ? {}
                  : { snapshot: {
                    revision: snapshot.revision,
                    content: snapshot.content,
                    contentHash: snapshot.contentHash,
                  } }),
              })
            }
          }
          chapters.push({
            sourceId: chapter.id,
            sourceRevision: chapter.revision,
            title: chapter.title,
            content: chapter.content,
            ...(hasContext ? { contextOverrides: context } : {}),
            ...(drafts.length > 0 ? { drafts } : {}),
            ...(revisions.length > 0 ? { revisions } : {}),
            ...(authorSnapshots.length > 0 ? { authorSnapshots } : {}),
          })
        }
        const canon: BackupCanonEntry[] = (await this.listCanon(book.id)).map(entry => ({
          sourceId: entry.id,
          kind: entry.kind,
          name: entry.name,
          detail: entry.detail,
          ...(entry.aliases !== undefined && entry.aliases.length > 0 ? { aliases: entry.aliases } : {}),
          ...(entry.constraints === undefined ? {} : { constraints: entry.constraints }),
        }))
        const originSnapshot = await this.getOriginSnapshot(book.id)
        const branches = chapterFilter === null ? branchFiles : []
        books.push({
          title: book.title,
          author: book.author,
          description: book.description,
          status: book.status,
          chapters,
          canon,
          ...(canonExceptions.length > 0 ? { canonExceptions } : {}),
          ...(originSnapshot === null ? {} : { originSnapshot }),
          ...(branches.length > 0 ? { branches } : {}),
        })
      }
      if (selectedChapters !== null && selectedChapters.size > 0) {
        const missing = [...selectedChapters][0]
        throw new NovelError('INVALID_INPUT', `章节不存在：${String(missing)}`)
      }
      const materials: BackupMaterial[] = (await this.listMaterials())
        .filter(material => material.bookId === null || titles.has(material.bookId))
        .map(material => ({
          sourceId: material.id,
          title: material.title,
          body: material.body,
          kind: material.kind ?? 'note',
          bookTitle: material.bookId === null ? null : titles.get(material.bookId) ?? null,
          ...(material.pinned === true ? { pinned: true } : {}),
          ...(material.archived === true ? { archived: true } : {}),
        }))
      const backup: LibraryBackup = { schemaVersion: 2, createdAt, books, materials }
      const directory = this.backupRoot
      await mkdir(directory, { recursive: true })
      const name = await uniqueBackupName(directory, new Date(createdAt))
      const file = join(directory, name)
      await writeFile(file, `${JSON.stringify(backup, null, 2)}\n`, 'utf8')
      if (keepLatest > 0) {
        const names = (await this.listBackups()).map(item => item.name)
        for (const stale of names.slice(keepLatest)) {
          await rm(join(directory, stale), { force: true })
        }
      }
      const info = await stat(file)
      return { name, size: info.size, createdAt, books: books.length, skippedBooks }
    })
  }

  /** @returns backup files newest first. */
  async listBackups(): Promise<BackupInfo[]> {
    const directory = this.backupRoot
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    const backups: BackupInfo[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !BACKUP_FILE.test(entry.name)) continue
      const info = await stat(join(directory, entry.name))
      backups.push({ name: entry.name, size: info.size, createdAt: info.mtime.toISOString() })
    }
    return backups.sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  /**
   * Delete one backup file from `backups/`.
   * @param name - backup file name.
   * @returns true when the file was removed; false when it did not exist.
   * @throws `NovelError` when the name is not a backup file name.
   */
  async deleteBackup(name: string): Promise<boolean> {
    if (!BACKUP_FILE.test(name)) throw new NovelError('INVALID_INPUT', `Invalid backup name: ${name}`)
    return mutexFor(this.root).run(async () => {
      try {
        await rm(join(this.backupRoot, name))
      } catch (error) {
        if (isRecord(error) && error.code === 'ENOENT') return false
        throw error
      }
      return true
    })
  }

  /**
   * List the books stored in one backup without restoring it.
   * @param name - backup file name under `backups/`.
   * @returns 1-based book metadata in backup order.
   */
  async listBackupContents(name: string): Promise<BackupBookInfo[]> {
    const parsed = await readLibraryBackup(this.backupRoot, name)
    return parsed.books.map((book, index) => ({
      index: index + 1,
      title: book.title,
      author: book.author,
      chapters: book.chapters.length,
      canon: book.canon?.length ?? 0,
    }))
  }

  /**
   * Restore a backup into a new library directory; never writes the current library.
   * @param name - backup file name under `backups/`.
   * @param targetRoot - absolute directory that must not exist yet.
   * @param options - optional 1-based book selection; selecting fewer than all books skips materials.
   * @returns counts of the restored content.
   */
  async restoreBackup(name: string, targetRoot: string, options: RestoreBackupOptions = {}): Promise<RestoreResult> {
    if (!isAbsolute(targetRoot) || targetRoot.trim() === '') {
      throw new NovelError('INVALID_INPUT', '恢复目标必须是绝对路径')
    }
    const parsed = await readLibraryBackup(this.backupRoot, name)
    const requested = options.bookIndexes
    let indexes: number[]
    if (requested === undefined) {
      indexes = parsed.books.map((_book, index) => index + 1)
    } else {
      if (requested.length === 0) throw new NovelError('INVALID_INPUT', '恢复至少需要选择一本书')
      indexes = [...new Set(requested)].sort((left, right) => left - right)
      if (indexes.some(index => !Number.isInteger(index) || index < 1 || index > parsed.books.length)) {
        throw new NovelError('INVALID_INPUT', '备份中不存在所选的书')
      }
    }
    const selectedBooks = indexes
      .map(index => parsed.books[index - 1])
      .filter((book): book is BackupBook => book !== undefined)
    const selective = indexes.length < parsed.books.length
    try {
      await access(targetRoot)
      throw new NovelError('INVALID_INPUT', `恢复目标已存在：${targetRoot}`)
    } catch (error) {
      if (!(isRecord(error) && error.code === 'ENOENT')) throw error
    }

    let library: NovelLibrary | undefined
    try {
      library = await NovelLibrary.open(targetRoot)
      const bookIds = new Map<string, string>()
      const restoredMaterialIds = new Map<string, string>()
      const pendingOverrides: Array<{
        bookId: string
        chapterId: string
        focus: string
        focusExcerpt: string
        canonIds: string[]
        includeCanonIds: string[]
        materialIds: string[]
        includeMaterialIds: string[]
      }> = []
      let books = 0
      let chapters = 0
      let materials = 0
      for (const entry of selectedBooks) {
        const book = await library.createBook({
          title: entry.title,
          author: entry.author,
          description: entry.description,
          status: entry.status,
        })
        if (entry.originSnapshot !== undefined) {
          await library.writeRestoredOriginSnapshot(book.id, entry.originSnapshot)
        }
        bookIds.set(entry.title, book.id)
        books += 1
        const canonIds = new Map<string, string>()
        const restoredCanon: Array<{ sourceId: string; id: string }> = []
        // addCanon prepends; insert the backup list in reverse so the restored order matches it.
        for (const canonEntry of [...(entry.canon ?? [])].reverse()) {
          const created = await library.addCanon(book.id, {
            kind: canonEntry.kind,
            name: canonEntry.name,
            detail: canonEntry.detail,
            ...(canonEntry.aliases === undefined ? {} : { aliases: canonEntry.aliases }),
            ...(canonEntry.constraints === undefined ? {} : { constraints: canonEntry.constraints }),
          })
          canonIds.set(canonEntry.sourceId, created.id)
          restoredCanon.push({ sourceId: canonEntry.sourceId, id: created.id })
        }
        const restoredChapters: Array<{
          sourceId: string
          id: string
          sourceRevision?: number
          currentRevision?: number
        }> = []
        for (const chapter of entry.chapters) {
          const created = await library.appendChapter(book.id, { title: chapter.title }, chapter)
          chapters += 1
          restoredChapters.push({
            sourceId: chapter.sourceId ?? '',
            id: created.id,
            ...(chapter.sourceRevision === undefined ? {} : { sourceRevision: chapter.sourceRevision }),
            currentRevision: created.revision,
          })
          const overrides = chapter.contextOverrides
          if (overrides === undefined) continue
          pendingOverrides.push({
            bookId: book.id,
            chapterId: created.id,
            focus: overrides.focus?.trim() ?? '',
            focusExcerpt: overrides.focusExcerpt?.trim() ?? '',
            canonIds: overrides.canonIds
              .map(id => canonIds.get(id))
              .filter((id): id is string => id !== undefined),
            includeCanonIds: (overrides.includeCanonIds ?? [])
              .map(id => canonIds.get(id))
              .filter((id): id is string => id !== undefined),
            materialIds: [...overrides.materialIds],
            includeMaterialIds: [...(overrides.includeMaterialIds ?? [])],
          })
        }
        const restoredExceptions = entry.canonExceptions ?? []
        if (restoredExceptions.length > 0) {
          const issues = [...(await library.checkCanon(book.id)).issues]
          for (const restoredChapter of restoredChapters) {
            issues.push(...(await library.checkCanon(book.id, restoredChapter.id)).issues)
          }
          await library.writeCanonExceptions(book.id, remapRestoredCanonExceptions({
            exceptions: restoredExceptions,
            issues,
            canon: restoredCanon,
            chapters: restoredChapters,
          }))
        }
        const backupBranches = entry.branches ?? []
        if (backupBranches.length > 0) {
          const chapterIdMap = new Map<string, string>()
          for (const restoredChapter of restoredChapters) {
            if (restoredChapter.sourceId !== '') chapterIdMap.set(restoredChapter.sourceId, restoredChapter.id)
          }
          const restoredBranchIds = new Map<string, string>()
          let pendingBranches = [...backupBranches]
          while (pendingBranches.length > 0) {
            const waiting: FanficBranchFile[] = []
            let progressed = false
            for (const branchFile of pendingBranches) {
              const parentId = branchFile.branch.parentBranchId
              if (parentId !== null && !restoredBranchIds.has(parentId)) {
                waiting.push(branchFile)
                continue
              }
              const branchId = `branch-${randomUUID()}`
              restoredBranchIds.set(branchFile.branch.id, branchId)
              const chapters = branchFile.chapters.map(chapter => ({
                ...chapter,
                bookId: book.id,
                id: chapterIdMap.get(chapter.id) ?? chapter.id,
              }))
              const forkAnchor = branchFile.branch.forkAnchor === null ? null : {
                chapterId: chapterIdMap.get(branchFile.branch.forkAnchor.chapterId) ?? branchFile.branch.forkAnchor.chapterId,
                offset: branchFile.branch.forkAnchor.offset,
              }
              const revisions = branchFile.revisions?.map(revision => ({
                ...revision,
                chapterId: chapterIdMap.get(revision.chapterId) ?? revision.chapterId,
              }))
              const restoredBranch: FanficBranch = {
                ...branchFile.branch,
                id: branchId,
                bookId: book.id,
                parentBranchId: parentId === null ? null : restoredBranchIds.get(parentId) ?? null,
                forkAnchor,
              }
              await mkdir(library.fanficBranchesDir(book.id), { recursive: true })
              await writeJson(library.fanficBranchFile(book.id, branchId), {
                schemaVersion: 1,
                branch: restoredBranch,
                chapters,
                ...(revisions === undefined ? {} : { revisions }),
              } satisfies FanficBranchFile)
              progressed = true
            }
            if (!progressed) throw new NovelError('INVALID_INPUT', '备份中的分支父链无法还原')
            pendingBranches = waiting
          }
        }
      }
      if (!selective || options.includeMaterials === true) {
        for (const material of parsed.materials) {
          if (selective && material.bookTitle !== null && !bookIds.has(material.bookTitle)) continue
          const created = await library.createMaterial({
            title: material.title,
            body: material.body,
            kind: material.kind,
            bookId: material.bookTitle === null ? null : bookIds.get(material.bookTitle) ?? null,
            ...(material.pinned === true ? { pinned: true } : {}),
            ...(material.archived === true ? { archived: true } : {}),
          })
          if (material.sourceId !== undefined) restoredMaterialIds.set(material.sourceId, created.id)
          materials += 1
        }
      }
      for (const pending of pendingOverrides) {
        const materialIds = pending.materialIds
          .map(id => restoredMaterialIds.get(id))
          .filter((id): id is string => id !== undefined)
        const includeMaterialIds = pending.includeMaterialIds
          .map(id => restoredMaterialIds.get(id))
          .filter((id): id is string => id !== undefined)
        if (pending.focus === '' && pending.focusExcerpt === '' && pending.canonIds.length === 0
          && pending.includeCanonIds.length === 0 && materialIds.length === 0 && includeMaterialIds.length === 0) continue
        await library.setContextOverrides(pending.bookId, pending.chapterId, {
          materialIds,
          includeMaterialIds,
          canonIds: pending.canonIds,
          includeCanonIds: pending.includeCanonIds,
          focus: pending.focus,
          focusExcerpt: pending.focusExcerpt,
        })
      }
      return { root: targetRoot, books, chapters, materials }
    } catch (error) {
      await rm(targetRoot, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  async createBook(input: CreateBookInput): Promise<Book> {
    return mutexFor(this.root).run(async () => {
      const id = randomUUID()
      const at = now()
      const status: BookStatus = input.status ?? 'writing'
      const book: BookFile = {
        version: LIBRARY_VERSION,
        id,
        title: requireTitle(input.title, 'title'),
        author: input.author?.trim() ?? '',
        description: input.description?.trim() ?? '',
        status,
        chapterIds: [],
        chapterCount: 0,
        wordCount: 0,
        createdAt: at,
        updatedAt: at,
      }
      await mkdir(join(this.bookDir(id), 'chapters'), { recursive: true })
      await mkdir(join(this.bookDir(id), 'drafts'), { recursive: true })
      await mkdir(join(this.bookDir(id), 'revisions'), { recursive: true })
      await mkdir(join(this.bookDir(id), 'assets'), { recursive: true })
      await this.saveBook(book)
      return book
    })
  }

  /**
   * List the chapters stored in one backup book without restoring it.
   * @param name - backup file name under `backups/`.
   * @param bookIndex - 1-based book index inside the backup.
   * @returns 1-based chapter metadata in backup order.
   */
  async listBackupChapters(name: string, bookIndex: number): Promise<BackupChapterInfo[]> {
    const parsed = await readLibraryBackup(this.backupRoot, name)
    const book = parsed.books[bookIndex - 1]
    if (!Number.isInteger(bookIndex) || book === undefined) {
      throw new NovelError('INVALID_INPUT', '备份中不存在所选的书')
    }
    return book.chapters.map((chapter, index) => ({
      index: index + 1,
      title: chapter.title,
      wordCount: countWords(chapter.content),
    }))
  }

  /**
   * Restore one chapter from a backup into an existing book as a new chapter.
   *
   * The chapter is appended at the end of the target book and keeps its prose,
   * drafts, revision log, undo snapshots, and focus text. Canon and material
   * references in the backed-up context have no counterpart in the target book
   * and are dropped.
   * @param name - backup file name under `backups/`.
   * @param input - 1-based source location, target book, optional title override.
   * @returns the created chapter and the source book title.
   * @throws `NovelError` when the book, chapter, or target title is invalid.
   */
  async restoreBackupChapter(name: string, input: RestoreBackupChapterInput): Promise<RestoreBackupChapterResult> {
    const parsed = await readLibraryBackup(this.backupRoot, name)
    const source = parsed.books[input.bookIndex - 1]
    if (!Number.isInteger(input.bookIndex) || source === undefined) {
      throw new NovelError('INVALID_INPUT', '备份中不存在所选的书')
    }
    const chapter = source.chapters[input.chapterIndex - 1]
    if (!Number.isInteger(input.chapterIndex) || chapter === undefined) {
      throw new NovelError('INVALID_INPUT', '备份中不存在所选章节')
    }
    const created = await this.appendChapter(input.bookId, { title: input.title ?? chapter.title }, chapter)
    const focus = chapter.contextOverrides?.focus?.trim() ?? ''
    const focusExcerpt = chapter.contextOverrides?.focusExcerpt?.trim() ?? ''
    if (focus !== '' || focusExcerpt !== '') {
      await this.setContextOverrides(input.bookId, created.id, {
        materialIds: [],
        canonIds: [],
        includeMaterialIds: [],
        includeCanonIds: [],
        focus,
        focusExcerpt,
      })
    }
    return { chapter: await this.requireChapter(input.bookId, created.id), sourceBook: source.title }
  }

  /** Rebuild history before the new chapter is reachable through the book index. */
  private async restoreBackupRecords(target: Chapter, chapter: BackupChapter): Promise<void> {
    const { bookId, id: chapterId } = target
    const backupRevisions = chapter.revisions ?? []
    const linked = new Set(backupRevisions.map(record => record.draftId).filter(id => id !== undefined))
    const draftIds = new Map<string, string>()
    const drafts: DraftFile[] = []
    const revisions = new Map(backupRevisions.map(record => [record.revision, record]))
    const sourceHead = backupRevisions.length ? target.revision : chapter.sourceRevision
    const headHash = hashContent(target.content)
    for (const backupDraft of chapter.drafts ?? []) {
      const hasRecord = backupDraft.sourceId !== undefined && linked.has(backupDraft.sourceId)
      if (backupDraft.sourceId !== undefined && draftIds.has(backupDraft.sourceId)) {
        throw new NovelError('INVALID_INPUT', '备份中的候选稿编号重复，无法还原版本记录。')
      }
      const baseContentHash = backupDraft.status === 'proposed'
        ? proposalBaseHash(backupDraft, 'backup', chapter.sourceId, sourceHead, headHash, revisions)
        : backupDraft.baseContentHash
      const local = backupDraft.status === 'proposed'
        ? baseContentHash !== undefined
        : backupDraft.revisionScope !== 'source' && backupRevisions.length > 0
          && backupDraft.baseRevision <= target.revision && (backupDraft.status !== 'applied' || hasRecord)
      const draft: DraftFile = {
        id: randomUUID(),
        bookId,
        chapterId,
        baseRevision: local && !backupRevisions.length ? target.revision : backupDraft.baseRevision,
        ...(local && baseContentHash !== undefined && backupDraft.status === 'proposed' ? { baseChapterId: chapterId } : {}),
        ...(baseContentHash === undefined ? {} : { baseContentHash }),
        revisionScope: local ? 'local' : 'source',
        content: backupDraft.content,
        status: backupDraft.status,
        createdAt: backupDraft.createdAt,
        ...(backupDraft.appliedRevision === undefined ? {} : { appliedRevision: backupDraft.appliedRevision }),
        ...(backupDraft.evidence === undefined ? {} : { evidence: backupDraft.evidence }),
      }
      drafts.push(draft)
      if (backupDraft.sourceId !== undefined) draftIds.set(backupDraft.sourceId, draft.id)
    }
    const records: RevisionRecord[] = [...backupRevisions]
      .sort((left, right) => left.revision - right.revision)
      .map((record) => {
        const draftId = record.draftId === undefined ? undefined : draftIds.get(record.draftId)
        const undoneDraftId = record.undoneDraftId === undefined ? undefined : draftIds.get(record.undoneDraftId)
        const undoneDraftIds = record.undoneDraftIds === undefined
          ? undefined
          : record.undoneDraftIds.map(id => draftIds.get(id)).filter((id): id is string => id !== undefined)
        return {
          revision: record.revision,
          contentHash: record.contentHash,
          previousContentHash: record.previousContentHash,
          at: record.at,
          source: record.source,
          bookId,
          chapterId,
          ...(draftId === undefined ? {} : { draftId }),
          ...(record.undoneRevision === undefined ? {} : { undoneRevision: record.undoneRevision }),
          ...(record.restoredRevision === undefined ? {} : { restoredRevision: record.restoredRevision }),
          ...(record.redoRevisions === undefined ? {} : { redoRevisions: record.redoRevisions }),
          ...(undoneDraftId === undefined ? {} : { undoneDraftId }),
          ...(record.undoneCount === undefined ? {} : { undoneCount: record.undoneCount }),
          ...(undoneDraftIds === undefined ? {} : { undoneDraftIds }),
        }
      })
    this.checkedDrafts(target, drafts, records)
    if (drafts.length) await mkdir(join(this.bookDir(bookId), 'drafts'), { recursive: true })
    for (const draft of drafts) await saveProposal(this.draftFile(bookId, draft.id), draft)
    if (records.length > 0) {
      await mkdir(dirname(this.revisionFile(bookId, chapterId)), { recursive: true })
      await writeFile(
        this.revisionFile(bookId, chapterId),
        `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
        'utf8',
      )
      for (const record of backupRevisions) {
        if (record.snapshot === undefined) continue
        const file = this.snapshotFile(bookId, chapterId, record.snapshot.revision)
        await mkdir(dirname(file), { recursive: true })
        await writeJson(file, {
          version: 1,
          bookId,
          chapterId,
          revision: record.snapshot.revision,
          content: record.snapshot.content,
          contentHash: record.snapshot.contentHash,
          at: record.at,
        })
      }
    }
    for (const snapshot of chapter.authorSnapshots ?? []) {
      const file = this.authorSnapshotFile(bookId, chapterId, snapshot.revision)
      await mkdir(dirname(file), { recursive: true })
      await writeJson(file, {
        version: 1,
        bookId,
        chapterId,
        revision: snapshot.revision,
        content: snapshot.content,
        contentHash: snapshot.contentHash,
        at: now(),
      })
    }
  }

  /**
   * Import one parsed plain-text book as a new book in one transaction.
   *
   * Chapter files and `book.json` are written under `<root>/.imports/<id>.tmp`
   * and the directory is renamed into `books/` only after every file is
   * durable. A failure removes the staging directory, so the library never
   * exposes a half-imported book.
   * @param input - parsed title, metadata, chapters, and source provenance.
   * @returns the created book with every chapter already committed.
   * @throws `NovelError` when the parsed book is empty or exceeds the limits.
   */
  async importTextBook(input: ImportTextBookInput): Promise<Book> {
    const title = requireTitle(input.title, 'title')
    if (title.length > 200) throw new NovelError('INVALID_INPUT', '书名不能超过 200 字')
    if (input.chapters.length === 0) throw new NovelError('INVALID_INPUT', '没有可导入的章节')
    if (input.chapters.length > 5000) throw new NovelError('INVALID_INPUT', '章节数超过上限 5000')
    return mutexFor(this.root).run(async () => {
      const id = randomUUID()
      const at = now()
      let snapshot: OriginSnapshot | undefined
      if (input.sourceText !== undefined) {
        if (input.sourceHash === undefined || !SHA256_HEX.test(input.sourceHash)) {
          throw new NovelError('INVALID_INPUT', '捕获原文来源快照需要有效的源字节 SHA-256')
        }
        if (input.sourceName === undefined || input.sourceName.trim() === '') {
          throw new NovelError('INVALID_INPUT', '捕获原文来源快照需要来源文件名')
        }
        if (input.sourceText.length === 0) {
          throw new NovelError('INVALID_INPUT', '原文来源快照的原文不能为空')
        }
        if (input.sourceText.length > MAX_ORIGIN_TEXT_BYTES
          || Buffer.byteLength(input.sourceText, 'utf8') > MAX_ORIGIN_TEXT_BYTES) {
          throw new NovelError('INVALID_INPUT', '原文来源快照超过 64 MB 上限')
        }
        snapshot = {
          version: 1,
          sourceName: input.sourceName,
          sourceHash: input.sourceHash,
          capturedAt: at,
          chars: countWords(input.sourceText),
          textHash: hashContent(input.sourceText),
          text: input.sourceText,
        }
      }
      const stagingRoot = join(this.root, '.imports')
      const staging = join(stagingRoot, `${id}.tmp`)
      await mkdir(join(staging, 'chapters'), { recursive: true })
      try {
        const chapterIds: string[] = []
        const records: Chapter[] = []
        let wordCount = 0
        for (const [index, parsed] of input.chapters.entries()) {
          const chapterTitle = requireTitle(parsed.title, 'chapter title')
          if (chapterTitle.length > 200) {
            throw new NovelError('INVALID_INPUT', `第 ${String(index + 1)} 章标题超过 200 字`)
          }
          const chapterId = randomUUID()
          const words = countWords(parsed.content)
          chapterIds.push(chapterId)
          records.push({
            id: chapterId,
            bookId: id,
            title: chapterTitle,
            order: index + 1,
            revision: 1,
            wordCount: words,
            content: parsed.content,
            createdAt: at,
            updatedAt: at,
            ...(parsed.volume === null ? {} : { volume: parsed.volume }),
          })
          wordCount += words
        }
        for (let offset = 0; offset < records.length; offset += 32) {
          await Promise.all(records.slice(offset, offset + 32).map(async (record) => {
            await writeJson(join(staging, 'chapters', `${record.id}.json`), record)
          }))
        }
        const book: BookFile = {
          version: LIBRARY_VERSION,
          id,
          title,
          author: input.author.trim().slice(0, 100),
          description: input.description.trim().slice(0, 4000),
          status: 'writing',
          chapterIds,
          chapterCount: chapterIds.length,
          wordCount,
          createdAt: at,
          updatedAt: at,
          ...(input.sourceHash === undefined ? {} : { sourceHash: input.sourceHash }),
          ...(input.sourceName === undefined ? {} : { sourceName: input.sourceName }),
        }
        await writeJson(join(staging, 'book.json'), book)
        if (snapshot !== undefined) await writeJson(join(staging, ORIGIN_SNAPSHOT_FILE), snapshot)
        await rename(staging, join(this.root, 'books', id))
        return book
      } catch (error) {
        await rm(staging, { recursive: true, force: true }).catch((cleanupError: unknown) => {
          // Preserve the import failure; a leftover staging directory is cleaned by the next open.
          void cleanupError
        })
        throw error
      }
    })
  }

  /** Load chapter metadata, reusing the persistent index when the book is unchanged. */
  private async loadChapterMetas(book: Book): Promise<ChapterMeta[]> {
    const signature = `${book.updatedAt}\u0000${book.chapterIds.join('\u0000')}`
    const memory = this.chapterIndexCache.get(book.id)
    if (memory !== undefined && memory.signature === signature) return [...memory.metas]

    // The sync and editor can ask for the same cold index together. Share only
    // the in-flight work for this book signature. Never retain chapter prose.
    const previous = this.indexLoads.get(book.id)
    if (previous?.signature === signature) return [...await previous.pending]
    const pending = this.readChapterMetas(book, signature)
    this.indexLoads.set(book.id, { signature, pending })
    try {
      return await pending
    } finally {
      if (this.indexLoads.get(book.id)?.pending === pending) this.indexLoads.delete(book.id)
    }
  }

  private async readChapterMetas(book: Book, signature: string): Promise<ChapterMeta[]> {
    let stored: unknown | null = null
    try {
      stored = await readJson(this.chapterIndexFile(book.id))
    } catch (error) {
      // The index is a best-effort cache; a corrupt file is rebuilt from chapters.
      void error
    }
    const cached = isChapterIndex(stored) && stored.bookId === book.id
      ? new Map(stored.entries.map(entry => [entry.id, entry]))
      : new Map<string, ChapterIndexEntry>()
    if (isChapterIndex(stored) && stored.bookId === book.id
      && stored.bookUpdatedAt === book.updatedAt
      && stored.entries.length === book.chapterIds.length
      && book.chapterIds.every(id => cached.get(id)?.meta.id === id && cached.get(id)?.meta.bookId === book.id)) {
      const metas = [...cached.values()].map(entry => entry.meta).sort((left, right) => left.order - right.order)
      this.chapterIndexCache.set(book.id, { signature, metas })
      return metas
    }

    const entries: ChapterIndexEntry[] = []
    for (const chapterId of book.chapterIds) {
      const file = this.chapterFile(book.id, chapterId)
      const info = await stat(file).catch(() => null)
      if (info === null) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist in book ${book.id}`)
      }
      const previous = cached.get(chapterId)
      if (previous && previous.meta.id === chapterId && previous.meta.bookId === book.id
        && previous.ino === info.ino && previous.ctimeMs === info.ctimeMs
        && previous.mtimeMs === info.mtimeMs && previous.size === info.size) {
        entries.push(previous)
        continue
      }
      const raw = await readJson(file)
      // Listing a shelf only needs metadata. Validate the manifest shape,
      // but do not decompress any chapters until their prose is requested.
      const value = isRecord(raw) && isPacked(raw.content) ? { ...raw, content: '' } : raw
      if (!isChapter(value) || value.bookId !== book.id || value.id !== chapterId) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist in book ${book.id}`)
      }
      const { content: _content, ...meta } = value
      entries.push({ id: value.id, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, ino: info.ino, size: info.size, meta })
    }
    const metas = entries.map(entry => entry.meta).sort((left, right) => left.order - right.order)
    const index: ChapterIndexFile = {
      version: 1,
      bookId: book.id,
      bookUpdatedAt: book.updatedAt,
      entries,
    }
    try {
      await writeJson(this.chapterIndexFile(book.id), index)
    } catch (error) {
      void error
    }
    this.chapterIndexCache.set(book.id, { signature, metas })
    return metas
  }

  /**
   * List a book's chapters in book order.
   * @param bookId - book id.
   * @returns chapter metadata without prose.
   */
  async listChapters(bookId: string): Promise<ChapterMeta[]> {
    const book = await this.requireBook(bookId)
    return this.loadChapterMetas(book)
  }

  /**
   * Create the next chapter in a book.
   * @param bookId - book id.
   * @param input - chapter title.
   * @returns the created chapter.
   */
  createChapter(bookId: string, input: CreateChapterInput): Promise<Chapter> {
    return this.appendChapter(bookId, input)
  }

  private appendChapter(bookId: string, input: CreateChapterInput, backup?: BackupChapter): Promise<Chapter> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapters = await this.listChapters(bookId)
      const order = chapters.length === 0 ? 1 : Math.max(...chapters.map(chapter => chapter.order)) + 1
      const id = randomUUID()
      const at = nextTimestamp(book.updatedAt)
      const receipt = input.syncReceipt
      if (receipt !== undefined && (typeof receipt !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(receipt))) {
        throw new NovelError('INVALID_INPUT', '章节接收标记无效。')
      }
      const content = backup?.content ?? ''
      const history = backup?.revisions ?? []
      const head = history.reduce<BackupRevision | undefined>((last, row) =>
        !last || row.revision > last.revision ? row : last, undefined)
      if (head && (head.contentHash !== hashContent(content)
        || (backup?.sourceRevision !== undefined && head.revision !== backup.sourceRevision))) {
        throw new NovelError('INVALID_INPUT', '备份正文与最后一条版本记录不符，未恢复该章。')
      }
      const chapter: Chapter = {
        id,
        bookId,
        title: requireTitle(input.title, 'title'),
        order,
        ...(receipt === undefined ? {} : { syncReceipt: receipt }),
        revision: head?.revision ?? (content === '' ? 1 : 2),
        wordCount: countWords(content),
        content,
        createdAt: at,
        updatedAt: at,
      }
      if (backup) {
        await this.restoreBackupRecords(chapter, backup)
        if (!head && content !== '') {
          await this.appendRevision({
            bookId, chapterId: id, revision: chapter.revision, at, source: 'import',
            contentHash: hashContent(content), previousContentHash: hashContent(''),
          })
        }
      }
      await writeJson(this.chapterFile(bookId, id), chapter)
      book.chapterIds.push(id)
      book.wordCount += chapter.wordCount
      book.chapterCount = book.chapterIds.length
      book.updatedAt = at
      await this.saveBook(book, chapter)
      return chapter
    })
  }

  /**
   * Rename one chapter without touching prose, revisions, or order.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param title - new chapter title.
   * @returns the updated chapter.
   */
  async renameChapter(bookId: string, chapterId: string, title: string): Promise<Chapter> {
    const nextTitle = requireTitle(title, 'title')
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.requireChapter(bookId, chapterId)
      if (chapter.title === nextTitle) return chapter
      const at = nextTimestamp(book.updatedAt, chapter.updatedAt)
      const next: Chapter = { ...chapter, title: nextTitle, updatedAt: at }
      await writeJson(this.chapterFile(bookId, chapterId), preserveLayout(next, chapter))
      book.updatedAt = at
      await this.saveBook(book, next)
      return next
    })
  }

  /**
   * Move one chapter one place up or down by swapping its order with a neighbour.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param offset - -1 to move up, 1 to move down.
   * @returns the moved chapter.
   */
  async moveChapter(bookId: string, chapterId: string, offset: number): Promise<Chapter> {
    if (!Number.isInteger(offset) || (offset !== -1 && offset !== 1)) {
      throw new NovelError('INVALID_INPUT', '章节移动方向必须是上移或下移')
    }
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapters = await this.listChapters(bookId)
      const index = chapters.findIndex(chapter => chapter.id === chapterId)
      if (index < 0) throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist`)
      const target = index + offset
      if (target < 0 || target >= chapters.length) return this.requireChapter(bookId, chapterId)
      const neighbourMeta = chapters[target]
      if (neighbourMeta === undefined) return this.requireChapter(bookId, chapterId)
      const current = await this.requireChapter(bookId, chapterId)
      const neighbour = await this.requireChapter(bookId, neighbourMeta.id)
      const at = nextTimestamp(book.updatedAt, current.updatedAt, neighbour.updatedAt)
      const moved: Chapter = { ...current, order: neighbour.order, updatedAt: at }
      const shifted: Chapter = { ...neighbour, order: current.order, updatedAt: at }
      await writeJson(this.chapterFile(bookId, moved.id), preserveLayout(moved, current))
      await writeJson(this.chapterFile(bookId, shifted.id), preserveLayout(shifted, neighbour))
      book.updatedAt = at
      await this.saveBook(book, moved, shifted)
      return moved
    })
  }

  /**
   * Move one chapter and its revisions, snapshots, drafts, comments, reviews,
   * decisions, and per-chapter context into the book's trash. The book is
   * updated first, so a crash never leaves a chapter listed without its files.
   * Trashed chapters beyond the requested retention are removed.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param options - how many trash entries to keep, 1–50; defaults to 10.
   * @returns true when the chapter was removed.
   */
  async deleteChapter(
    bookId: string,
    chapterId: string,
    options: DeleteChapterOptions = {},
  ): Promise<boolean> {
    const keepTrash = options.keepTrash ?? MAX_CHAPTER_TRASH
    if (!Number.isInteger(keepTrash) || keepTrash < 1 || keepTrash > MAX_TRASH_KEEP) {
      throw new NovelError('INVALID_INPUT', `回收站保留条数需为 1–${String(MAX_TRASH_KEEP)} 的整数`)
    }
    const maxTrashAgeDays = options.maxTrashAgeDays ?? 0
    if (!Number.isInteger(maxTrashAgeDays) || maxTrashAgeDays < 0 || maxTrashAgeDays > MAX_TRASH_AGE_DAYS) {
      throw new NovelError('INVALID_INPUT', `回收站保留天数需为 0–${String(MAX_TRASH_AGE_DAYS)} 的整数`)
    }
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.requireChapter(bookId, chapterId)
      const at = nextTimestamp(book.updatedAt)
      const chapterIds = book.chapterIds.filter(id => id !== chapterId)
      const nextBook: BookFile = {
        ...book,
        chapterIds,
        chapterCount: chapterIds.length,
        wordCount: Math.max(0, book.wordCount - chapter.wordCount),
        updatedAt: at,
      }
      await this.saveBook(nextBook, chapter)

      const trash = this.trashDir(bookId, chapterId)
      await rm(trash, { recursive: true, force: true })
      await mkdir(join(trash, 'drafts'), { recursive: true })
      const entry: ChapterTrashEntry = {
        version: 1,
        bookId,
        chapterId,
        title: chapter.title,
        order: chapter.order,
        wordCount: chapter.wordCount,
        revision: chapter.revision,
        deletedAt: at,
      }
      await writeJson(join(trash, 'entry.json'), entry)
      await rename(this.chapterFile(bookId, chapterId), join(trash, 'chapter.json'))
      const revisionFile = this.revisionFile(bookId, chapterId)
      if (await this.exists(revisionFile)) await rename(revisionFile, join(trash, 'revisions.jsonl'))
      const snapshots = this.snapshotsDir(bookId, chapterId)
      if (await this.exists(snapshots)) await rename(snapshots, join(trash, 'snapshots'))
      for (const draft of await this.readDraftFiles(bookId, chapterId)) {
        const file = this.draftFile(bookId, draft.id)
        if (await this.exists(file)) await rename(file, join(trash, 'drafts', `${draft.id}.json`))
        await rm(file + '.ranges', { force: true }).catch(() => undefined)
      }
      await writeJson(join(trash, 'sidecar.json'), await this.collectChapterSidecar(bookId, chapterId))
      await this.pruneChapterEntries(this.commentsFile(bookId), chapterId)
      await this.pruneChapterEntries(this.reviewsFile(bookId), chapterId)
      await this.pruneChapterEntries(this.decisionsFile(bookId), chapterId)
      const overrides = await readJson(this.contextOverridesFile(bookId))
      if (isRecord(overrides) && chapterId in overrides) {
        const remainingOverrides = Object.fromEntries(
          Object.entries(overrides).filter(([id]) => id !== chapterId),
        )
        await writeJson(this.contextOverridesFile(bookId), remainingOverrides)
      }
      await this.pruneChapterTrash(bookId, keepTrash, maxTrashAgeDays)
      return true
    })
  }

  /**
   * Remove expired trashed chapters, then the oldest beyond the retained count.
   * @param bookId - book id.
   * @param keep - how many of the newest trash entries to keep.
   * @param maxAgeDays - remove entries deleted more than this many days ago; 0 keeps every entry by age.
   * @returns how many trash entries were removed.
   */
  private async pruneChapterTrash(bookId: string, keep: number, maxAgeDays = 0): Promise<number> {
    const dir = join(this.bookDir(bookId), '.trash')
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return 0
      throw error
    }
    const entries: Array<{ name: string; deletedAt: string }> = []
    for (const name of names) {
      if (!SAFE_ID.test(name)) continue
      const value = await readJson(join(dir, name, 'entry.json')).catch(() => null)
      if (isChapterTrashEntry(value)) entries.push({ name, deletedAt: value.deletedAt })
    }
    entries.sort((left, right) => right.deletedAt.localeCompare(left.deletedAt)
      || right.name.localeCompare(left.name))
    const cutoff = maxAgeDays > 0 ? new Date(Date.now() - maxAgeDays * 86_400_000).toISOString() : null
    let removed = 0
    if (cutoff !== null) {
      for (const entry of entries) {
        if (entry.deletedAt >= cutoff) continue
        await rm(join(dir, entry.name), { recursive: true, force: true })
        removed += 1
      }
    }
    const survivors = cutoff === null ? entries : entries.filter(entry => entry.deletedAt >= cutoff)
    for (const entry of survivors.slice(keep)) {
      await rm(join(dir, entry.name), { recursive: true, force: true })
      removed += 1
    }
    return removed
  }

  /**
   * List the chapters kept in a book's trash, newest deletion first.
   * @param bookId - book id.
   * @returns trashed chapter entries without prose.
   */
  async listChapterTrash(bookId: string): Promise<ChapterTrashEntry[]> {
    await this.requireBook(bookId)
    const dir = join(this.bookDir(bookId), '.trash')
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    const trash: ChapterTrashEntry[] = []
    for (const name of names) {
      if (!SAFE_ID.test(name)) continue
      const value = await readJson(join(dir, name, 'entry.json')).catch(() => null)
      if (isChapterTrashEntry(value) && value.bookId === bookId && value.chapterId === name) trash.push(value)
    }
    trash.sort((left, right) => right.deletedAt.localeCompare(left.deletedAt))
    return trash
  }

  /**
   * Read the prose of one trashed chapter without restoring it.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the chapter as it was when deleted.
   * @throws `NovelNotFoundError` when the trash entry or its prose is missing or corrupt.
   */
  async readChapterTrash(bookId: string, chapterId: string): Promise<Chapter> {
    await this.requireBook(bookId)
    const trash = this.trashDir(bookId, chapterId)
    const entry = await readJson(join(trash, 'entry.json')).catch(() => null)
    if (!isChapterTrashEntry(entry) || entry.bookId !== bookId || entry.chapterId !== chapterId) {
      throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} is not in the trash of book ${bookId}`)
    }
    const stored = await expandProse(await readJson(join(trash, 'chapter.json')).catch(() => null), join(trash, 'snapshots'))
    if (!isChapter(stored) || stored.bookId !== bookId || stored.id !== chapterId) {
      throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} has no readable prose in the trash`)
    }
    return stored
  }

  /**
   * Restore a trashed chapter with its prose, history, snapshots, drafts, and sidecar records.
   *
   * The chapter returns at the end of the book's chapter list and keeps its
   * original order number; if another chapter now holds that number, the
   * restored chapter sorts after it.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the restored chapter with a fresh updatedAt.
   * @throws `NovelNotFoundError` when the trash entry or its prose is missing or corrupt.
   * @throws `NovelError` when the chapter is still in the book.
   */
  async restoreChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      if (book.chapterIds.includes(chapterId)) {
        throw new NovelError('INVALID_INPUT', '这一章还在作品里，无法从回收站恢复')
      }
      const trash = this.trashDir(bookId, chapterId)
      const entry = await readJson(join(trash, 'entry.json')).catch(() => null)
      if (!isChapterTrashEntry(entry) || entry.bookId !== bookId || entry.chapterId !== chapterId) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} is not in the trash of book ${bookId}`)
      }
      const stored = await expandProse(await readJson(join(trash, 'chapter.json')).catch(() => null), join(trash, 'snapshots'))
      if (!isChapter(stored) || stored.bookId !== bookId || stored.id !== chapterId) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} has no readable prose in the trash`)
      }
      const at = nextTimestamp(book.updatedAt)
      const restored: Chapter = { ...stored, updatedAt: at }
      await writeJson(this.chapterFile(bookId, chapterId), preserveLayout(restored, stored))
      const revisionFile = join(trash, 'revisions.jsonl')
      if (await this.exists(revisionFile)) await rename(revisionFile, this.revisionFile(bookId, chapterId))
      const snapshots = join(trash, 'snapshots')
      if (await this.exists(snapshots)) await rename(snapshots, this.snapshotsDir(bookId, chapterId))
      const drafts = join(trash, 'drafts')
      if (await this.exists(drafts)) {
        const draftsDir = join(this.bookDir(bookId), 'drafts')
        await mkdir(draftsDir, { recursive: true })
        for (const name of await readdir(drafts)) {
          if (!name.endsWith('.json')) continue
          await rename(join(drafts, name), join(draftsDir, name))
        }
      }
      await this.restoreChapterSidecar(bookId, chapterId, trash)
      book.chapterIds.push(chapterId)
      book.chapterCount = book.chapterIds.length
      book.wordCount += restored.wordCount
      book.updatedAt = at
      await this.saveBook(book, restored)
      await rm(trash, { recursive: true, force: true })
      return restored
    })
  }

  /**
   * Permanently remove one chapter from the trash.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns true when a trashed chapter was removed.
   */
  async purgeChapter(bookId: string, chapterId: string): Promise<boolean> {
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const trash = this.trashDir(bookId, chapterId)
      if (!(await this.exists(trash))) return false
      await rm(trash, { recursive: true, force: true })
      return true
    })
  }

  /**
   * Permanently remove every trashed chapter of one book.
   * @param bookId - book id.
   * @returns how many trash entries were removed.
   */
  async purgeChapterTrash(bookId: string): Promise<number> {
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const dir = join(this.bookDir(bookId), '.trash')
      let names: string[]
      try {
        names = await readdir(dir)
      } catch (error) {
        if (isRecord(error) && error.code === 'ENOENT') return 0
        throw error
      }
      let removed = 0
      for (const name of names) {
        if (!SAFE_ID.test(name)) continue
        await rm(join(dir, name), { recursive: true, force: true })
        removed += 1
      }
      return removed
    })
  }

  /**
   * Restore every trashed chapter of one book, oldest deletion first.
   * Each chapter is restored by {@link restoreChapter}, so their records and
   * order numbers return as in a single restore.
   * @param bookId - book id.
   * @returns how many chapters were restored.
   */
  async restoreChapterTrash(bookId: string): Promise<number> {
    await this.requireBook(bookId)
    const entries = await this.listChapterTrash(bookId)
    let restored = 0
    for (const entry of [...entries].reverse()) {
      await this.restoreChapter(bookId, entry.chapterId)
      restored += 1
    }
    return restored
  }

  /** Copy one chapter's sidecar records before deletion prunes them. */
  private async collectChapterSidecar(bookId: string, chapterId: string): Promise<ChapterTrashSidecar> {
    const pick = async (file: string): Promise<unknown[]> => {
      const value = await readJson(file)
      return Array.isArray(value)
        ? value.filter(item => isRecord(item) && item.chapterId === chapterId)
        : []
    }
    const overrides = await readJson(this.contextOverridesFile(bookId))
    return {
      version: 1,
      comments: await pick(this.commentsFile(bookId)),
      reviews: await pick(this.reviewsFile(bookId)),
      decisions: await pick(this.decisionsFile(bookId)),
      contextOverride: isRecord(overrides) && chapterId in overrides ? overrides[chapterId] : null,
    }
  }

  /** Append a trashed chapter's sidecar records back into their book files. */
  private async restoreChapterSidecar(bookId: string, chapterId: string, trash: string): Promise<void> {
    const stored = await readJson(join(trash, 'sidecar.json')).catch(() => null)
    if (!isChapterTrashSidecar(stored)) return
    const merge = async (file: string, restored: readonly unknown[]): Promise<void> => {
      if (restored.length === 0) return
      const value = await readJson(file)
      const current = Array.isArray(value) ? value : []
      const known = new Set(current.filter(isRecord).map(item => item.id))
      const appended = restored.filter(item => !(isRecord(item) && known.has(item.id)))
      if (appended.length > 0) await writeJson(file, [...current, ...appended])
    }
    await merge(this.commentsFile(bookId), stored.comments)
    await merge(this.reviewsFile(bookId), stored.reviews)
    await merge(this.decisionsFile(bookId), stored.decisions)
    if (stored.contextOverride !== null) {
      const overrides = await readJson(this.contextOverridesFile(bookId))
      const current = isRecord(overrides) ? overrides : {}
      if (!(chapterId in current)) {
        await writeJson(this.contextOverridesFile(bookId), { ...current, [chapterId]: stored.contextOverride })
      }
    }
  }

  /**
   * Remove every array entry that belongs to one chapter.
   * @param file - sidecar JSON file holding an array.
   * @param chapterId - chapter id to drop.
   */
  private async pruneChapterEntries(file: string, chapterId: string): Promise<void> {
    const value = await readJson(file)
    if (!Array.isArray(value)) return
    const kept = value.filter(item => !(isRecord(item) && item.chapterId === chapterId))
    if (kept.length !== value.length) await writeJson(file, kept)
  }

  /**
   * Read-only page, independent of the editable head, history and conversion cache.
   * The extra context gives adjacent pages identical UTF-16/grapheme cuts.
   */
  async readChapterPage(bookId: string, chapterId: string, revision: number, page: number) {
    assertSafeId(chapterId, 'chapterId')
    const { tag: _, ...pageData } = await this.inspectPage(bookId, chapterId, revision, page, 0)
    return pageData
  }

  /** A preview is never a writable Chapter. History uses the same bounded reader.
   * history=0 selects the current chapter, otherwise pin both head and old version. */
  async inspectPage(bookId: string, chapterId: string, revision: number, page: number, history: number) {
    assertSafeId(chapterId, 'chapterId')
    const width = pageWidth
    const edge = pageEdge
    if (!Number.isSafeInteger(history) || history < 0 || history >= revision) throw damaged()
    if (!Number.isSafeInteger(page) || page < -1 || !Number.isSafeInteger(revision)) throw damaged()
    return this.withPublishedBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const raw = book.chapterIds.includes(chapterId) ? await readJson(this.chapterFile(bookId, chapterId)) : null
      if (!isRecord(raw) || !isChapter({ ...raw, content: '' }) || raw.bookId !== bookId || raw.id !== chapterId) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', 'Chapter missing from selected book')
      }
      if (raw.revision !== revision) throw new NovelConflictError('Chapter changed during preview', Number(raw.revision))
      let data = raw.content
      if (history) {
        const records = await this.readRevisionRecords(bookId, chapterId)
        const expected = records.find(item => item.revision === history)?.contentHash
        const following = records.find(item => item.revision === history + 1)?.previousContentHash
        let snapshot = await readJson(this.snapshotFile(bookId, chapterId, history))
        let version = history
        if (snapshot == null) {
          version++
          snapshot = await readJson(this.authorSnapshotFile(bookId, chapterId, version))
        }
        if (!isRecord(snapshot) || !isRevisionSnapshot({ ...snapshot, content: '' }) ||
            snapshot.bookId !== bookId || snapshot.chapterId !== chapterId || snapshot.revision !== version ||
            (following ?? expected) !== snapshot.contentHash) throw damaged()
        data = snapshot.content
        if (typeof data === 'string' && hashContent(data) !== snapshot.contentHash) throw damaged()
      }
      if (typeof data !== 'string' && !isPacked(data)) throw damaged()
      const total = data.length
      const last = Math.max(0, Math.ceil(total / width) - 1)
      const index = page === -1 ? last : page
      if (index > last) throw damaged()
      const from = Math.max(0, index * width - edge)
      const until = Math.min(total, (index + 1) * width + edge)
      let window = ''
      if (typeof data === 'string') window = data.slice(from, until)
      else {
        let pos = 0
        for (const piece of data.pieces) {
          if (pos >= until) break
          if (pos + piece.size > from) {
            const file = join(this.snapshotsDir(bookId, chapterId), 'blocks', piece.hash)
            const text = await pieceCopy(file + '.a', piece) ?? await pieceCopy(file + '.b', piece)
            if (text === undefined) throw damaged()
            window += text.slice(Math.max(0, from - pos), until - pos)
          }
          pos += piece.size
        }
      }
      const start = pageCut(window, from, total, index * width)
      const end = pageCut(window, from, total, (index + 1) * width)
      const tag = history ? '' : typeof data === 'string' ? pieceHash(data) : data.hash
      return { bookId, chapterId, revision, index, last, start, end, total, tag, text: window.slice(start - from, end - from) }
    })
  }

  /**
   * Read one chapter with prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the chapter.
   */
  async readChapter(bookId: string, chapterId: string): Promise<Chapter> {
    const chapter = await this.inspectChapter(bookId, chapterId)
    this.offerConversion(chapter)
    const packed = layouts.get(chapter)
    const stamps = packed && openedPieces.get(packed)
    if (packed && stamps) {
      this.rememberEdit({ file: this.chapterFile(bookId, chapterId), revision: chapter.revision,
        packed, text: chapter.content, stamps })
    } else {
      this.editHead = undefined
      clearTimeout(this.piecesUntil)
    }
    return chapter
  }

  private async requirePublishedBook(bookId: string): Promise<void> {
    const absent = Symbol('absent journal')
    if (await readJson(this.journalFile(bookId), absent) !== absent) {
      throw new NovelError('INVALID_INPUT', 'Resolve the pending chapter write before reviewing drafts or the manuscript')
    }
  }

  /** A preview must not repair or export an interrupted publish. */
  private withPublishedBook<T>(bookId: string, read: () => Promise<T>): Promise<T> {
    return mutexFor(this.root).run(async () => {
      await this.requirePublishedBook(bookId)
      return read()
    })
  }

  /** Serial entry for existing-book mutations. Settle before reading the state used by the next writer. */
  private withSettledBook<T>(bookId: string, action: () => Promise<T>): Promise<T> {
    return mutexFor(this.root).run(async () => {
      await this.recoverJournal(bookId)
      return action()
    })
  }

  /**
   * Wait for queued writes and finish any durable commit before checking an uncertain receipt.
   * Recovery failure rejects the check and leaves the journal available for retry.
   * @param bookId - book owning the journal.
   * @param chapterId - original editor target.
   * @returns the revision and prose read inside the same writer lock.
   */
  async settleChapter(bookId: string, chapterId: string): Promise<Chapter> {
    assertSafeId(chapterId, 'chapterId')
    return this.withSettledBook(bookId, () => this.requireChapter(bookId, chapterId))
  }

  /** Corpus and match-cache signature for one book; any book or chapter change bumps it. */
  private corpusSignature(book: Book): string {
    return `${book.updatedAt}\u0000${book.chapterIds.join('\u0000')}`
  }

  /** Load chapter prose for search, reusing the persistent corpus when the book is unchanged. */
  private async loadSearchEntries(book: Book): Promise<SearchCorpusEntry[]> {
    const signature = this.corpusSignature(book)
    const memory = this.searchCorpusCache.get(book.id)
    if (memory !== undefined && memory.signature === signature) return [...memory.entries.values()]

    let stored: unknown | null = null
    try {
      stored = await readJson(this.searchCorpusFile(book.id))
    } catch (error) {
      // The corpus is a best-effort cache; a corrupt file is rebuilt from chapters.
      void error
    }
    const cached = new Map<string, SearchCorpusEntry>()
    if (isSearchCorpus(stored) && stored.bookId === book.id) {
      for (const entry of stored.entries) {
        cached.set(entry.id, { ...entry, lower: entry.content.toLocaleLowerCase() })
      }
      if (stored.bookUpdatedAt === book.updatedAt
        && stored.entries.length === book.chapterIds.length
        && book.chapterIds.every(id => cached.has(id))) {
        this.searchCorpusCache.set(book.id, { signature, entries: cached })
        return [...cached.values()]
      }
    }

    const entries: SearchCorpusEntry[] = []
    for (const chapterId of book.chapterIds) {
      const file = this.chapterFile(book.id, chapterId)
      const info = await stat(file).catch(() => null)
      if (info === null) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist in book ${book.id}`)
      }
      const previous = cached.get(chapterId)
      if (previous !== undefined && previous.mtimeMs === info.mtimeMs && previous.size === info.size) {
        entries.push(previous)
        continue
      }
      const value = await expandProse(await readJson(file), this.snapshotsDir(book.id, chapterId))
      if (!isChapter(value) || value.bookId !== book.id) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist in book ${book.id}`)
      }
      const { content, ...meta } = value
      entries.push({
        id: value.id,
        mtimeMs: info.mtimeMs,
        size: info.size,
        meta,
        content,
        lower: content.toLocaleLowerCase(),
      })
    }
    const corpus: SearchCorpusFile = {
      version: 2,
      bookId: book.id,
      bookUpdatedAt: book.updatedAt,
      entries: entries.map(({ lower: _lower, ...entry }) => entry),
    }
    try {
      await writeJson(this.searchCorpusFile(book.id), corpus)
    } catch (error) {
      void error
    }
    this.searchCorpusCache.set(book.id, { signature, entries: new Map(entries.map(entry => [entry.id, entry])) })
    return entries
  }

  /**
   * Scan one book's cached prose once for a literal query.
   * @param entries - cached chapter entries in book order.
   * @param needle - non-empty trimmed query.
   * @param limit - maximum hits to collect.
   * @param skip - number of matches to skip before collecting.
   * @returns the collected hits, total match count, and whether matches remain.
   */
  private scanSearch(
    entries: readonly Pick<SearchCorpusEntry, "id" | "meta" | "content" | "lower">[],
    needle: string,
    limit: number,
    skip: number,
  ): BookSearchResult {
    const lower = needle.toLocaleLowerCase()
    const hits: BookSearchHit[] = []
    let total = 0
    for (let batchOffset = 0; batchOffset < entries.length; batchOffset += 32) {
      const batch = entries.slice(batchOffset, batchOffset + 32)
      for (const entry of batch) {
        const meta = entry.meta
        // Case folding can expand earlier characters and shift the saved offset.
        const literal = entry.lower.length !== entry.content.length || lower.length !== needle.length
          ? new RegExp(needle.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'giu') : null
        let from = 0
        while (true) {
          const found = literal ? literal.exec(entry.content)?.index ?? -1 : entry.lower.indexOf(lower, from)
          if (found < 0) break
          total += 1
          if (total > skip && hits.length < limit) {
            const start = Math.max(0, found - 40)
            const end = Math.min(entry.content.length, found + needle.length + 80)
            hits.push({
              chapterId: entry.id,
              chapterTitle: meta.title,
              order: meta.order,
              offset: found,
              snippet: entry.content.slice(start, end).replace(/\s+/gu, ' ').trim(),
            })
          }
          from = found + Math.max(needle.length, 1)
        }
      }
    }
    return { query: needle, hits, total, truncated: skip + hits.length < total }
  }

  /** Scan large books in chapter order without retaining or persisting a second copy. */
  private async searchProse(book: Book, needle: string, limit: number, skip: number): Promise<BookSearchResult> {
    const memory = this.searchCorpusCache.get(book.id)
    if (memory?.signature === this.corpusSignature(book)) {
      return this.scanSearch([...memory.entries.values()].sort((a, b) => a.meta.order - b.meta.order), needle, limit, skip)
    }
    // Byte sizes also cover punctuation and short lines omitted by word counts.
    const bound = 8 * 1024 * 1024
    const previous = await stat(this.searchCorpusFile(book.id)).catch(() => null)
    let bytes = 0
    let large = (previous?.size ?? 0) > bound || book.chapterIds.length > 256
    for (let i = 0; i < book.chapterIds.length && !large; i += 16) {
      const sizes = await Promise.all(book.chapterIds.slice(i, i + 16).map(async id =>
        (await this.exists(join(this.snapshotsDir(book.id, id), 'blocks')))
          ? bound + 1 : (await stat(this.chapterFile(book.id, id)).catch(() => null))?.size ?? bound + 1))
      for (const size of sizes) {
        bytes += size
        if (size >= 1_000_000 || bytes > bound) large = true
      }
    }
    if (!large) {
      const entries = await this.loadSearchEntries(book)
      return this.scanSearch(entries.sort((a, b) => a.meta.order - b.meta.order), needle, limit, skip)
    }
    this.searchCorpusCache.delete(book.id)
    let total = 0
    const hits: BookSearchHit[] = []
    for (const meta of await this.loadChapterMetas(book)) {
      const { content } = await this.requireChapter(book.id, meta.id)
      const entry = { id: meta.id, meta, content, lower: content.toLocaleLowerCase() }
      const page = this.scanSearch([entry], needle, limit - hits.length, Math.max(0, skip - total))
      for (const hit of page.hits) hits.push(hit)
      total += page.total
    }
    return { query: needle, hits, total, truncated: skip + hits.length < total }
  }

  /**
   * Search one page of a book's prose.
   * @param bookId - book id.
   * @param query - non-empty literal search text.
   * @param limit - maximum hits returned; defaults to 50 and is clamped to 1-200.
   * @param offset - number of matches to skip before the returned page; defaults to 0.
   * @returns one page of matches, the total non-overlapping match count, and whether later matches remain.
   */
  async searchBook(bookId: string, query: string, limit = 50, offset = 0): Promise<BookSearchResult> {
    const needle = query.trim()
    if (needle === '') throw new NovelError('INVALID_INPUT', '搜索词不能为空')
    const capped = Math.min(Math.max(Math.trunc(limit), 1), 200)
    const skip = Math.max(0, Math.trunc(offset))
    const book = await this.requireBook(bookId)
    return this.searchProse(book, needle, capped, skip)
  }

  /**
   * Scan the whole book once and collect every match up to a cap.
   * @param bookId - book id.
   * @param query - non-empty literal search text.
   * @param maxHits - maximum hits collected; defaults to 50,000 and is clamped to 1-100,000.
   * @returns every collected match, the total count, and whether the cap cut results off.
   */
  async searchBookAll(bookId: string, query: string, maxHits = 50_000): Promise<BookSearchResult> {
    const needle = query.trim()
    if (needle === '') throw new NovelError('INVALID_INPUT', '搜索词不能为空')
    const capped = Math.min(Math.max(Math.trunc(maxHits), 1), 100_000)
    const book = await this.requireBook(bookId)
    return this.searchProse(book, needle, capped, 0)
  }


  /**
   * Commit prose for an existing revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - prose, expected revision and source.
   * @returns the new chapter revision.
   */
  async writeChapter(bookId: string, chapterId: string, input: WriteChapterInput): Promise<Chapter> {
    if (typeof input.content !== 'string') throw damaged()
    return this.writeProse(bookId, chapterId, input)
  }

  /** Submit bounded changes against an exact author baseline. */
  async writeChapterEdit(bookId: string, chapterId: string, input: AuthorEdit): Promise<Chapter> {
    if (!Array.isArray(input.blocks) || !Array.isArray(input.changes) ||
        input.blocks.length > MAX_PIECES || input.changes.length > 64) throw damaged()
    const edit = { size: input.size, blocks: [...input.blocks], baseRevision: input.baseRevision,
      changes: input.changes.map(({ start, end, text }) => ({ start, end, text })) }
    return this.writeProse(bookId, chapterId, { source: 'author', baseRevision: edit.baseRevision, edit })
  }

  /** Save one verified page through the regular author journal and undo path. */
  async writeChapterPage(bookId: string, chapterId: string, input: PageEdit) {
    const page = { ...input }
    assertSafeId(chapterId, 'chapterId')
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      if (!book.chapterIds.includes(chapterId)) throw damaged()
      const file = this.chapterFile(bookId, chapterId)
      const plan = this.conversion
      if (plan?.file === file && plan.revision === page.baseRevision) plan.start?.()
      const raw = await readJson(file)
      // Reuse only this lock's fresh disk image. A page preview is never a
      // save baseline. Fragmented manifests still use the rebalancing path.
      if (!isRecord(raw) || !isPacked(raw.content) || raw.content.pieces.length > MAX_PIECES - 6) {
        this.rememberPage()
        const saved = await this.writeProse(bookId, chapterId,
          { source: 'author', baseRevision: page.baseRevision, page }, { book, raw })
        const { content, ...chapter } = saved
        return { chapter, start: page.start, text: content.slice(page.start, page.start + page.text.length) }
      }
      const { content, ...metadata } = raw
      const head = { ...metadata, content: '' }
      if (!isChapter(head) || head.bookId !== bookId || head.id !== chapterId) throw damaged()
      if (head.revision !== page.baseRevision) throw new NovelConflictError('Reopen this page', head.revision)
      const dir = this.snapshotsDir(bookId, chapterId)
      const previous = this.pagePrefix
      this.rememberPage()
      this.editHead = undefined
      const change = await rewriteSection(dir, file, content, page, this.editorBlocks, previous)
      const revision = head.revision + 1
      const at = nextTimestamp(book.updatedAt, head.updatedAt)
      const { content: _, ...meta } = head
      const chapter = { ...meta, revision, updatedAt: at, wordCount: change.after.words }
      const record: RevisionRecord = { bookId, chapterId, revision, at, source: 'author',
        previousContentHash: change.before.digest, contentHash: change.after.digest }
      const nextBook = { ...book, updatedAt: at, wordCount: Math.max(0, book.wordCount - head.wordCount + chapter.wordCount) }
      const published = { ...chapter, content: change.packed }
      await writeJson(this.authorSnapshotFile(bookId, chapterId, revision), {
        version: 1, bookId, chapterId, revision, at, content, contentHash: change.before.digest,
      }, true)
      await writeJson(this.journalFile(bookId), { version: 3, chapter: published, book: nextBook, revision: record }, true)
      try {
        await this.publishProse(nextBook, record, published, false)
      } catch (failure) {
        const result = await this.recoverJournal(bookId).catch(() => undefined)
        if (result?.revision !== revision || result.id !== chapterId || pieceHash(result.content) !== change.packed.hash) throw failure
      }
      if (change.cache) this.rememberPage({ ...change.cache, layout: change.packed, revision })
      return { chapter, start: page.start, text: change.echo }
    })
  }

  private async writeProse(bookId: string, chapterId: string,
    input: WriteChapterInput | { source: 'author'; baseRevision: number; edit: AuthorEdit }
      | { source: 'author'; baseRevision: number; page: PageEdit },
    locked?: { book: BookFile; raw: unknown }): Promise<Chapter> {
    // Capture primitives before waiting for the lock. The caller may reuse a
    // pending autosave request while compression or journal publication runs.
    const { source, baseRevision } = input
    const full = 'content' in input ? input.content : undefined
    const page = 'page' in input && !('content' in input) ? input.page : undefined
    const edits = 'edit' in input && !('content' in input) ? input.edit : undefined
    const save = async () => {
      const book = locked?.book ?? await this.requireBook(bookId)
      const plan = this.conversion
      if (source === 'author' && plan?.file === this.chapterFile(bookId, chapterId) && plan.revision === baseRevision) {
        // Overlap an immediate save with the mandatory disk read. Never wait
        // for speculation, nor substitute the opened DTO for the on-disk base.
        plan.start?.()
      }
      const head = source === 'author' ? this.editHead : undefined
      this.editHead = undefined
      let chapter: Chapter
      try {
        chapter = await this.readBookChapter(book, chapterId, head, source === 'author', locked)
      } finally {
        if (this.conversion === plan) this.stopConversion()
      }
      const reused = head && layouts.get(chapter) === head.packed ? head : undefined
      if (baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Chapter ${chapterId} is at revision ${chapter.revision}; re-read before writing`,
          chapter.revision,
        )
      }
      const requested = page ? replacePage(chapter.content, page) : edits ? applyAuthorEdit(chapter.content, edits) : full
      if (typeof requested !== 'string') throw damaged()
      if (source === 'author' && requested !== chapter.content) {
        const revision = chapter.revision + 1
        const snapshot: RevisionSnapshot = {
          version: 1,
          bookId,
          chapterId: chapter.id,
          revision,
          content: chapter.content,
          contentHash: reused?.digest ?? hashContent(chapter.content),
          at: now(),
        }
        const file = this.authorSnapshotFile(bookId, chapter.id, revision)
        await mkdir(dirname(file), { recursive: true })
        // Compact recovery relies on this independent durable previous version.
        const compact = chapter.content.length >= 262144 && requested.length >= 262144
        const packed = layouts.get(chapter)
        if (packed || (chapter.content.length >= PACK_AT && requested.length >= PACK_AT)) {
          const prepared = plan?.file === this.chapterFile(bookId, chapterId) && plan.revision === chapter.revision
            ? plan.encoded : undefined
          const content = packed ?? await persistProse(dirname(file), chapter.content, undefined, undefined,
            prepared, page ? this.editorBlocks : undefined)
          layouts.set(chapter, content)
          await writeJson(file, { ...snapshot, content }, true)
        } else {
          await writeJson(file, snapshot, compact)
        }
        return this.commit(book, chapter, requested, source, { authorBase: snapshot, reused, pageEdit: !!page })
      }
      return this.commit(book, chapter, requested, source)
    }
    return locked ? save() : this.withSettledBook(bookId, save)
  }

  /** Commit prose and every derived record through one journaled, forward-recoverable write.
   *
   * The journal is written first with the next chapter, revision record, book
   * statistics and (for a draft application) the applied draft. Each target is
   * then replaced in order; a failure during that sequence calls recovery once.
   * If the process dies, `NovelLibrary.open` replays any surviving journal:
   * chapter and draft files are replaced atomically, the revision is appended
   * only when its revision number is absent, and book statistics are restored.
   * Recovery is idempotent and the journal is removed only after every target
   * is durable. A failed recovery leaves the journal for the next open/retry.
   */
  private async commit(
    book: BookFile,
    chapter: Chapter,
    content: string,
    source: RevisionSource,
    options: {
      draft?: DraftFile
      authorBase?: RevisionSnapshot
      pageEdit?: boolean
      reused?: EditHead | undefined
      snapshot?: RevisionSnapshot
      undo?: {
        undoneRevision?: number
        restoredRevision: number
        undoneDraftId?: string
        undoneCount?: number
        undoneDraftIds?: string[]
        redoRevisions?: number[]
      }
    } = {},
  ): Promise<Chapter> {
    const at = nextTimestamp(book.updatedAt, chapter.updatedAt)
    const previousWordCount = chapter.wordCount
    const layout = layouts.get(chapter)
    const packed = layout && await persistProse(this.snapshotsDir(book.id, chapter.id), content, layout, chapter.content,
      undefined, options.pageEdit ? this.editorBlocks : undefined)
    const revision = chapter.revision + 1
    const next: Chapter = {
      ...chapter,
      content,
      revision,
      wordCount: packed ? packedWordCount(content, packed) : countWords(content),
      updatedAt: at,
    }
    const record: RevisionRecord = {
      bookId: book.id,
      chapterId: chapter.id,
      revision,
      contentHash: hashContent(content),
      previousContentHash: options.authorBase?.contentHash ?? hashContent(chapter.content),
      at,
      source,
      ...(options.draft === undefined ? {} : { draftId: options.draft.id }),
      ...(options.undo === undefined ? {} : {
        ...(options.undo.undoneRevision === undefined ? {} : { undoneRevision: options.undo.undoneRevision }),
        restoredRevision: options.undo.restoredRevision,
        ...(options.undo.undoneDraftId === undefined ? {} : { undoneDraftId: options.undo.undoneDraftId }),
        ...(options.undo.undoneCount === undefined ? {} : { undoneCount: options.undo.undoneCount }),
        ...(options.undo.undoneDraftIds === undefined ? {} : { undoneDraftIds: options.undo.undoneDraftIds }),
        ...(options.undo.redoRevisions === undefined ? {} : { redoRevisions: options.undo.redoRevisions }),
      }),
    }
    const nextBook: BookFile = {
      ...book,
      wordCount: Math.max(0, book.wordCount - previousWordCount + next.wordCount),
      updatedAt: at,
    }
    const journal: CommitJournal = {
      version: 1,
      chapter: next,
      revision: record,
      book: nextBook,
      ...(options.draft === undefined ? {} : { draft: options.draft }),
      ...(options.snapshot === undefined ? {} : { snapshot: options.snapshot }),
    }
    if (layout && packed) {
      layouts.set(next, packed)
      if (options.snapshot && options.snapshot.content === chapter.content) layouts.set(options.snapshot, layout)
    }
    let pending: unknown = journal
    if (layout) {
      pending = {
        ...journal, version: 3, chapter: preserveLayout(next, next),
        ...(options.snapshot ? { snapshot: storedSnapshot(options.snapshot) } : {}),
      }
    } else if (options.authorBase) {
      pending = authorJournal(journal, options.authorBase.content)
    }
    await writeJson(this.journalFile(book.id), pending, true)
    try {
      const saved = await this.publishCommit(journal, false)
      if (options.pageEdit && packed) {
        clearTimeout(this.piecesUntil)
        // Creating a hint after publication must not turn success into a failed save.
        try {
          this.rememberPage(conversionView(this.chapterFile(book.id, chapter.id), saved, packed, record.contentHash))
        } catch {
          this.rememberPage()
        }
      } else if (options.authorBase && packed && content.length <= 8 * 1024 * 1024 && packed.pieces.length <= 128) {
        this.rememberEdit({
          file: this.chapterFile(book.id, chapter.id), revision, packed, text: content,
          digest: record.contentHash, stamps: options.reused?.stamps ?? (layout && openedPieces.get(layout)) ?? new Map(),
        })
      }
      return saved
    } catch (failure) {
      const recovered = await this.recoverJournal(book.id).catch(() => undefined)
      if (recovered?.revision === revision) return recovered
      throw failure
    }
  }

  /**
   * Finish one journaled commit after a crash or a failed write, then remove the journal.
   * Validate the interrupted commit before publishing it again. A matching
   * revision is appended at most once. Divergent files and the journal are
   * left intact if the previous or target state cannot be established.
   * @param bookId - book whose journal should be recovered.
   * @returns the committed chapter when a journal existed.
   */
  async recover(bookId: string): Promise<Chapter | undefined> {
    return mutexFor(this.root).run(() => this.recoverJournal(bookId))
  }

  private async recoverJournal(bookId: string): Promise<Chapter | undefined> {
    const absent = Symbol('absent journal')
    let journalValue = await readJson(this.journalFile(bookId), absent)
    if (journalValue === absent) return undefined
    if (isRecord(journalValue) && journalValue.version === 3) {
      const { chapter, revision, snapshot } = journalValue
      if (!isRecord(chapter) || chapter.bookId !== bookId || typeof chapter.id !== 'string' ||
          !isPacked(chapter.content) || !isRevision(revision) || revision.chapterId !== chapter.id ||
          revision.bookId !== bookId || !Number.isSafeInteger(revision.revision) || revision.revision < 2) throw damaged()
      const directory = this.snapshotsDir(bookId, chapter.id)
      if (revision.source === 'author' && revision.contentHash !== revision.previousContentHash) {
        const base = await this.readAuthorSnapshot(bookId, chapter.id, revision.revision)
        if (!base || base.contentHash !== revision.previousContentHash || hashContent(base.content) !== base.contentHash) throw damaged()
      }
      journalValue = {
        ...journalValue, version: 1, chapter: await expandProse(chapter, directory),
        ...(snapshot !== undefined ? { snapshot: await expandProse(snapshot, directory) } : {}),
      }
    }
    if (isRecord(journalValue) && journalValue.version === 2) {
      const { chapter, revision, edit } = journalValue
      const invalid = new NovelError('INVALID_INPUT', '长章提交记录和旧稿无法核对。已保留正文、历史和日志。')
      if (!isRecord(chapter) || chapter.content !== undefined || chapter.bookId !== bookId ||
          typeof chapter.id !== 'string' || typeof chapter.revision !== 'number' ||
          !Number.isSafeInteger(chapter.revision) || chapter.revision < 2 ||
          !isRevision(revision) || revision.source !== 'author' || revision.chapterId !== chapter.id ||
          revision.revision !== chapter.revision || revision.bookId !== bookId ||
          journalValue.draft !== undefined || journalValue.snapshot !== undefined || !isRecord(edit)) throw invalid
      const { start, tail, inserted } = edit
      if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0 ||
          typeof tail !== 'number' || !Number.isSafeInteger(tail) || tail < 0 ||
          typeof inserted !== 'string' || inserted.length > 65536) throw invalid
      const base = await this.readAuthorSnapshot(bookId, chapter.id, chapter.revision)
      if (!base || base.contentHash !== revision.previousContentHash ||
          hashContent(base.content) !== base.contentHash || start + tail > base.content.length) throw invalid
      const content = base.content.slice(0, start) + inserted + base.content.slice(base.content.length - tail)
      // Reuse all v1 checks, including the hash of the reconstructed target
      // and the on-disk previous/target/partial revision-log checks.
      journalValue = { ...journalValue, version: 1, chapter: { ...chapter, content } }
    }
    if (!isCommitJournal(journalValue)) {
      throw new NovelError('INVALID_INPUT', `Commit journal for book ${bookId} is invalid`)
    }
    const replay = await this.validateReplay(bookId, journalValue)
    return this.publishCommit(journalValue, replay.recorded, replay)
  }

  /**
   * Inspect every destination before writing even the first snapshot. Version 1
   * journals contain full images. A valid interrupted publish can only leave
   * the previous prose or the precise target, with unchanged book membership
   * and metadata. Keep both sides of a conflict for manual recovery.
   */
  private async validateReplay(bookId: string, journal: CommitJournal) {
    const { chapter, book, revision, snapshot, draft } = journal
    const conflict = new NovelError('INVALID_INPUT', '提交日志与书库记录不一致。已保留日志和现有文件，请先核对作品与章节。')
    if (chapter.bookId !== bookId || book.id !== bookId || revision.bookId !== bookId
      || revision.chapterId !== chapter.id || revision.revision !== chapter.revision
      || revision.contentHash !== hashContent(chapter.content) || chapter.wordCount !== countWords(chapter.content)
      || revision.draftId !== draft?.id || book.chapterCount !== book.chapterIds.length
      || !book.chapterIds.includes(chapter.id)) throw conflict

    const stored = await this.requireBook(bookId)
    const current = await this.requireChapter(bookId, chapter.id)
    // A prose commit changes only these two fields of the book.
    if (!isDeepStrictEqual({ ...stored, wordCount: book.wordCount, updatedAt: book.updatedAt }, book)
      || stored.updatedAt > book.updatedAt) throw conflict
    const same = isDeepStrictEqual(current, chapter)
    // Under disk pressure avoid replacing already durable targets. A
    // matching revision alone cannot establish either content or layout.
    const complete = {
      chapter: same && isDeepStrictEqual(layouts.get(current), layouts.get(chapter)),
      book: isDeepStrictEqual(stored, book),
    }
    if (!same) {
      const projected = {
        ...current, revision: current.revision + 1, content: chapter.content,
        wordCount: chapter.wordCount, updatedAt: chapter.updatedAt,
      }
      if (!isDeepStrictEqual(projected, chapter) || hashContent(current.content) !== revision.previousContentHash
        || book.wordCount !== Math.max(0, stored.wordCount - current.wordCount + chapter.wordCount)) throw conflict
    }

    if (snapshot) {
      if (snapshot.bookId !== bookId || snapshot.chapterId !== chapter.id || snapshot.revision !== chapter.revision - 1
        || snapshot.contentHash !== revision.previousContentHash || hashContent(snapshot.content) !== snapshot.contentHash) throw conflict
      const prior = await expandProse(await readJson(this.snapshotFile(bookId, chapter.id, snapshot.revision)),
        this.snapshotsDir(bookId, chapter.id))
      if (prior !== null && !isDeepStrictEqual(prior, snapshot)) throw conflict
    }
    if (draft) {
      const existing = await this.requireDraft(bookId, draft.id)
      const applied = existing.status === 'proposed'
        ? { ...existing, status: 'applied', appliedRevision: chapter.revision }
        : existing
      if (draft.chapterId !== chapter.id || draft.baseRevision !== chapter.revision - 1
        || draft.status !== 'applied' || draft.appliedRevision !== chapter.revision
        || draft.content !== chapter.content || !isDeepStrictEqual(applied, draft)) throw conflict
    }
    // An interrupted append can leave part of a UTF-8 character or just
    // the newline missing. Only the exact journal may supply missing bytes.
    const path = this.revisionFile(bookId, chapter.id)
    const bytes = await readFile(path).catch((error: unknown) => {
      if (isRecord(error) && error.code === 'ENOENT') return Buffer.alloc(0)
      throw error
    })
    const boundary = bytes.lastIndexOf(10) + 1
    const fragment = bytes.subarray(boundary)
    const expected = Buffer.from(`${JSON.stringify(revision)}\n`)
    const partial = fragment.length > 0 && expected.subarray(0, fragment.length).equals(fragment)
    const history = this.parseRevisionRecords(chapter.id, (partial ? bytes.subarray(0, boundary) : bytes).toString('utf8'))
    const tail = history.filter(item => item.revision >= revision.revision)
    if (partial) {
      if (tail.length || !isDeepStrictEqual(current, chapter)) throw conflict
      const last = history.at(-1)
      if (last && (last.revision !== revision.revision - 1 || last.contentHash !== revision.previousContentHash)) throw conflict
      // A competing edit between validation and repair must never be truncated.
      if (!(await readFile(path)).equals(bytes)) throw conflict
      await appendFile(path, expected.subarray(fragment.length), { flush: true })
      return { ...complete, recorded: true }
    }
    if (tail.length > 1 || (tail.length === 1 && !isDeepStrictEqual(tail[0], revision))) throw conflict
    return { ...complete, recorded: tail.length === 1 }
  }

  /** The same ordered publication path serves a new commit and an interrupted one. */
  private async publishCommit(journal: CommitJournal, recorded: boolean, complete?: { chapter: boolean; book: boolean }): Promise<Chapter> {
    const { chapter, revision, book, snapshot, draft } = journal
    if (snapshot) {
      const file = this.snapshotFile(book.id, chapter.id, snapshot.revision)
      await mkdir(dirname(file), { recursive: true })
      await writeJson(file, storedSnapshot(snapshot), true)
    }
    await this.publishProse(book, revision, preserveLayout(chapter, chapter), recorded, draft, complete)
    return chapter
  }

  private async publishProse(book: BookFile, revision: RevisionRecord, chapter: ChapterMeta & { content: string | PackedText },
    recorded: boolean, draft?: DraftFile, complete?: { chapter: boolean; book: boolean }): Promise<void> {
    if (!complete?.chapter) await writeJson(this.chapterFile(book.id, chapter.id), chapter, true)
    if (!recorded) await this.appendRevision(revision)
    if (!complete?.book) await this.saveBook(book)
    if (draft) await saveProposal(this.draftFile(book.id, draft.id), draft, true)
    await rm(this.journalFile(book.id), { force: true })
    this.reviewsChanged(book.id, chapter.id)
  }

  /**
   * Store a candidate draft without touching prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - proposed prose and expected revision.
   * @returns the stored draft.
   */
  async proposeDraft(bookId: string, chapterId: string, input: ProposeDraftInput): Promise<Draft> {
    return this.withSettledBook(bookId, async () => {
      const chapter = await this.requireChapter(bookId, chapterId)
      if (input.baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Chapter ${chapterId} is at revision ${chapter.revision}; re-read before proposing`,
          chapter.revision,
        )
      }
      const draft: DraftFile = {
        id: randomUUID(),
        bookId,
        chapterId,
        baseRevision: input.baseRevision,
        baseChapterId: chapter.id,
        baseContentHash: hashContent(chapter.content),
        content: input.content,
        status: 'proposed',
        createdAt: nextTimestamp(chapter.updatedAt),
        ...(input.evidence === undefined ? {} : { evidence: boundDraftEvidence(input.evidence) }),
      }
      await mkdir(join(this.bookDir(bookId), 'drafts'), { recursive: true })
      return this.publishDraft(draft)
    })
  }

  /**
   * Apply a proposed draft when its base revision is still current.
   * @param bookId - book id.
   * @param draftId - reviewed draft.
   * @param chapterId - expected chapter selected by the author.
   * @param baseRevision - draft revision shown at confirmation.
   * @param reviewedContent - exact candidate text displayed for this decision.
   * @returns committed chapter and updated draft.
   */
  async applyDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string | DraftProof): Promise<{ chapter: Chapter; draft: Draft }> {
    if (typeof reviewedContent !== 'string') reviewedContent = { size: reviewedContent.size, blocks: [...reviewedContent.blocks] }
    return this.withSettledBook(bookId, async () => {
      const { book, chapter, draft } = await this.reviewedDraft(bookId, draftId, chapterId, baseRevision, reviewedContent)
      if (draft.baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Draft ${draftId} targets revision ${draft.baseRevision}; chapter is at ${chapter.revision}`,
          chapter.revision,
        )
      }
      const applied: DraftFile = { ...draft, status: 'applied', appliedRevision: chapter.revision + 1 }
      const snapshot: RevisionSnapshot = {
        version: 1,
        bookId,
        chapterId: chapter.id,
        revision: chapter.revision,
        content: chapter.content,
        contentHash: hashContent(chapter.content),
        at: now(),
      }
      const committed = await this.commit(book, chapter, draft.content, 'agent', { draft: applied, snapshot })
      return { chapter: committed, draft: publicDraft(applied) }
    })
  }

  /**
   * Read the prose snapshot stored before one revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param revision - revision whose pre-change prose should be returned.
   * @returns the snapshot, or null when none was stored.
   */
  private async readSnapshot(bookId: string, chapterId: string, revision: number): Promise<RevisionSnapshot | null> {
    const value = await expandProse(await readJson(this.snapshotFile(bookId, chapterId, revision)),
      this.snapshotsDir(bookId, chapterId))
    if (value === null || !isRevisionSnapshot(value)) return null
    if (value.bookId !== bookId || value.chapterId !== chapterId || value.revision !== revision) return null
    return value
  }

  private async readAuthorSnapshot(
    bookId: string,
    chapterId: string,
    revision: number,
  ): Promise<RevisionSnapshot | null> {
    const value = await expandProse(await readJson(this.authorSnapshotFile(bookId, chapterId, revision)),
      this.snapshotsDir(bookId, chapterId))
    if (value === null || !isRevisionSnapshot(value)) return null
    if (value.bookId !== bookId || value.chapterId !== chapterId || value.revision !== revision) return null
    return value
  }

  private agentRun(revisions: RevisionRecord[], currentRevision: number): RevisionRecord[] {
    const byRevision = new Map(revisions.map(record => [record.revision, record]))
    const run: RevisionRecord[] = []
    for (let revision = currentRevision; revision >= 1; revision--) {
      const record = byRevision.get(revision)
      if (record === undefined || record.source !== 'agent') break
      run.push(record)
    }
    return run
  }

  /** Content revisions the head can redo next, ascending; legacy undo records expose one step. */
  private redoStack(record: RevisionRecord | undefined): number[] {
    if (record === undefined) return []
    if (record.redoRevisions !== undefined) return [...record.redoRevisions]
    if (record.source === 'undo' && record.undoneRevision !== undefined) return [record.undoneRevision]
    return []
  }

  /**
   * Describe whether the chapter's latest revision is an undoable AI change.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns single and batch availability, target revisions, and a reason when unavailable.
   */
  async undoInfo(bookId: string, chapterId: string): Promise<UndoAvailability> {
    const chapter = await this.inspectChapter(bookId, chapterId, true)
    const revisions = await this.readRevisionRecords(bookId, chapterId)
    const latest = revisions.find(record => record.revision === chapter.revision)
    if (latest !== undefined && (latest.source === 'undo' || latest.source === 'redo')) {
      const cursor = latest.restoredRevision
      if (cursor === undefined || cursor <= 1) {
        return {
          canUndo: false,
          currentRevision: chapter.revision,
          source: latest.source,
          reason: '没有更早的版本可撤销',
        }
      }
      const targetRevision = cursor - 1
      const cursorRecord = revisions.find(record => record.revision === cursor)
      if (cursorRecord?.source === 'author') {
        const authorSnapshot = await this.readAuthorSnapshot(bookId, chapterId, cursor)
        if (authorSnapshot !== null) {
          return {
            canUndo: false,
            canUndoAuthor: true,
            authorTargetRevision: targetRevision,
            currentRevision: chapter.revision,
            source: 'author',
          }
        }
      }
      const snapshot = await this.readSnapshot(bookId, chapterId, targetRevision)
      if (snapshot === null) {
        return {
          canUndo: false,
          currentRevision: chapter.revision,
          source: latest.source,
          reason: '更早的版本没有正文快照，无法撤销',
        }
      }
      return {
        canUndo: true,
        canBatch: false,
        currentRevision: chapter.revision,
        targetRevision,
        source: latest.source,
      }
    }
    const run = this.agentRun(revisions, chapter.revision)
    if (run.length === 0) {
      if (latest?.source === 'author') {
        const authorSnapshot = await this.readAuthorSnapshot(bookId, chapterId, chapter.revision)
        if (authorSnapshot !== null) {
          return {
            canUndo: false,
            canUndoAuthor: true,
            authorTargetRevision: chapter.revision - 1,
            currentRevision: chapter.revision,
            source: 'author',
          }
        }
      }
      return {
        canUndo: false,
        currentRevision: chapter.revision,
        ...(latest === undefined ? {} : { source: latest.source }),
        reason: latest === undefined ? '当前版本没有修订记录' : '当前版本不是 AI 改动',
      }
    }
    const targetRevision = chapter.revision - 1
    const batchTargetRevision = chapter.revision - run.length
    const singleSnapshot = targetRevision >= 1
      ? await this.readSnapshot(bookId, chapterId, targetRevision)
      : null
    const batchSnapshot = run.length > 1 && batchTargetRevision >= 1
      ? await this.readSnapshot(bookId, chapterId, batchTargetRevision)
      : null
    const canUndo = singleSnapshot !== null
    const canBatch = run.length > 1 && batchSnapshot !== null
    return {
      canUndo,
      canBatch,
      currentRevision: chapter.revision,
      targetRevision,
      batchTargetRevision,
      batchCount: run.length,
      source: run[0]?.source ?? 'agent',
      ...(canUndo ? {} : { reason: '上一版本没有正文快照，无法撤销' }),
    }
  }

  /**
   * Undo one or more consecutive applied agent revisions, or step back once
   * through the head of an undo/redo chain.
   *
   * For an agent run, every revision must be contiguous and be an agent
   * revision; an author edit stops the run. For an undo/redo head, one step
   * restores the preceding content revision and stores the head's prose under
   * the revision redo targets, so a chain that steps back through an AI change
   * stays redoable. The restored prose comes from the snapshot stored for the
   * target revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @param count - consecutive agent revisions to undo; 1 when stepping back an undo/redo head.
   * @returns the new chapter and the restored revision.
   * @throws `NovelConflictError` when the chapter moved past `baseRevision`.
   * @throws `NovelError` when the count exceeds the agent run or the snapshot is missing.
   */
  async undoAgentChanges(
    bookId: string,
    chapterId: string,
    baseRevision: number,
    count: number,
  ): Promise<UndoResult> {
    if (!Number.isInteger(count) || count < 1) {
      throw new NovelError('INVALID_INPUT', '撤销次数必须是正整数')
    }
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.requireChapter(bookId, chapterId)
      if (baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Chapter ${chapterId} is at revision ${chapter.revision}; re-read before undoing`,
          chapter.revision,
        )
      }
      const revisions = await this.listRevisions(bookId, chapterId)
      const latest = revisions.find(record => record.revision === chapter.revision)
      if (latest !== undefined && (latest.source === 'undo' || latest.source === 'redo')) {
        if (count !== 1) throw new NovelError('INVALID_INPUT', '只能逐次撤销已撤销或已重做的版本')
        const cursor = latest.restoredRevision
        if (cursor === undefined || cursor <= 1) throw new NovelError('INVALID_INPUT', '没有更早的版本可撤销')
        const restoredRevision = cursor - 1
        const snapshot = await this.readSnapshot(bookId, chapterId, restoredRevision)
        if (snapshot === null) throw new NovelError('INVALID_INPUT', '更早的版本没有正文快照，无法撤销')
        // Redo restores the prose stored under the revision it targets; the head's own
        // prose belongs to `cursor`, so store it there before stepping further back.
        if (cursor !== chapter.revision) {
          const redoFile = this.snapshotFile(bookId, chapterId, cursor)
          await mkdir(dirname(redoFile), { recursive: true })
          await writeJson(redoFile, {
            version: 1,
            bookId,
            chapterId: chapter.id,
            revision: cursor,
            content: layouts.get(chapter) ?? chapter.content,
            contentHash: hashContent(chapter.content),
            at: now(),
          })
        }
        const committed = await this.commit(book, chapter, snapshot.content, 'undo', {
          snapshot: {
            version: 1,
            bookId,
            chapterId: chapter.id,
            revision: chapter.revision,
            content: chapter.content,
            contentHash: hashContent(chapter.content),
            at: now(),
          },
          undo: {
            undoneRevision: chapter.revision,
            restoredRevision,
            redoRevisions: [cursor, ...this.redoStack(latest)],
          },
        })
        return { chapter: committed, restoredRevision }
      }
      const run = this.agentRun(revisions, chapter.revision)
      if (count > run.length) {
        throw new NovelError('INVALID_INPUT', `只能连续撤销 ${String(run.length)} 次 AI 改动`)
      }
      const restoredRevision = chapter.revision - count
      if (restoredRevision < 1) throw new NovelError('INVALID_INPUT', '没有可恢复的上一版本')
      const snapshot = await this.readSnapshot(bookId, chapterId, restoredRevision)
      if (snapshot === null) throw new NovelError('INVALID_INPUT', '目标版本没有正文快照，无法撤销')
      const drafts = run.slice(0, count)
        .map(record => record.draftId)
        .filter((id): id is string => id !== undefined)
      const committed = await this.commit(book, chapter, snapshot.content, 'undo', {
        snapshot: {
          version: 1,
          bookId,
          chapterId: chapter.id,
          revision: chapter.revision,
          content: chapter.content,
          contentHash: hashContent(chapter.content),
          at: now(),
        },
        undo: {
          undoneRevision: chapter.revision,
          restoredRevision,
          redoRevisions: run.slice(0, count).map(record => record.revision).reverse(),
          ...(drafts[0] === undefined ? {} : { undoneDraftId: drafts[0] }),
          ...(count > 1 ? { undoneCount: count, undoneDraftIds: drafts } : {}),
        },
      })
      return { chapter: committed, restoredRevision }
    })
  }

  /**
   * Undo the latest applied agent revision by committing its pre-change prose as a new revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   * @throws `NovelConflictError` when the chapter moved past `baseRevision`.
   * @throws `NovelError` when the latest revision is not an agent change or has no snapshot.
   */
  async undoAgentChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult> {
    return this.undoAgentChanges(bookId, chapterId, baseRevision, 1)
  }

  /**
   * Undo one author save by committing its pre-save prose as a new revision.
   *
   * Author saves store their pre-change prose separately from AI snapshots.
   * This applies when the head is an author save, or when the head is an
   * undo/redo whose cursor revision was an author save with a snapshot, so
   * consecutive author saves can be undone one step at a time. Each undo
   * writes a redo snapshot and can be redone with `redoAgentChanges`.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   * @throws `NovelConflictError` when the chapter moved past `baseRevision`.
   * @throws `NovelError` when the head has no undoable author save or its snapshot is missing.
   */
  async undoAuthorChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.requireChapter(bookId, chapterId)
      if (baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Chapter ${chapterId} is at revision ${chapter.revision}; re-read before undoing`,
          chapter.revision,
        )
      }
      const revisions = await this.readRevisionRecords(bookId, chapterId)
      const latest = revisions.find(record => record.revision === chapter.revision)
      let authorRevision: number | null = null
      if (latest?.source === 'author') {
        authorRevision = chapter.revision
      } else if (latest !== undefined
        && (latest.source === 'undo' || latest.source === 'redo')
        && latest.restoredRevision !== undefined
        && latest.restoredRevision > 1) {
        const cursor = latest.restoredRevision
        const cursorRecord = revisions.find(record => record.revision === cursor)
        if (cursorRecord?.source === 'author') {
          const cursorSnapshot = await this.readAuthorSnapshot(bookId, chapterId, cursor)
          if (cursorSnapshot !== null) authorRevision = cursor
        }
      }
      if (authorRevision === null) {
        throw new NovelError('INVALID_INPUT', '最新版本不是可撤销的作者手写保存')
      }
      const snapshot = await this.readAuthorSnapshot(bookId, chapterId, authorRevision)
      if (snapshot === null) throw new NovelError('INVALID_INPUT', '手写保存没有正文快照，无法撤销')
      const restoredRevision = authorRevision - 1
      this.verifyHistory(snapshot, restoredRevision, revisions)
      if (authorRevision !== chapter.revision) {
        const redoFile = this.snapshotFile(bookId, chapterId, authorRevision)
        await mkdir(dirname(redoFile), { recursive: true })
        await writeJson(redoFile, {
          version: 1,
          bookId,
          chapterId: chapter.id,
          revision: authorRevision,
          content: layouts.get(chapter) ?? chapter.content,
          contentHash: hashContent(chapter.content),
          at: now(),
        })
      }
      const committed = await this.commit(book, chapter, snapshot.content, 'undo', {
        snapshot: {
          version: 1,
          bookId,
          chapterId: chapter.id,
          revision: chapter.revision,
          content: chapter.content,
          contentHash: hashContent(chapter.content),
          at: now(),
        },
        undo: {
          undoneRevision: authorRevision,
          restoredRevision,
          redoRevisions: [authorRevision, ...this.redoStack(latest)],
        },
      })
      return { chapter: committed, restoredRevision }
    })
  }

  private verifyHistory(snapshot: RevisionSnapshot, revision: number, records: RevisionRecord[]) {
    const expected = records.find(item => item.revision === revision)?.contentHash
    const following = records.find(item => item.revision === revision + 1)?.previousContentHash
    // A legacy same-revision replacement can legitimately differ from the
    // original publication. The next commit records the actual pre-save text.
    const proof = following ?? expected
    if (hashContent(snapshot.content) !== snapshot.contentHash ||
        (proof !== undefined && proof !== snapshot.contentHash)) throw damaged()
  }

  /**
   * Read the prose stored for one earlier revision.
   *
   * A revision's prose is the pre-change content of the next commit, so it is
   * stored as `snapshot(revision)` for an agent commit, as `author(revision + 1)`
   * for an author save, and as `snapshot(revision)` for an undo/redo. Undo and
   * redo revisions whose own entry is missing reuse the revision they restored.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param revision - revision whose prose should be returned.
   * @param depth - resolved chain hops; guards against a corrupt self-reference.
   * @returns the prose, or null when no snapshot covers the revision.
   */
  private async revisionContent(
    bookId: string,
    chapterId: string,
    revision: number,
    depth = 0,
  ): Promise<string | null> {
    if (depth > 8) return null
    const revisions = await this.readRevisionRecords(bookId, chapterId)
    const snapshot = await this.readSnapshot(bookId, chapterId, revision)
      ?? await this.readAuthorSnapshot(bookId, chapterId, revision + 1)
    if (snapshot !== null) {
      this.verifyHistory(snapshot, revision, revisions)
      return snapshot.content
    }
    const record = revisions.find(item => item.revision === revision)
    if (record?.restoredRevision !== undefined
      && (record.source === 'undo' || record.source === 'redo')) {
      return this.revisionContent(bookId, chapterId, record.restoredRevision, depth + 1)
    }
    return null
  }

  /**
   * Restore the prose of one earlier revision as a new revision.
   *
   * The previous head prose is stored, so the restore itself can be undone and
   * redone through the normal history controls.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param revision - earlier revision whose prose should replace the current prose.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   * @throws `NovelConflictError` when the chapter moved past `baseRevision`.
   * @throws `NovelError` when the revision is not earlier or has no stored prose.
   */
  async restoreRevision(
    bookId: string,
    chapterId: string,
    revision: number,
    baseRevision: number,
  ): Promise<UndoResult> {
    if (!Number.isInteger(revision) || revision < 1) {
      throw new NovelError('INVALID_INPUT', '目标版本必须是正整数')
    }
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.requireChapter(bookId, chapterId)
      if (baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Chapter ${chapterId} is at revision ${chapter.revision}; re-read before restoring`,
          chapter.revision,
        )
      }
      if (revision >= chapter.revision) {
        throw new NovelError('INVALID_INPUT', '只能恢复到更早的版本')
      }
      const content = await this.revisionContent(bookId, chapterId, revision)
      if (content === null) throw new NovelError('INVALID_INPUT', '目标版本没有正文快照，无法恢复')
      const revisions = await this.readRevisionRecords(bookId, chapterId)
      const latest = revisions.find(record => record.revision === chapter.revision)
      const committed = await this.commit(book, chapter, content, 'undo', {
        snapshot: {
          version: 1,
          bookId,
          chapterId: chapter.id,
          revision: chapter.revision,
          content: chapter.content,
          contentHash: hashContent(chapter.content),
          at: now(),
        },
        undo: {
          undoneRevision: chapter.revision,
          restoredRevision: revision,
          redoRevisions: [chapter.revision, ...this.redoStack(latest)],
        },
      })
      return { chapter: committed, restoredRevision: revision }
    })
  }

  /**
   * Describe whether the head can be redone, and which revision's prose redo restores.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns redo availability, the target revision, and a reason when unavailable.
   */
  async redoInfo(bookId: string, chapterId: string): Promise<RedoAvailability> {
    const chapter = await this.inspectChapter(bookId, chapterId, true)
    const revisions = await this.readRevisionRecords(bookId, chapterId)
    const latest = revisions.find(record => record.revision === chapter.revision)
    const stack = this.redoStack(latest)
    if (stack.length === 0) {
      return {
        canRedo: false,
        currentRevision: chapter.revision,
        ...(latest === undefined ? {} : { source: latest.source }),
        reason: latest === undefined
          ? '当前版本没有修订记录'
          : latest.source === 'undo' || latest.source === 'redo' ? '没有可重做的撤销' : '当前版本不是撤销结果',
      }
    }
    const targetRevision = stack[0] as number
    const snapshot = await this.readSnapshot(bookId, chapterId, targetRevision)
    if (snapshot === null) {
      return {
        canRedo: false,
        currentRevision: chapter.revision,
        ...(latest === undefined ? {} : { source: latest.source }),
        reason: '重做目标没有正文快照',
      }
    }
    return {
      canRedo: true,
      currentRevision: chapter.revision,
      targetRevision,
      ...(latest === undefined ? {} : { source: latest.source }),
    }
  }

  /**
   * Redo the next revision in the head's redo stack by committing its prose.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   * @throws `NovelConflictError` when the chapter moved past `baseRevision`.
   * @throws `NovelError` when no redo target or snapshot exists.
   */
  async redoAgentChanges(bookId: string, chapterId: string, baseRevision: number): Promise<RedoResult> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.requireChapter(bookId, chapterId)
      if (baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Chapter ${chapterId} is at revision ${chapter.revision}; re-read before redoing`,
          chapter.revision,
        )
      }
      const revisions = await this.listRevisions(bookId, chapterId)
      const latest = revisions.find(record => record.revision === chapter.revision)
      const stack = this.redoStack(latest)
      if (stack.length === 0) throw new NovelError('INVALID_INPUT', '没有可重做的撤销')
      const restoredRevision = stack[0] as number
      const snapshot = await this.readSnapshot(bookId, chapterId, restoredRevision)
      if (snapshot === null) throw new NovelError('INVALID_INPUT', '重做目标的正文快照不存在，无法重做')
      const committed = await this.commit(book, chapter, snapshot.content, 'redo', {
        undo: { restoredRevision, redoRevisions: stack.slice(1) },
      })
      return { chapter: committed, restoredRevision }
    })
  }

  /**
   * Discard a proposed draft.
   * @param bookId - book id.
   * @param draftId - reviewed draft.
   * @param chapterId - expected chapter selected by the author.
   * @param baseRevision - draft revision shown at confirmation.
   * @param reviewedContent - exact candidate text displayed for this decision.
   * @returns the discarded draft.
   */
  async discardDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string | DraftProof): Promise<Draft> {
    if (typeof reviewedContent !== 'string') reviewedContent = { size: reviewedContent.size, blocks: [...reviewedContent.blocks] }
    return this.withSettledBook(bookId, async () => {
      const { draft } = await this.reviewedDraft(bookId, draftId, chapterId, baseRevision, reviewedContent)
      const discarded: DraftFile = { ...draft, status: 'discarded' }
      return this.publishDraft(discarded)
    })
  }

  /**
   * Read the chapter and drafts together without completing a pending write.
   * Proposals without a verifiable local base are source-only for both decisions.
   * @param bookId - owner of the chapter.
   * @param chapterId - chapter to review.
   * @returns current prose, candidates and available original versions.
   */
  async readDraftReviews(bookId: string, chapterId: string): Promise<DraftReviewSnapshot> {
    return this.withPublishedBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const chapter = await this.inspectChapter(bookId, chapterId)
      const { revisions: byRevision, drafts } = this.checkedDrafts(
        chapter, await this.readDraftFiles(bookId, chapterId), await this.readRevisionRecords(bookId, chapterId),
      )
      const versions = new Set(drafts.filter(draft =>
        draft.revisionScope !== 'source' && draft.baseRevision < chapter.revision).map(draft => draft.baseRevision))
      const originals: DraftReviewSnapshot['originals'] = []
      for (const revision of versions) {
        const snapshot = await this.readSnapshot(bookId, chapterId, revision)
          ?? await this.readAuthorSnapshot(bookId, chapterId, revision + 1)
        const expected = byRevision.get(revision + 1)?.previousContentHash
        if (snapshot && expected && snapshot.contentHash === expected && hashContent(snapshot.content) === expected) {
          originals.push({ revision, content: snapshot.content })
        }
      }
      const head = byRevision.get(chapter.revision)
      const result: DraftReviewSnapshot = { bookTitle: book.title, chapter, drafts: drafts.map(publicDraft), originals }
      if (head?.restoredRevision !== undefined && (head.source === 'undo' || head.source === 'redo')) {
        result.restoration = { source: head.source, revision: head.restoredRevision }
      }
      return result
    })
  }

  /**
   * List stored drafts for a book, optionally for one chapter. Use readDraftReviews
   * for current baseline eligibility, including on copies written by older versions.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns drafts newest first.
   */
  async listDrafts(bookId: string, chapterId?: string): Promise<Draft[]> {
    return (await this.readDraftFiles(bookId, chapterId)).map(publicDraft)
  }

  private async checkProposalHead(bookId: string, chapterId: string, revision: number) {
    assertSafeId(chapterId, 'chapterId')
    const book = await this.requireBook(bookId)
    const value = book.chapterIds.includes(chapterId) && await readJson(this.chapterFile(bookId, chapterId))
    if (!isRecord(value) || value.bookId !== bookId || value.id !== chapterId || value.revision !== revision ||
        !Number.isSafeInteger(revision) || !isChapter({ ...value, content: '' })) throw damaged()
  }

  /** A preview is not an authorization to edit. Keep only descriptors between reads. */
  async proposalIndex(bookId: string, chapterId: string, revision: number) {
    return this.withPublishedBook(bookId, async () => {
      await this.checkProposalHead(bookId, chapterId, revision)
      const folder = join(this.bookDir(bookId), 'drafts')
      const entries = await readdir(folder).catch((error: unknown) => {
        if (isRecord(error) && error.code === 'ENOENT') return []
        throw error
      })
      const rows = []
      for (const name of entries) {
        if (!name.endsWith('.json')) continue
        const file = join(folder, name)
        const cached = await cachedProposal(file, bookId, name.slice(0, -5))
        if (cached) {
          if (cached.chapterId === chapterId) {
            const { id, baseRevision, createdAt, status, size, tag } = cached
            rows.push({ bookId, chapterId, id, revision, baseRevision, createdAt, status, size, tag })
          }
          continue
        }
        const stamp = await pieceStamp(file).catch(() => undefined)
        const source = await readFile(file, 'utf8')
        const item: unknown = JSON.parse(source)
        if (!isDraft(item) || item.chapterId !== chapterId) continue
        if (item.bookId !== bookId || name !== item.id + '.json') throw damaged()
        if (stamp) await indexProposal(file, item, stamp, source).catch(() => undefined)
        rows.push({ ...describeProposal(item), revision })
      }
      return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    })
  }

  /** Pin the draft as well as the chapter so two pages cannot contain different versions. */
  async readProposalPage(bookId: string, chapterId: string, id: string, revision: number, index: number, tag: string) {
    return this.withPublishedBook(bookId, async () => {
      await this.checkProposalHead(bookId, chapterId, revision)
      const file = this.draftFile(bookId, id)
      if (!Number.isSafeInteger(index) || index < 0) throw damaged()
      const cached = await cachedProposal(file, bookId, id)
      if (cached) {
        if (cached.chapterId !== chapterId || cached.tag !== tag || index * pageWidth >= cached.size) throw damaged()
        const section = await readProposalRange(file, cached, index).catch(() => undefined)
        if (section) return { bookId, chapterId, id, revision, index, total: cached.size, tag, ...section }
      }
      const item = await this.requireDraft(bookId, id)
      const total = item.content.length
      if (item.chapterId !== chapterId || !Number.isSafeInteger(index) || index < 0 ||
          (index > 0 && index * pageWidth >= total) || pieceHash(item.content) !== tag) throw damaged()
      const start = pageCut(item.content, 0, total, index * pageWidth)
      const end = pageCut(item.content, 0, total, (index + 1) * pageWidth)
      return { bookId, chapterId, id, revision, index, start, end, total, tag, text: item.content.slice(start, end) }
    })
  }

  private async readDraftFiles(bookId: string, chapterId?: string): Promise<DraftFile[]> {
    let entries
    try {
      entries = await readdir(join(this.bookDir(bookId), 'drafts'))
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    const drafts: DraftFile[] = []
    for (const name of entries) {
      if (!name.endsWith('.json')) continue
      const value = await readJson(join(this.bookDir(bookId), 'drafts', name))
      if (isDraft(value) && (chapterId === undefined || value.chapterId === chapterId)) drafts.push(value)
    }
    drafts.sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    return drafts
  }

  /**
   * Read the append-only revision history for one chapter.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns revision records oldest first.
   */
  async listRevisions(bookId: string, chapterId: string): Promise<RevisionRecord[]> {
    await this.inspectChapter(bookId, chapterId, true)
    return this.readRevisionRecords(bookId, chapterId)
  }

  /** The caller has already validated this chapter and its book membership. */
  private async readRevisionRecords(bookId: string, chapterId: string): Promise<RevisionRecord[]> {
    let text: string
    try {
      text = await readFile(this.revisionFile(bookId, chapterId), 'utf8')
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    return this.parseRevisionRecords(chapterId, text)
  }

  private parseRevisionRecords(chapterId: string, text: string): RevisionRecord[] {
    return text.split('\n').filter(line => line.trim().length > 0).map((line) => {
      const value: unknown = JSON.parse(line)
      if (!isRevision(value)) throw new NovelError('INVALID_INPUT', `Corrupt revision record in ${chapterId}`)
      return value
    })
  }

  /**
   * Record the author's gate decision on the chapter's current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - approved or rework, plus an optional note.
   * @returns the recorded decision.
   */
  async recordDecision(bookId: string, chapterId: string, input: RecordDecisionInput): Promise<ChapterDecision> {
    return this.withSettledBook(bookId, async () => {
      const chapter = await this.requireChapter(bookId, chapterId)
      if (input.decision !== 'approved' && input.decision !== 'rework') {
        throw new NovelError('INVALID_INPUT', `Unknown decision: ${String(input.decision)}`)
      }
      const optionInputs = input.options ?? []
      if (optionInputs.length > 5) throw new NovelError('INVALID_INPUT', '决策选项最多 5 个')
      const options: DecisionOption[] = optionInputs.map((option) => {
        const label = option.label.trim()
        if (label === '') throw new NovelError('INVALID_INPUT', '决策选项名称不能为空')
        return {
          id: randomUUID(),
          label: label.slice(0, 80),
          cost: (option.cost ?? '').trim().slice(0, 120),
          risk: (option.risk ?? '').trim().slice(0, 120),
        }
      })
      let chosenOptionId: string | undefined
      if (input.chosenIndex !== undefined) {
        if (!Number.isInteger(input.chosenIndex) || input.chosenIndex < 0 || input.chosenIndex >= options.length) {
          throw new NovelError('INVALID_INPUT', '决策选项序号无效')
        }
        chosenOptionId = options[input.chosenIndex]?.id
      }
      const decision: ChapterDecision = {
        id: randomUUID(),
        bookId,
        chapterId,
        revision: chapter.revision,
        decision: input.decision,
        note: (input.note ?? '').trim().slice(0, 500),
        ...(options.length === 0 ? {} : { options }),
        ...(chosenOptionId === undefined ? {} : { chosenOptionId }),
        createdAt: now(),
      }
      const list = await this.listDecisions(bookId)
      await writeJson(this.decisionsFile(bookId), [decision, ...list])
      return decision
    })
  }

  /**
   * List chapter decisions newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns recorded decisions.
   */
  async listDecisions(bookId: string, chapterId?: string): Promise<ChapterDecision[]> {
    await this.requireBook(bookId)
    const raw = await readJson(this.decisionsFile(bookId))
    const list = Array.isArray(raw) ? raw.filter(isDecision) : []
    const scoped = chapterId === undefined ? list : list.filter(item => item.chapterId === chapterId)
    return [...scoped].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  /**
   * Record a reader-perspective rating of the chapter's current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - payoff, prose, and hook scores from 1 to 5, plus an optional note.
   * @returns the recorded review.
   */
  async rateChapter(bookId: string, chapterId: string, input: RateChapterInput): Promise<ChapterReview> {
    return this.withSettledBook(bookId, async () => {
      const chapter = await this.requireChapter(bookId, chapterId)
      for (const [name, score] of [['payoff', input.payoff], ['prose', input.prose], ['hook', input.hook]] as const) {
        if (!Number.isInteger(score) || score < 1 || score > 5) {
          throw new NovelError('INVALID_INPUT', `Invalid ${name} score: ${String(score)}`)
        }
      }
      const review: ChapterReview = {
        id: randomUUID(),
        bookId,
        chapterId,
        revision: chapter.revision,
        payoff: input.payoff,
        prose: input.prose,
        hook: input.hook,
        note: (input.note ?? '').trim().slice(0, 500),
        createdAt: now(),
      }
      const list = await this.listReviews(bookId)
      await writeJson(this.reviewsFile(bookId), [review, ...list])
      return review
    })
  }

  /**
   * List chapter reviews newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns recorded reviews.
   */
  async listReviews(bookId: string, chapterId?: string): Promise<ChapterReview[]> {
    await this.requireBook(bookId)
    const raw = await readJson(this.reviewsFile(bookId))
    const list = Array.isArray(raw) ? raw.filter(isReview) : []
    const scoped = chapterId === undefined ? list : list.filter(item => item.chapterId === chapterId)
    return [...scoped].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  /**
   * Add a reader comment on the current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - comment body.
   * @returns the saved comment.
   */
  async addComment(bookId: string, chapterId: string, input: AddCommentInput): Promise<ChapterComment> {
    return this.withSettledBook(bookId, async () => {
      const chapter = await this.requireChapter(bookId, chapterId)
      const body = input.body.trim()
      if (body === '') throw new NovelError('INVALID_INPUT', '章评内容不能为空')
      const quote = (input.quote ?? '').trim().slice(0, 300)
      const quoteOffset = quote === '' || input.quoteOffset === undefined
        ? undefined
        : Math.max(0, Math.trunc(input.quoteOffset))
      const comment: ChapterComment = {
        id: randomUUID(),
        bookId,
        chapterId,
        revision: chapter.revision,
        body: body.slice(0, 1000),
        ...(quote === '' ? {} : { quote }),
        ...(quoteOffset === undefined ? {} : { quoteOffset }),
        createdAt: now(),
      }
      const list = await this.listComments(bookId)
      await writeJson(this.commentsFile(bookId), [comment, ...list])
      return comment
    })
  }

  /**
   * List reader comments newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns saved comments.
   */
  async listComments(bookId: string, chapterId?: string): Promise<ChapterComment[]> {
    await this.requireBook(bookId)
    const raw = await readJson(this.commentsFile(bookId))
    const list = Array.isArray(raw) ? raw.filter(isComment) : []
    const scoped = chapterId === undefined ? list : list.filter(item => item.chapterId === chapterId)
    return [...scoped].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  /**
   * Delete one reader comment.
   * @param bookId - book id.
   * @param commentId - comment id.
   * @returns whether a comment was removed.
   */
  async deleteComment(bookId: string, commentId: string): Promise<boolean> {
    return this.withSettledBook(bookId, async () => {
      const list = await this.listComments(bookId)
      const next = list.filter(item => item.id !== commentId)
      if (next.length === list.length) return false
      await writeJson(this.commentsFile(bookId), next)
      return true
    })
  }

  /**
   * Read one chapter's context exclusions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns excluded material and canon ids.
   */
  async getContextOverrides(bookId: string, chapterId: string): Promise<ContextOverrides> {
    await this.inspectChapter(bookId, chapterId)
    const raw = await readJson(this.contextOverridesFile(bookId))
    const value = isRecord(raw) ? raw[chapterId] : undefined
    if (!isContextOverrides(value)) {
      return { materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] }
    }
    return {
      materialIds: uniqueContextIds(value.materialIds),
      canonIds: uniqueContextIds(value.canonIds),
      includeMaterialIds: uniqueContextIds(value.includeMaterialIds ?? []),
      includeCanonIds: uniqueContextIds(value.includeCanonIds ?? []),
      ...(value.focus === undefined || value.focus.trim() === '' ? {} : { focus: value.focus.trim() }),
      ...(value.focusExcerpt === undefined || value.focusExcerpt.trim() === ''
        ? {}
        : { focusExcerpt: value.focusExcerpt.trim().slice(0, MAX_FOCUS_EXCERPT) }),
    }
  }

  /**
   * Replace one chapter's context exclusions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - excluded material and canon ids; omitted lists stay unchanged.
   * @returns the saved exclusions.
   */
  async setContextOverrides(
    bookId: string,
    chapterId: string,
    input: SetContextOverridesInput,
  ): Promise<ContextOverrides> {
    return this.withSettledBook(bookId, async () => {
      await this.requireChapter(bookId, chapterId)
      const current = await this.getContextOverrides(bookId, chapterId)
      const materialIds = input.materialIds === undefined
        ? current.materialIds
        : uniqueContextIds(input.materialIds)
      const canonIds = input.canonIds === undefined ? current.canonIds : uniqueContextIds(input.canonIds)
      const includeMaterialIds = input.includeMaterialIds === undefined
        ? current.includeMaterialIds ?? []
        : uniqueContextIds(input.includeMaterialIds)
      const includeCanonIds = input.includeCanonIds === undefined
        ? current.includeCanonIds ?? []
        : uniqueContextIds(input.includeCanonIds)
      const focus = input.focus === undefined
        ? current.focus
        : input.focus.trim() === '' ? undefined : input.focus.trim()
      const focusExcerpt = input.focusExcerpt === undefined
        ? current.focusExcerpt
        : input.focusExcerpt.trim() === '' ? undefined : input.focusExcerpt.trim().slice(0, MAX_FOCUS_EXCERPT)
      const excludedMaterials = new Set(materialIds)
      const excludedCanon = new Set(canonIds)
      const nextIncludeMaterials = includeMaterialIds.filter(id => !excludedMaterials.has(id))
      const nextIncludeCanon = includeCanonIds.filter(id => !excludedCanon.has(id))
      const raw = await readJson(this.contextOverridesFile(bookId))
      const map: Record<string, ContextOverrides> = {}
      if (isRecord(raw)) {
        for (const [key, value] of Object.entries(raw)) {
          if (isContextOverrides(value)) map[key] = value
        }
      }
      map[chapterId] = {
        materialIds,
        canonIds,
        includeMaterialIds: nextIncludeMaterials,
        includeCanonIds: nextIncludeCanon,
        ...(focus === undefined ? {} : { focus }),
        ...(focusExcerpt === undefined ? {} : { focusExcerpt }),
      }
      await writeJson(this.contextOverridesFile(bookId), map)
      return {
        materialIds,
        canonIds,
        includeMaterialIds: nextIncludeMaterials,
        includeCanonIds: nextIncludeCanon,
        ...(focus === undefined ? {} : { focus }),
        ...(focusExcerpt === undefined ? {} : { focusExcerpt }),
      }
    })
  }

  /**
   * Write one focus value across a contiguous chapter range in a single file write.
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
    return this.withSettledBook(bookId, async () => {
      await this.requireChapter(bookId, chapterId)
      const chapters = await this.listChapters(bookId)
      const start = chapters.findIndex(chapter => chapter.id === chapterId)
      if (start < 0) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${chapterId} does not exist in book ${bookId}`)
      }
      let end: number
      if (input.throughChapterId !== undefined) {
        const through = chapters.findIndex(chapter => chapter.id === input.throughChapterId)
        if (through < 0) {
          throw new NovelNotFoundError(
            'CHAPTER_NOT_FOUND',
            `Chapter ${input.throughChapterId} does not exist in book ${bookId}`,
          )
        }
        if (through < start) throw new NovelError('INVALID_INPUT', 'Focus range ends before it starts')
        end = through
      } else {
        const count = input.count ?? 1
        if (!Number.isInteger(count) || count < 1) {
          throw new NovelError('INVALID_INPUT', `Invalid focus range count: ${String(input.count)}`)
        }
        end = Math.min(chapters.length - 1, start + count - 1)
      }
      const focus = input.focus.trim() === '' ? undefined : input.focus.trim()
      const raw = await readJson(this.contextOverridesFile(bookId))
      const chapterIds = chapters.slice(start, end + 1).map(chapter => chapter.id)
      const targets = new Set(chapterIds)
      const map: Record<string, ContextOverrides> = {}
      if (isRecord(raw)) {
        for (const [key, value] of Object.entries(raw)) {
          if (!targets.has(key) && isContextOverrides(value)) map[key] = value
        }
      }
      for (const id of chapterIds) {
        const existing = isRecord(raw) ? raw[id] : undefined
        const current = isContextOverrides(existing) ? existing : undefined
        const next: ContextOverrides = {
          materialIds: uniqueContextIds(current?.materialIds ?? []),
          canonIds: uniqueContextIds(current?.canonIds ?? []),
          includeMaterialIds: uniqueContextIds(current?.includeMaterialIds ?? []),
          includeCanonIds: uniqueContextIds(current?.includeCanonIds ?? []),
        }
        if (focus !== undefined) next.focus = focus
        if (current?.focusExcerpt !== undefined) next.focusExcerpt = current.focusExcerpt
        const empty = next.materialIds.length === 0 && next.canonIds.length === 0
          && (next.includeMaterialIds?.length ?? 0) === 0 && (next.includeCanonIds?.length ?? 0) === 0
          && next.focus === undefined
          && next.focusExcerpt === undefined
        if (!empty) map[id] = next
      }
      await writeJson(this.contextOverridesFile(bookId), map)
      return { chapterIds, ...(focus === undefined ? {} : { focus }) }
    })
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
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const chapters = await this.listChapters(bookId)
      const order = new Map(chapters.map((chapter, index) => [chapter.id, index]))
      if (!Array.isArray(input.entries) || input.entries.length === 0) {
        throw new NovelError('INVALID_INPUT', 'Focus entries cannot be empty')
      }
      const targets = new Set<string>()
      for (const entry of input.entries) {
        if (!order.has(entry.chapterId)) {
          throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Chapter ${entry.chapterId} does not exist in book ${bookId}`)
        }
        if (targets.has(entry.chapterId)) {
          throw new NovelError('INVALID_INPUT', `Duplicate chapter in focus entries: ${entry.chapterId}`)
        }
        targets.add(entry.chapterId)
      }
      const raw = await readJson(this.contextOverridesFile(bookId))
      const map: Record<string, ContextOverrides> = {}
      if (isRecord(raw)) {
        for (const [key, value] of Object.entries(raw)) {
          if (!targets.has(key) && isContextOverrides(value)) map[key] = value
        }
      }
      for (const entry of input.entries) {
        const existing = isRecord(raw) ? raw[entry.chapterId] : undefined
        const current = isContextOverrides(existing) ? existing : undefined
        const next: ContextOverrides = {
          materialIds: uniqueContextIds(current?.materialIds ?? []),
          canonIds: uniqueContextIds(current?.canonIds ?? []),
          includeMaterialIds: uniqueContextIds(current?.includeMaterialIds ?? []),
          includeCanonIds: uniqueContextIds(current?.includeCanonIds ?? []),
        }
        const focus = entry.focus.trim()
        if (focus !== '') next.focus = focus
        if (current?.focusExcerpt !== undefined) next.focusExcerpt = current.focusExcerpt
        const empty = next.materialIds.length === 0 && next.canonIds.length === 0
          && (next.includeMaterialIds?.length ?? 0) === 0 && (next.includeCanonIds?.length ?? 0) === 0
          && next.focus === undefined
          && next.focusExcerpt === undefined
        if (!empty) map[entry.chapterId] = next
      }
      await writeJson(this.contextOverridesFile(bookId), map)
      return {
        chapterIds: [...targets].sort((left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0)),
      }
    })
  }

  /**
   * Count books and chapters whose focus contains one exact term.
   * @param term - focus term without a `主:`/`次:` prefix.
   * @returns book and chapter counts; no files are written.
   */
  async focusTermUsage(term: string): Promise<FocusTermUsage> {
    const needle = term.trim()
    if (needle === '') throw new NovelError('INVALID_INPUT', '焦点角色名不能为空')
    const books = await this.listBooks()
    const changedBooks = new Set<string>()
    let chapters = 0
    for (const book of books) {
      const raw = await readJson(this.contextOverridesFile(book.id))
      if (!isRecord(raw)) continue
      for (const value of Object.values(raw)) {
        if (!isContextOverrides(value)) continue
        const focus = value.focus
        if (focus === undefined || focus.trim() === '') continue
        const matched = focus.split(/[，,、]/u).some((rawToken) => {
          const token = rawToken.trim()
          if (token === '') return false
          const marked = /^(主|次)\s*[:：]\s*/u.exec(token)
          const name = marked === null ? token : token.slice(marked[0].length).trim()
          return name === needle
        })
        if (!matched) continue
        chapters += 1
        changedBooks.add(book.id)
      }
    }
    return { books: changedBooks.size, chapters }
  }

  /**
   * Rename or remove one exact focus term across every book in one pass.
   *
   * Terms are matched after the optional `主:`/`次:` prefix and surrounding
   * whitespace; other terms, weights, material/canon exclusions and chapters
   * without the term stay untouched.
   * @param from - focus term to replace.
   * @param to - replacement term, or null to remove the term.
   * @returns changed book ids and the number of changed chapters.
   */
  async renameFocusTerm(from: string, to: string | null): Promise<RenameFocusResult> {
    const needle = from.trim()
    if (needle === '') throw new NovelError('INVALID_INPUT', '焦点角色名不能为空')
    const replacement = to === null ? null : to.trim()
    if (replacement !== null && replacement === '') {
      throw new NovelError('INVALID_INPUT', '新焦点角色名不能为空')
    }
    return mutexFor(this.root).run(async () => {
      const books = await this.listBooks()
      const changedBooks: string[] = []
      let chapters = 0
      for (const book of books) {
        const raw = await readJson(this.contextOverridesFile(book.id))
        if (!isRecord(raw)) continue
        const map: Record<string, ContextOverrides> = {}
        let changed = false
        for (const [chapterId, value] of Object.entries(raw)) {
          if (!isContextOverrides(value)) continue
          const focus = value.focus
          if (focus === undefined || focus.trim() === '') {
            map[chapterId] = value
            continue
          }
          let touched = false
          const nextTokens: string[] = []
          for (const rawToken of focus.split(/[，,、]/u)) {
            const token = rawToken.trim()
            if (token === '') continue
            const marked = /^(主|次)\s*[:：]\s*/u.exec(token)
            const prefix = marked?.[0] ?? ''
            const term = marked === null ? token : token.slice(prefix.length).trim()
            if (term !== needle) {
              nextTokens.push(token)
              continue
            }
            touched = true
            if (replacement !== null) nextTokens.push(`${prefix}${replacement}`)
          }
          if (!touched) {
            map[chapterId] = value
            continue
          }
          chapters += 1
          changed = true
          const next: ContextOverrides = { ...value }
          const nextFocus = nextTokens.join('，')
          if (nextFocus === '') delete next.focus
          else next.focus = nextFocus
          const empty = next.materialIds.length === 0 && next.canonIds.length === 0
            && (next.includeMaterialIds?.length ?? 0) === 0 && (next.includeCanonIds?.length ?? 0) === 0
            && next.focus === undefined
          if (!empty) map[chapterId] = next
        }
        if (changed) {
          await writeJson(this.contextOverridesFile(book.id), map)
          changedBooks.push(book.id)
        }
      }
      return { books: changedBooks, chapters }
    })
  }

  /**
   * Read the book's persona card.
   * @param bookId - book id.
   * @returns the persona, or null before one is saved.
   */
  async getPersona(bookId: string): Promise<BookPersona | null> {
    await this.requireBook(bookId)
    const raw = await readJson(this.personaFile(bookId))
    return isPersona(raw) ? raw : null
  }

  /**
   * Save the book's persona card.
   * @param bookId - book id.
   * @param input - protagonist, narrative person, voice, and hard constraints.
   * @returns the saved persona.
   */
  async savePersona(bookId: string, input: SavePersonaInput): Promise<BookPersona> {
    await this.requireBook(bookId)
    const person = input.person
    if (person !== 'first' && person !== 'third-limited' && person !== 'omniscient') {
      throw new NovelError('INVALID_INPUT', `Unknown narrative person: ${String(person)}`)
    }
    return this.withSettledBook(bookId, async () => {
      const persona: BookPersona = {
        bookId,
        protagonist: input.protagonist.trim().slice(0, 100),
        person,
        voice: (input.voice ?? '').trim().slice(0, 2000),
        constraints: (input.constraints ?? '').trim().slice(0, 4000),
        updatedAt: now(),
      }
      await writeJson(this.personaFile(bookId), persona)
      return persona
    })
  }

  /**
   * Add a structured canon entry.
   * @param bookId - book id.
   * @param input - kind, name, and optional detail.
   * @returns the created entry.
   */
  async addCanon(bookId: string, input: AddCanonInput): Promise<CanonEntry> {
    await this.requireBook(bookId)
    const kind = input.kind
    if (kind !== 'entity' && kind !== 'fact' && kind !== 'timeline') {
      throw new NovelError('INVALID_INPUT', `Unknown canon kind: ${String(kind)}`)
    }
    const name = input.name.trim()
    if (name === '') throw new NovelError('INVALID_INPUT', 'Canon name is required')
    const entryName = name.slice(0, 100)
    const constraints = kind === 'entity' ? (input.constraints ?? '').trim().slice(0, 1000) : ''
    return this.withSettledBook(bookId, async () => {
      const list = await this.listCanon(bookId)
      if (list.some(entry => entry.name === entryName)) {
        throw new NovelError('INVALID_INPUT', `Canon entry already exists: ${entryName}`)
      }
      const entry: CanonEntry = {
        id: randomUUID(),
        bookId,
        kind,
        name: entryName,
        detail: (input.detail ?? '').trim().slice(0, 1000),
        aliases: normalizeAliases(input.aliases),
        ...(constraints === '' ? {} : { constraints }),
        createdAt: now(),
      }
      await writeJson(this.canonFile(bookId), [entry, ...list])
      return entry
    })
  }

  /**
   * Update one canon entry.
   * @param bookId - book id.
   * @param entryId - canon entry id.
   * @param input - new kind, name, and optional detail.
   * @returns the updated entry.
   */
  async updateCanon(bookId: string, entryId: string, input: UpdateCanonInput): Promise<CanonEntry> {
    await this.requireBook(bookId)
    const kind = input.kind
    if (kind !== 'entity' && kind !== 'fact' && kind !== 'timeline') {
      throw new NovelError('INVALID_INPUT', `Unknown canon kind: ${String(kind)}`)
    }
    const name = input.name.trim()
    if (name === '') throw new NovelError('INVALID_INPUT', 'Canon name is required')
    const entryName = name.slice(0, 100)
    const constraints = kind === 'entity' ? (input.constraints ?? '').trim().slice(0, 1000) : ''
    return this.withSettledBook(bookId, async () => {
      const list = await this.listCanon(bookId)
      const current = list.find(entry => entry.id === entryId)
      if (current === undefined) throw new NovelNotFoundError('CANON_NOT_FOUND', entryId)
      if (list.some(entry => entry.id !== entryId && entry.name === entryName)) {
        throw new NovelError('INVALID_INPUT', `Canon entry already exists: ${entryName}`)
      }
      const updated: CanonEntry = {
        ...current,
        kind,
        name: entryName,
        detail: (input.detail ?? '').trim().slice(0, 1000),
        aliases: normalizeAliases(input.aliases),
      }
      if (constraints === '') delete updated.constraints
      else updated.constraints = constraints
      await writeJson(this.canonFile(bookId), list.map(entry => (entry.id === entryId ? updated : entry)))
      return updated
    })
  }

  /**
   * List a book's structured canon entries newest first.
   * @param bookId - book id.
   * @returns canon entries.
   */
  async listCanon(bookId: string): Promise<CanonEntry[]> {
    await this.requireBook(bookId)
    const raw = await readJson(this.canonFile(bookId))
    const list = Array.isArray(raw) ? raw.filter(isCanon) : []
    return [...list].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  /**
   * List the branch-scoped canon exceptions stored for one book.
   * A book without an exceptions file reads as empty. Corrupt JSON, an unknown
   * version, a mismatched book id, or a malformed record is rejected without
   * changing the file.
   * @param bookId - book id.
   * @returns stored exception records in file order.
   */
  async listCanonExceptions(bookId: string): Promise<CanonException[]> {
    return this.readCanonExceptions(bookId)
  }

  // Older in-process consumers submit the exact finding without its surrounding
  // result. Preserve its provenance only while that object is live. A copied or
  // transported finding on a manuscript or physical branch needs an explicit source.
  private readonly localCanonSources = new WeakMap<CanonIssue, NonNullable<CanonCheckResult['source']>>()

  private async verifyCanonDecision(bookId: string, input: RecordCanonExceptionInput): Promise<void> {
    const conflict = new NovelError('INVALID_INPUT', '预警对应的分支、正文或设定已变化，请重新检查。')
    const local = this.localCanonSources.get(input.issue)
    if (local && input.source && !isDeepStrictEqual(local, input.source)) throw conflict
    const source = input.source ?? local
    const physical = isFanficBranchId(input.branchId)
    // Old label-only decisions were independent of the current manuscript, including
    // when an unrelated chapter was added. Never treat a physical branch this way.
    if (!physical && input.branchId !== 'main' && input.source === undefined
      && (!source || source.branchId === 'main')) return
    if (!source) throw conflict
    if (source.bookId !== bookId || source.branchId !== (physical ? input.branchId : 'main')) throw conflict
    const checked = await this.scanCanon(bookId, source.branchId, source.chapterId)
    if (!isDeepStrictEqual(checked.source, source)
      || !checked.issues.some(issue => isDeepStrictEqual(issue, input.issue))) throw conflict
    const id = input.issue.chapterId
    if (id !== undefined && (input.source !== undefined || input.chapterRevision !== undefined)
      && input.chapterRevision !== source.chapterRevisions[id]) throw conflict
  }

  /**
   * Record or replace one branch-scoped canon exception for a book.
   * Re-recording the same branch and finding keeps its id and creation time,
   * increases the record revision, and leaves the input findings and unmatched
   * branch records unchanged. The book's exception file is replaced atomically.
   * @param bookId - book id.
   * @param input - finding, branch, decision, reason, timestamp, and optional pinned chapter revision.
   * @returns the written record and the complete new exception list.
   */
  async recordCanonException(
    bookId: string,
    input: RecordCanonExceptionInput,
  ): Promise<RecordCanonExceptionResult> {
    return this.withSettledBook(bookId, async () => {
      const current = await this.readCanonExceptions(bookId)
      await this.verifyCanonDecision(bookId, input)
      const result = recordCanonExceptionRecord(current, input)
      await this.writeCanonExceptions(bookId, result.exceptions)
      return result
    })
  }

  /**
   * Revoke one branch-scoped canon exception record by id.
   * Other records, including the same finding on another branch, stay. A missing
   * id leaves the stored file unchanged.
   * @param bookId - book id.
   * @param id - id of the exception to remove.
   * @returns the remaining exception records.
   */
  async revokeCanonException(bookId: string, id: string): Promise<CanonException[]> {
    return this.withSettledBook(bookId, async () => {
      const current = await this.readCanonExceptions(bookId)
      const next = revokeCanonExceptionRecords(current, id)
      if (next.length !== current.length) await this.writeCanonExceptions(bookId, next)
      return next
    })
  }

  /** Read every stored branch file for a book, strictly validating ids and contents. */
  private async readFanficBranchFiles(bookId: string): Promise<FanficBranchFile[]> {
    await this.requireBook(bookId)
    let names: string[]
    try {
      names = await readdir(this.fanficBranchesDir(bookId))
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    const files: FanficBranchFile[] = []
    for (const name of names.sort()) {
      if (!name.endsWith('.json')) continue
      const value = await readJson(join(this.fanficBranchesDir(bookId), name))
      if (value === null) continue
      if (!isFanficBranchFile(value) || value.branch.id !== name.slice(0, -'.json'.length)
        || value.branch.bookId !== bookId) {
        throw new NovelError('INVALID_INPUT', `分支文件 ${name} 损坏或不属于当前作品`)
      }
      files.push(value)
    }
    return files
  }

  /**
   * List the independent fanfic branches stored for one book, oldest first.
   * @param bookId - book id.
   * @returns branch metadata without chapter prose.
   */
  async listFanficBranches(bookId: string): Promise<FanficBranch[]> {
    const files = await this.readFanficBranchFiles(bookId)
    return files.map(file => file.branch).sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
  }

  /**
   * Read one fanfic branch and its independent chapter copies.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @returns the branch record with chapter copies.
   * @throws NovelNotFoundError BRANCH_NOT_FOUND when the branch does not exist or its file is invalid.
   */
  async readFanficBranch(bookId: string, branchId: string): Promise<FanficBranchFile> {
    await this.requireBook(bookId)
    const value = await readJson(this.fanficBranchFile(bookId, branchId))
    if (value === null || !isFanficBranchFile(value) || value.branch.bookId !== bookId || value.branch.id !== branchId) {
      throw new NovelNotFoundError('BRANCH_NOT_FOUND', `Branch ${branchId} does not exist in book ${bookId}`)
    }
    return value
  }

  /**
   * Fork a book's chapter copies into a new independent branch. The parent is
   * the main manuscript when `parentBranchId` is null/omitted, otherwise an
   * existing branch of the same book. Main content and other branches are not
   * changed. Duplicate or reserved names are rejected.
   * @param bookId - book id.
   * @param input - name, optional parent branch and fork anchor.
   * @returns the new branch metadata.
   */
  async createFanficBranch(bookId: string, input: CreateFanficBranchInput): Promise<FanficBranch> {
    return this.withSettledBook(bookId, async () => {
      const book = await this.requireBook(bookId)
      const name = fanficBranchName(input.name)
      const siblings = await this.readFanficBranchFiles(bookId)
      if (siblings.some(item => item.branch.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
        throw new NovelError('INVALID_INPUT', `已存在同名分支：${name}`)
      }
      const parentBranchId = input.parentBranchId ?? null
      let chapters: Chapter[]
      let baseRevision = 0
      if (parentBranchId === null) {
        chapters = []
        for (const chapterId of book.chapterIds) chapters.push(await this.requireChapter(bookId, chapterId))
      } else {
        const parent = await this.readFanficBranch(bookId, parentBranchId)
        chapters = parent.chapters.map(chapter => ({ ...chapter }))
        baseRevision = parent.branch.draftRevision
      }
      let forkAnchor: FanficBranchForkAnchor | null = null
      if (input.forkAnchor !== undefined && input.forkAnchor !== null) {
        const anchor = input.forkAnchor
        const anchored = chapters.find(chapter => chapter.id === anchor.chapterId)
        if (anchored === undefined) throw new NovelError('INVALID_INPUT', `分支起点章节不存在：${anchor.chapterId}`)
        if (!Number.isInteger(anchor.offset) || anchor.offset < 0 || anchor.offset > anchored.content.length) {
          throw new NovelError('INVALID_INPUT', '分支起点偏移超出该章节的正文范围')
        }
        forkAnchor = { chapterId: anchor.chapterId, offset: anchor.offset }
      }
      const at = input.at ?? now()
      const snapshot = await this.getOriginSnapshot(bookId)
      const branchId = `branch-${randomUUID()}`
      const branch: FanficBranch = {
        schemaVersion: 1,
        id: branchId,
        bookId,
        name,
        parentBranchId,
        originSnapshotId: snapshot?.textHash ?? null,
        baseRevision,
        forkAnchor,
        createdAt: at,
        updatedAt: at,
        draftRevision: 0,
        chapterCount: chapters.length,
        wordCount: chapters.reduce((total, chapter) => total + chapter.wordCount, 0),
      }
      await mkdir(this.fanficBranchesDir(bookId), { recursive: true })
      const revisions: FanficBranchRevision[] = chapters.map(chapter => ({
        chapterId: chapter.id,
        revision: chapter.revision,
        content: chapter.content,
        wordCount: chapter.wordCount,
        at,
        source: 'fork',
      }))
      await writeJson(this.fanficBranchFile(bookId, branchId), { schemaVersion: 1, branch, chapters, revisions } satisfies FanficBranchFile)
      return branch
    })
  }

  /**
   * Write one branch-local chapter. The branch chapter's revision is compared
   * with `baseRevision`; stale writes are rejected without changing the file.
   * A successful write bumps the chapter revision and the branch's draftRevision
   * and updates branch word statistics. Main content is never touched.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - chapter id inside the branch copy.
   * @param input - new prose and the expected branch chapter revision.
   * @returns the updated branch chapter.
   */
  async writeFanficBranchChapter(
    bookId: string,
    branchId: string,
    chapterId: string,
    input: WriteFanficBranchChapterInput,
  ): Promise<Chapter> {
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const file = await this.readFanficBranch(bookId, branchId)
      const index = file.chapters.findIndex(chapter => chapter.id === chapterId)
      const chapter = index === -1 ? undefined : file.chapters[index]
      if (chapter === undefined) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Branch ${branchId} has no chapter ${chapterId}`)
      }
      if (input.baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Branch ${branchId} chapter ${chapterId} is at revision ${chapter.revision}; re-read before writing`,
          chapter.revision,
        )
      }
      const at = input.at ?? now()
      const next: Chapter = {
        ...chapter,
        content: input.content,
        revision: chapter.revision + 1,
        wordCount: countWords(input.content),
        updatedAt: at,
      }
      const chapters = file.chapters.map((item, current) => current === index ? next : item)
      const branch: FanficBranch = {
        ...file.branch,
        draftRevision: file.branch.draftRevision + 1,
        updatedAt: at,
        wordCount: file.branch.wordCount - chapter.wordCount + next.wordCount,
      }
      const revisions: FanficBranchRevision[] = [
        ...(file.revisions ?? []),
        { chapterId, revision: next.revision, content: next.content, wordCount: next.wordCount, at, source: 'author' },
      ]
      await writeJson(this.fanficBranchFile(bookId, branchId), { schemaVersion: 1, branch, chapters, revisions } satisfies FanficBranchFile)
      return next
    })
  }

  /**
   * List stored branch chapter revisions, optionally for one chapter only.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - optional chapter filter.
   * @returns revisions ordered by chapter id then revision number ascending.
   */
  async listFanficBranchRevisions(
    bookId: string,
    branchId: string,
    chapterId?: string,
  ): Promise<FanficBranchRevision[]> {
    const file = await this.readFanficBranch(bookId, branchId)
    return [...(file.revisions ?? [])]
      .filter(item => chapterId === undefined || item.chapterId === chapterId)
      .sort((left, right) => left.chapterId.localeCompare(right.chapterId) || left.revision - right.revision)
  }

  /**
   * Restore one branch chapter to an earlier stored revision. The restore is
   * itself recorded as a new revision (source `restore`), so the pre-restore
   * content stays in history and can be restored again. A stale `baseRevision`
   * is rejected without changing the branch file.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param input - chapter id, earlier revision number, expected current revision, and optional time.
   * @returns the updated branch chapter.
   */
  async restoreFanficBranchRevision(
    bookId: string,
    branchId: string,
    input: RestoreFanficBranchRevisionInput,
  ): Promise<Chapter> {
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const file = await this.readFanficBranch(bookId, branchId)
      const index = file.chapters.findIndex(chapter => chapter.id === input.chapterId)
      const chapter = index === -1 ? undefined : file.chapters[index]
      if (chapter === undefined) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Branch ${branchId} has no chapter ${input.chapterId}`)
      }
      if (input.baseRevision !== chapter.revision) {
        throw new NovelConflictError(
          `Branch ${branchId} chapter ${input.chapterId} is at revision ${chapter.revision}; re-read before writing`,
          chapter.revision,
        )
      }
      const target = (file.revisions ?? []).find(item =>
        item.chapterId === input.chapterId && item.revision === input.revision)
      if (target === undefined) {
        throw new NovelError('INVALID_INPUT', `分支章节 ${input.chapterId} 没有可恢复的 revision ${input.revision}`)
      }
      const at = input.at ?? now()
      const next: Chapter = {
        ...chapter,
        content: target.content,
        revision: chapter.revision + 1,
        wordCount: countWords(target.content),
        updatedAt: at,
      }
      const chapters = file.chapters.map((item, current) => current === index ? next : item)
      const branch: FanficBranch = {
        ...file.branch,
        draftRevision: file.branch.draftRevision + 1,
        updatedAt: at,
        wordCount: file.branch.wordCount - chapter.wordCount + next.wordCount,
      }
      const revisions: FanficBranchRevision[] = [
        ...(file.revisions ?? []),
        {
          chapterId: input.chapterId,
          revision: next.revision,
          content: next.content,
          wordCount: next.wordCount,
          at,
          source: 'restore',
        },
      ]
      await writeJson(this.fanficBranchFile(bookId, branchId), { schemaVersion: 1, branch, chapters, revisions } satisfies FanficBranchFile)
      return next
    })
  }

  /**
   * Rename one fanfic branch without changing its chapters or revision.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param name - new display name.
   * @param at - ISO timestamp; defaults to the store clock.
   * @returns the updated branch metadata.
   */
  async renameFanficBranch(bookId: string, branchId: string, name: string, at: string = now()): Promise<FanficBranch> {
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const file = await this.readFanficBranch(bookId, branchId)
      const nextName = fanficBranchName(name)
      const siblings = await this.readFanficBranchFiles(bookId)
      if (siblings.some(item => item.branch.id !== branchId
        && item.branch.name.trim().toLocaleLowerCase() === nextName.toLocaleLowerCase())) {
        throw new NovelError('INVALID_INPUT', `已存在同名分支：${nextName}`)
      }
      if (file.branch.name === nextName) return file.branch
      const branch: FanficBranch = { ...file.branch, name: nextName, updatedAt: at }
      await writeJson(this.fanficBranchFile(bookId, branchId), {
        schemaVersion: 1,
        branch,
        chapters: file.chapters,
        ...(file.revisions === undefined ? {} : { revisions: file.revisions }),
      } satisfies FanficBranchFile)
      return branch
    })
  }

  /**
   * Delete one leaf fanfic branch. A branch that still has child branches is
   * rejected so parent links never dangle. Main manuscript is unaffected.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @returns whether a branch file was removed.
   */
  async deleteFanficBranch(bookId: string, branchId: string): Promise<boolean> {
    return this.withSettledBook(bookId, async () => {
      await this.requireBook(bookId)
      const files = await this.readFanficBranchFiles(bookId)
      if (!files.some(file => file.branch.id === branchId)) return false
      if (files.some(file => file.branch.parentBranchId === branchId)) {
        throw new NovelError('INVALID_INPUT', '该分支还有子分支，请先删除或迁移子分支')
      }
      await rm(this.fanficBranchFile(bookId, branchId), { force: true })
      return true
    })
  }

  /**
   * Check one chapter or every chapter against the book's structured canon.
   * @param bookId - book id.
   * @param chapterId - optional chapter id; omitted scans the whole book.
   * @returns deterministic issues, checked entry count, and timestamp; whole-book results also carry chapter fields and counts.
   */
  async checkCanon(bookId: string, chapterId?: string): Promise<CanonCheckResult> {
    return this.withPublishedBook(bookId, () => this.scanCanon(bookId, 'main', chapterId))
  }

  /**
   * Check one branch chapter or every branch chapter against the book's canon.
   * Branch content is scanned instead of the main manuscript; result issues
   * carry the branch chapter's id, title, and order. Canon entries themselves
   * are book-level (shared with main), and exceptions are not applied here.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - optional branch chapter id; omitted scans every branch chapter.
   * @returns deterministic issues, checked entry count, timestamp; whole-book results carry chapter counts.
   */
  async checkFanficBranchCanon(bookId: string, branchId: string, chapterId?: string): Promise<CanonCheckResult> {
    if (branchId === 'main') throw new NovelNotFoundError('BRANCH_NOT_FOUND', 'Main is not a fanfic branch')
    return this.withPublishedBook(bookId, () => this.scanCanon(bookId, branchId, chapterId))
  }

  /** Both public checks and the write-time comparison run inside the same book queue. */
  private async scanCanon(bookId: string, branchId: string, chapterId?: string): Promise<CanonCheckResult> {
    const book = await this.requireBook(bookId)
    const file = branchId === 'main' ? null : await this.readFanficBranch(bookId, branchId)
    const entries = await this.listCanon(bookId)
    const chapterCount = file?.chapters.length ?? book.chapterIds.length
    const chapters: Chapter[] = []
    if (file) {
      chapters.push(...file.chapters.filter(item => chapterId === undefined || item.id === chapterId))
      if (chapterId !== undefined && !chapters.length) {
        throw new NovelNotFoundError('CHAPTER_NOT_FOUND', `Branch ${branchId} has no chapter ${chapterId}`)
      }
    } else {
      // A confirmation must be checked against the manuscript, including after another
      // library instance wrote in the same clock tick. The search index is only a cache.
      for (const id of chapterId === undefined ? book.chapterIds : [chapterId]) {
        chapters.push(await this.readBookChapter(book, id))
      }
    }
    chapters.sort((left, right) => left.order - right.order)
    const source = {
      bookId, branchId,
      ...(file ? { branchRevision: file.branch.draftRevision } : {}),
      ...(chapterId === undefined ? {} : { chapterId }),
      chapterRevisions: Object.fromEntries(chapters.map(item => [item.id, item.revision])),
      digest: hashContent(JSON.stringify([
        bookId, branchId, chapterId, chapterCount, entries,
        chapters.map(item => [item.id, item.title, item.order, item.revision, hashContent(item.content)]),
      ])),
    }
    const result = this.evaluateCanon(entries, chapters, chapterCount, chapterId !== undefined)
    for (const issue of result.issues) this.localCanonSources.set(issue, source)
    return { ...result, source }
  }

  private evaluateCanon(
    entries: CanonEntry[], chapters: Chapter[], chapterCount: number, single: boolean,
  ): CanonCheckResult {
    const first = chapters[0]
    if (single && first) {
      return {
        issues: checkCanonEntries(entries, first.content, { chapterCount })
          .map(issue => ({
            ...issue,
            chapterId: first.id,
            chapterTitle: first.title,
            chapterOrder: first.order,
          })),
        checkedEntries: entries.length,
        checkedAt: now(),
      }
    }
    const issues = checkCanonEntries(entries, '', {
      includeProseConflicts: false,
      chapterCount,
    })
    let checkedChapters = 0
    let truncated = false
    for (const chapter of chapters) {
      checkedChapters += 1
      for (const issue of checkCanonEntries(entries, chapter.content, { includeCanonConflicts: false })) {
        if (issues.length >= MAX_BOOK_CANON_ISSUES) {
          truncated = true
          break
        }
        issues.push({
          ...issue,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          chapterOrder: chapter.order,
        })
      }
      if (truncated) break
    }
    if (!truncated) {
      for (const issue of checkChapterDateOrder(chapters)) {
        if (issues.length >= MAX_BOOK_CANON_ISSUES) {
          truncated = true
          break
        }
        issues.push(issue)
      }
    }
    issues.sort((left, right) => {
      if (left.chapterOrder === undefined && right.chapterOrder !== undefined) return -1
      if (left.chapterOrder !== undefined && right.chapterOrder === undefined) return 1
      if (left.chapterOrder !== undefined && right.chapterOrder !== undefined
        && left.chapterOrder !== right.chapterOrder) return left.chapterOrder - right.chapterOrder
      if (left.severity !== right.severity) return left.severity === 'warning' ? -1 : 1
      return left.message.localeCompare(right.message)
    })
    return {
      issues,
      checkedEntries: entries.length,
      checkedAt: now(),
      checkedChapters,
      fullBook: true,
      ...(truncated ? { truncated: true } : {}),
    }
  }

  /**
   * Delete one canon entry.
   * @param bookId - book id.
   * @param entryId - canon entry id.
   */
  async deleteCanon(bookId: string, entryId: string): Promise<void> {
    return this.withSettledBook(bookId, async () => {
      const list = await this.listCanon(bookId)
      const next = list.filter(entry => entry.id !== entryId)
      if (next.length === list.length) throw new NovelNotFoundError('CANON_NOT_FOUND', entryId)
      await writeJson(this.canonFile(bookId), next)
    })
  }
}
