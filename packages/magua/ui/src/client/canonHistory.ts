/** Local history of whole-book canon checks, capped per book. */
import type { CanonIssue } from '@magua/api-novel/types'

/** Number of whole-book checks kept per book. */
export const CANON_HISTORY_LIMIT = 5

/** Storage key holding every book's check history. */
export const CANON_HISTORY_STORAGE_KEY = 'magua.canon.history'

/** Minimal storage surface used here; the browser's localStorage satisfies it. */
export interface CanonHistoryStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** One recorded whole-book check, including the issues needed to view it again. */
export interface CanonHistoryEntry {
  readonly id: string
  readonly checkedAt: string
  readonly checkedChapters: number
  readonly checkedEntries: number
  readonly truncated: boolean
  readonly issues: readonly CanonIssue[]
}

interface StoredHistory {
  readonly schemaVersion: 1
  readonly books: Record<string, CanonHistoryEntry[]>
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
}

function isIssue(value: unknown): value is CanonIssue {
  const item = record(value)
  return item !== null
    && typeof item.kind === 'string'
    && (item.severity === 'warning' || item.severity === 'info')
    && typeof item.message === 'string'
}

function isEntry(value: unknown): value is CanonHistoryEntry {
  const item = record(value)
  if (item === null) return false
  return typeof item.id === 'string'
    && typeof item.checkedAt === 'string'
    && typeof item.checkedChapters === 'number'
    && typeof item.checkedEntries === 'number'
    && typeof item.truncated === 'boolean'
    && Array.isArray(item.issues)
    && item.issues.every(isIssue)
}

function parseStored(raw: string | null): StoredHistory {
  if (raw === null) return { schemaVersion: 1, books: {} }
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    return { schemaVersion: 1, books: {} }
  }
  const stored = record(decoded)
  if (stored === null || stored.schemaVersion !== 1) return { schemaVersion: 1, books: {} }
  const books = record(stored.books)
  if (books === null) return { schemaVersion: 1, books: {} }
  const valid: Record<string, CanonHistoryEntry[]> = {}
  for (const [bookId, entries] of Object.entries(books)) {
    if (!Array.isArray(entries)) continue
    valid[bookId] = entries.filter(isEntry).slice(0, CANON_HISTORY_LIMIT)
  }
  return { schemaVersion: 1, books: valid }
}

/**
 * Read one book's saved whole-book checks, newest first.
 * @param storage - local storage holding the history document.
 * @param bookId - book whose checks are wanted.
 * @returns valid entries capped at the history limit; corrupt storage reads as empty.
 */
export function loadCanonHistory(storage: CanonHistoryStorage, bookId: string): CanonHistoryEntry[] {
  return parseStored(storage.getItem(CANON_HISTORY_STORAGE_KEY)).books[bookId] ?? []
}

/**
 * Prepend one check and persist the capped history for its book.
 * @param storage - local storage holding the history document.
 * @param bookId - book that was checked.
 * @param entry - completed check to record; an existing entry with the same id is replaced.
 * @returns the in-memory history to show even when the write fails (for example when quota is full).
 */
export function saveCanonHistory(
  storage: CanonHistoryStorage,
  bookId: string,
  entry: CanonHistoryEntry,
): CanonHistoryEntry[] {
  const stored = parseStored(storage.getItem(CANON_HISTORY_STORAGE_KEY))
  const next = [entry, ...(stored.books[bookId] ?? []).filter(item => item.id !== entry.id)]
    .slice(0, CANON_HISTORY_LIMIT)
  stored.books[bookId] = next
  try {
    storage.setItem(CANON_HISTORY_STORAGE_KEY, JSON.stringify(stored))
  } catch {
    // A full or read-only storage keeps this session's history in memory.
  }
  return next
}
