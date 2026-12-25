import { desktopSyncIndex } from './desktop-sync-index.ts'

/**
 * @param store - The active novel storage partition.
 * @param key - Its receipt index name.
 * @returns A durable writer on mac desktop only.
 */
export function macSyncIndex(store: Pick<Storage, 'getItem' | 'setItem'>, key: string) {
  return desktopSyncIndex(store, key, 'darwin')
}
