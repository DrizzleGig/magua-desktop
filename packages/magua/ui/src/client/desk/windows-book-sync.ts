import type { Book } from '@magua/novel-core/types'

/**
 * Owned by one signed-in Windows account view. Full scans still run on
 * startup, manual sync, a save, a changed book or after one minute.
 */
export class WindowsBookWatch {
  private confirmed: { signature: string; revision: number; checkedAt: number } | undefined

  matches(signature: string, revision: number) {
    const last = this.confirmed
    return !!last && last.signature === signature && last.revision === revision &&
      performance.now() - last.checkedAt < 60_000
  }

  confirm(signature: string, revision: number) {
    this.confirmed = { signature, revision, checkedAt: performance.now() }
  }

  invalidate() { this.confirmed = undefined }
}

/** Chapter publication updates the book timestamp, counts and ordered ids. */
export function librarySignature(books: readonly Book[]) {
  return JSON.stringify(books.filter(b => !b.archived && !b.sourceHash).map(b =>
    [b.id, b.title, b.updatedAt, b.wordCount, b.chapterCount, b.chapterIds]))
}

export interface WindowsPolling {
  watch: WindowsBookWatch
  probe(revision: number): Promise<number>
  allowProbe: boolean
}
