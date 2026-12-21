/** Persisted author library root, so a restarted app reopens the last library. */
export const LIBRARY_ROOT_KEY = 'magua.libraryRoot'

/** Minimal storage face the library-root helpers need; absent outside a browser. */
export interface LibraryRootStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * @param storage - browser localStorage, or undefined outside the client.
 * @returns the saved library root, if any.
 */
export function readLibraryRoot(storage: LibraryRootStorage | undefined): string | null {
  return storage?.getItem(LIBRARY_ROOT_KEY) ?? null
}

/**
 * @param storage - browser localStorage, or undefined outside the client.
 * @param root - the author-selected library directory.
 */
export function saveLibraryRoot(storage: LibraryRootStorage | undefined, root: string): void {
  storage?.setItem(LIBRARY_ROOT_KEY, root)
}

/**
 * Forget a library root that no longer opens.
 * @param storage - browser localStorage, or undefined outside the client.
 */
export function clearLibraryRoot(storage: LibraryRootStorage | undefined): void {
  storage?.removeItem(LIBRARY_ROOT_KEY)
}

/**
 * Decide whether the first status load should reopen a remembered library.
 * @param ready - whether the host already has a library open.
 * @param saved - the remembered root, if any.
 * @returns the root to open, or null.
 */
export function libraryToRestore(ready: boolean, saved: string | null): string | null {
  if (ready || saved === null) return null
  return saved.trim() === '' ? null : saved
}
