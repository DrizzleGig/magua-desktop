/** Chromium can postpone Local Storage writes past the next encrypted upload.
 * Use the current account's novel partition only. A committed transaction is
 * required before issuing an RPC that depends on a new index or receipt.
 */
type Local = Pick<Storage, 'getItem' | 'setItem'>
const storeName = 'checkpoints'

function openPartition(factory: IDBFactory, key: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(key, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

async function transaction(factory: IDBFactory, key: string, update?: { expected: string | null; value: string }) {
  const database = await openPartition(factory, key)
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const tx = update
        ? database.transaction(storeName, 'readwrite', { durability: 'strict' })
        : database.transaction(storeName, 'readonly')
      const store = tx.objectStore(storeName)
      const read = store.get(key)
      let previous: string | null = null
      read.onsuccess = () => {
        previous = read.result ?? null
        if (previous !== null && typeof previous !== 'string') return tx.abort()
        if (!update) return
        if (previous !== update.expected) return tx.abort()
        store.put(update.value, key)
      }
      tx.onabort = () => reject(tx.error ?? Error('changed'))
      tx.oncomplete = () => resolve(previous)
    })
  } finally {
    database.close()
  }
}

/**
 * Open only the active desktop novel partition. Each write checks its predecessor.
 * @param store - Caller storage, isolated by shelf and account.
 * @param key - Revision and receipt index in the legacy storage.
 * @param platform - Desktop runtime matching the caller.
 * @returns The current durable index and a conditional writer, or undefined outside the renderer.
 */
export async function desktopSyncIndex(store: Local, key: string, platform: 'win32' | 'darwin') {
  if (typeof document === 'undefined' || document.documentElement.dataset.platform !== platform ||
      store !== window.localStorage) return undefined
  const factory = window.indexedDB
  let current = await transaction(factory, key)
  return {
    initial: current,
    async write(value: string) {
      if (current === value) {
        if (await transaction(factory, key) !== current) throw Error('changed')
        return
      }
      await transaction(factory, key, { expected: current, value })
      current = value
    },
  }
}
