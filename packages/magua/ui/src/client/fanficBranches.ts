/** Author-created fan-fiction branch ids, stored per book in local storage. */
import type { CanonException } from '@magua/api-novel/types'

/** Storage key holding every book's registered fan-fiction branch ids. */
export const FANFIC_BRANCHES_STORAGE_KEY = 'magua.fanfic.branches'

/** Branch id every book always offers. */
export const MAIN_FANFIC_BRANCH = 'main'

/** Longest accepted branch name, counted after trimming. */
export const FANFIC_BRANCH_NAME_MAX_LENGTH = 48

/** Current shape of the stored document. */
const FANFIC_BRANCHES_SCHEMA_VERSION = 1

// Branch ids are stored in exception records and used as React keys and select values.
const BRANCH_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u

/** Minimal storage surface used here; the browser's localStorage satisfies it. */
export interface FanficBranchesStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Registered branch ids per book, each list starting with `main`. */
export type FanficBranchRegistry = Record<string, string[]>

/** Reason a candidate branch name was rejected. */
export type FanficBranchNameError = 'empty' | 'reserved' | 'duplicate' | 'invalid'

/** Validation result for a candidate branch name. */
export type FanficBranchNameCheck =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly reason: FanficBranchNameError }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Tell whether a branch id names the shared default branch, ignoring case and
 * surrounding whitespace.
 * @param id - branch id to test.
 * @returns true for `main` in any casing.
 */
export function isMainFanficBranch(id: string): boolean {
  return id.trim().toLowerCase() === MAIN_FANFIC_BRANCH
}

/**
 * Canonicalize a stored or derived branch id list. The result always starts with
 * `main`; non-strings, blank values, overlong values, and control characters are
 * dropped; ids are trimmed and deduplicated case-insensitively in first-seen order.
 * @param values - untrusted branch ids from storage, props, or exception records.
 * @returns a fresh list that always contains `main` exactly once.
 */
export function sanitizeFanficBranchIds(values: readonly unknown[]): string[] {
  const others: string[] = []
  const seen = new Set<string>([MAIN_FANFIC_BRANCH])
  for (const value of values) {
    if (typeof value !== 'string') continue
    const id = value.trim()
    if (id === '' || id.length > FANFIC_BRANCH_NAME_MAX_LENGTH) continue
    if (BRANCH_CONTROL_CHARACTERS.test(id)) continue
    const key = id.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    others.push(id)
  }
  return [MAIN_FANFIC_BRANCH, ...others]
}

/**
 * Check a name typed by the author before registering it as a branch id.
 * `main` is reserved in any case and surrounding whitespace is ignored; existing
 * ids are compared case-insensitively using the same trimmed form.
 * @param raw - text from the new-branch input.
 * @param existing - branch ids already available for the book.
 * @returns the trimmed id, or the reason the name cannot be used.
 */
export function checkFanficBranchName(raw: string, existing: readonly string[]): FanficBranchNameCheck {
  const id = raw.trim()
  if (id === '') return { ok: false, reason: 'empty' }
  if (isMainFanficBranch(id)) return { ok: false, reason: 'reserved' }
  if (id.length > FANFIC_BRANCH_NAME_MAX_LENGTH || BRANCH_CONTROL_CHARACTERS.test(id)) {
    return { ok: false, reason: 'invalid' }
  }
  const key = id.toLowerCase()
  for (const item of existing) {
    if (typeof item === 'string' && item.trim().toLowerCase() === key) return { ok: false, reason: 'duplicate' }
  }
  return { ok: true, id }
}

/**
 * Parse the stored branch document. A document without `schemaVersion` is read as
 * the older bare map of book id to branch ids; unrecognized versions, malformed
 * JSON, and non-object books read as an empty registry. Book entries without a
 * user-created branch (only `main`, empty, or invalid values) are omitted.
 * @param raw - raw localStorage string, or null when nothing was stored.
 * @returns the valid registered branches for each book.
 */
