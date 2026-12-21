import { describe, expect, it } from 'vitest'
import {
  clearLibraryRoot, libraryToRestore, readLibraryRoot, saveLibraryRoot, type LibraryRootStorage,
} from '../src/client/library-root.ts'

function memoryStorage(): LibraryRootStorage & { readonly values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
  }
}

describe('library root', () => {
  it('round-trips a saved library root', () => {
    const storage = memoryStorage()
    saveLibraryRoot(storage, 'D:/books')
    expect(readLibraryRoot(storage)).toBe('D:/books')
    clearLibraryRoot(storage)
    expect(readLibraryRoot(storage)).toBeNull()
  })

  it('does nothing without browser storage', () => {
    expect(readLibraryRoot(undefined)).toBeNull()
    expect(() => { saveLibraryRoot(undefined, 'D:/books') }).not.toThrow()
    expect(() => { clearLibraryRoot(undefined) }).not.toThrow()
  })

  it('restores only when the host has no library yet', () => {
    expect(libraryToRestore(false, 'D:/books')).toBe('D:/books')
    expect(libraryToRestore(true, 'D:/books')).toBeNull()
    expect(libraryToRestore(false, null)).toBeNull()
    expect(libraryToRestore(false, '   ')).toBeNull()
  })
})
