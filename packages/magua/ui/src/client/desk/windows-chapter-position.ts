import type { Chapter } from '@magua/novel-core/types'

/** A fallback for Chromium localStorage writes still buffered when the
 * Windows process is terminated. Partitioned by the desktop application. */
export function savedPosition(chapter: Chapter, cursor: number) {
  if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > chapter.content.length) return
  return {
    book: chapter.bookId, chapter: chapter.id, created: chapter.createdAt,
    revision: chapter.revision, updated: chapter.updatedAt, length: chapter.content.length, cursor,
  }
}

export function positionFor(chapter: Chapter, data: unknown) {
  if (!data || typeof data !== 'object' || !('cursor' in data) || typeof data.cursor !== 'number') return
  const expected = savedPosition(chapter, data.cursor)
  if (expected && Object.entries(expected).every(([k, v]) => Reflect.get(data, k) === v)) return expected.cursor
}

/** No chapter text or title enters the record. Failure leaves ordinary
 * position restoration and the independent recovery journal untouched. */
export async function windowsPosition(chapter: Chapter, cursor?: number): Promise<number | undefined> {
  if (typeof indexedDB === 'undefined') return
  const record = cursor === undefined ? undefined : savedPosition(chapter, cursor)
  if (cursor !== undefined && !record) return
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('magua-novel-windows-position', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('positions')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<number | undefined>((resolve, reject) => {
      const tx = record ? db.transaction('positions', 'readwrite', { durability: 'strict' })
        : db.transaction('positions', 'readonly')
      const table = tx.objectStore('positions')
      const key = [chapter.bookId, chapter.id]
      let result: number | undefined
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error)
      if (record) {
        table.put(record, key)
      } else {
        const request = table.get(key)
        request.onsuccess = () => { result = positionFor(chapter, request.result) }
      }
    })
  } finally {
    db.close()
  }
}