export function parseFanficBranches(raw: string | null): FanficBranchRegistry {
  if (raw === null) return {}
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    // Corrupt or truncated JSON reads as an empty registry.
    return {}
  }
  if (!isRecord(decoded)) return {}
  let books: Record<string, unknown>
  if (Object.prototype.hasOwnProperty.call(decoded, 'schemaVersion')) {
    if (decoded.schemaVersion !== FANFIC_BRANCHES_SCHEMA_VERSION || !isRecord(decoded.books)) return {}
    books = decoded.books
  } else {
    books = decoded
  }
  const registry: FanficBranchRegistry = {}
  for (const [bookId, ids] of Object.entries(books)) {
    if (bookId.trim() === '' || !Array.isArray(ids)) continue
    const sanitized = sanitizeFanficBranchIds(ids)
    if (sanitized.length > 1) registry[bookId] = sanitized
  }
  return registry
}

/**
 * Read one book's registered branches, always including `main`. Missing, corrupt,
 * or unreadable storage reads as `['main']`.
 * @param storage - local storage holding the registry, or null when unavailable.
 * @param bookId - book whose branches are wanted.
 * @returns available branch ids for the book, starting with `main`.
 */
export function loadFanficBranches(
  storage: FanficBranchesStorage | null | undefined,
  bookId: string,
): string[] {
  if (storage === null || storage === undefined || bookId.trim() === '') return [MAIN_FANFIC_BRANCH]
  let raw: string | null
  try {
    raw = storage.getItem(FANFIC_BRANCHES_STORAGE_KEY)
  } catch {
    // Blocked storage behaves like no stored branches.
    return [MAIN_FANFIC_BRANCH]
  }
  return parseFanficBranches(raw)[bookId] ?? [MAIN_FANFIC_BRANCH]
}

/**
 * Persist one book's branch ids while keeping other books' entries. The ids are
 * sanitized before writing. Storage failures are reported instead of thrown so
 * callers can keep the previous selection and show a safe error.
 * @param storage - local storage holding the registry, or null when unavailable.
 * @param bookId - book whose branches are being saved.
 * @param ids - branch ids to persist for the book.
 * @returns the sanitized list that was written, or null when the write failed.
 */
export function saveFanficBranches(
  storage: FanficBranchesStorage | null | undefined,
  bookId: string,
  ids: readonly string[],
): string[] | null {
  if (storage === null || storage === undefined || bookId.trim() === '') return null
  try {
    const registry = parseFanficBranches(storage.getItem(FANFIC_BRANCHES_STORAGE_KEY))
    const next = sanitizeFanficBranchIds(ids)
    registry[bookId] = next
    storage.setItem(FANFIC_BRANCHES_STORAGE_KEY, JSON.stringify({
      schemaVersion: FANFIC_BRANCHES_SCHEMA_VERSION,
      books: registry,
    }))
    return next
  } catch {
    // Unavailable or full storage: the caller keeps its previous state.
    return null
  }
}

/**
 * Collect the branch ids a book can show: `main`, registered ids, and branches
 * that only appear on exception records. The result is sanitized and deduplicated.
 * @param registered - branch ids loaded from storage for the book.
 * @param exceptions - every exception record of the book, across branches.
 * @returns available branch ids for the book, starting with `main`.
 */
export function availableFanficBranches(
  registered: readonly string[],
  exceptions: readonly CanonException[],
): string[] {
  return sanitizeFanficBranchIds([
    ...registered,
    ...exceptions.map(exception => exception.branchId),
  ])
}

/**
 * Read the renderer's localStorage without throwing when the browser denies access.
 * @returns the storage object, or null when it is undefined or its getter throws.
 */
export function browserFanficBranchesStorage(): FanficBranchesStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    // Privacy settings can deny the localStorage getter itself.
    return null
  }
}
