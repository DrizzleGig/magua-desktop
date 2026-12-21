/** Unsaved branch-prose drafts stored in the current workspace's renderer storage. */

/** Storage key prefix for one unsaved branch chapter (book/branch/chapter are encoded). */
export const FANFIC_BRANCH_DRAFT_STORAGE_PREFIX = 'magua.fanfic.branchDraft.'

/** Minimal storage face used by the branch draft guard. */
export interface FanficBranchDraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * Build one unambiguous draft key for a branch chapter.
 * @param bookId - owning book id.
 * @param branchId - branch id.
 * @param chapterId - branch chapter id.
 * @returns a storage key safe for arbitrary ids.
 */
export function fanficBranchDraftKey(bookId: string, branchId: string, chapterId: string): string {
  return `${FANFIC_BRANCH_DRAFT_STORAGE_PREFIX}${encodeURIComponent(bookId)}/${encodeURIComponent(branchId)}/${encodeURIComponent(chapterId)}`
}

/**
 * Return the browser's localStorage when it is readable.
 * @returns the storage object, or undefined outside a browser / when access throws.
 */
export function browserFanficBranchDraftStorage(): FanficBranchDraftStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/**
 * Read an unsaved draft; an absent or unreadable value is null, while an empty
 * saved draft remains an empty string (it is still a deliberate edit).
 * @param storage - browser storage or undefined.
 * @param bookId - owning book id.
 * @param branchId - branch id.
 * @param chapterId - branch chapter id.
 * @returns the stored draft, or null when none exists.
 */
export function loadFanficBranchDraft(
  storage: FanficBranchDraftStorage | undefined,
  bookId: string,
  branchId: string,
  chapterId: string,
): string | null {
  if (storage === undefined) return null
  try {
    return storage.getItem(fanficBranchDraftKey(bookId, branchId, chapterId))
  } catch {
    return null
  }
}

/**
 * Persist an unsaved branch edit. Writes are verified by reading back.
 * @param storage - browser storage or undefined.
 * @param bookId - owning book id.
 * @param branchId - branch id.
 * @param chapterId - branch chapter id.
 * @param text - current unsaved prose.
 * @returns true when the draft was stored and read back unchanged.
 */
export function saveFanficBranchDraft(
  storage: FanficBranchDraftStorage | undefined,
  bookId: string,
  branchId: string,
  chapterId: string,
  text: string,
): boolean {
  if (storage === undefined) return false
  try {
    const key = fanficBranchDraftKey(bookId, branchId, chapterId)
    storage.setItem(key, text)
    return storage.getItem(key) === text
  } catch {
    return false
  }
}

/**
 * Drop one saved draft after the branch content was saved, restored or discarded.
 * @param storage - browser storage or undefined.
 * @param bookId - owning book id.
 * @param branchId - branch id.
 * @param chapterId - branch chapter id.
 */
export function clearFanficBranchDraft(
  storage: FanficBranchDraftStorage | undefined,
  bookId: string,
  branchId: string,
  chapterId: string,
): void {
  if (storage === undefined) return
  try {
    storage.removeItem(fanficBranchDraftKey(bookId, branchId, chapterId))
  } catch {
    // The live draft stays in the editor; an unavailable storage cannot remove it.
  }
}
