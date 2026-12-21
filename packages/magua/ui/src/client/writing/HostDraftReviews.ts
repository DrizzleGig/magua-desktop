/** Share one reconnecting Host subscription among the visible readers of each chapter. */
import type { Context } from '@deepseek-ai/cordis'
import type { DraftReviewSnapshot } from '@magua/novel-core/types'
import { DraftReviews } from './draftReviews.ts'

interface Subscription {
  count: number
  closed?: boolean
  connected: boolean
  close(): void
}

/** The Host owns committed changes. The existing review reader owns read deduplication and invalidation. */
export class HostDraftReviews extends DraftReviews {
  private readonly subscriptions = new Map<string, Subscription>()

  /**
   * @param remote - this workspace's Remote connection.
   * @param read - authoritative snapshot reader.
   */
  constructor(private readonly remote: Context['remote'], read: (book: string, chapter: string) => Promise<DraftReviewSnapshot>) {
    super(read)
  }

  /**
   * @param book - chapter owner.
   * @param chapter - watched id.
   * @param refresh - invalidate the view's local presentation.
   * @returns release function for this reader only.
   */
  override watch(book: string, chapter: string, refresh: () => void): () => void {
    const release = super.watch(book, chapter, refresh)
    const key = JSON.stringify([book, chapter])
    const current = this.subscriptions.get(key) ?? this.connect(book, chapter)
    this.subscriptions.set(key, current)
    current.count++
    return () => {
      release()
      if (--current.count === 0) {
        this.subscriptions.delete(key)
        current.close()
      }
    }
  }

  /**
   * A failed or uncertain RPC still needs reconciliation even if no publish took place.
   * @param book - chapter owner.
   * @param chapter - affected id.
   * @param confirmed - an ordinary acknowledged write has its own Host signal.
   */
  settled(book: string, chapter: string, confirmed: boolean): void {
    if (!confirmed || !this.subscriptions.get(JSON.stringify([book, chapter]))?.connected) this.changed(book, chapter)
  }

  private connect(book: string, chapter: string): Subscription {
    const subscription: Subscription = { count: 0, connected: false, close: () => {} }
    if (typeof this.remote.$stream !== 'function') return subscription
    const stream = this.remote.$stream<boolean>({
      name: 'Magua draft reviews',
      open: signal => this.remote.novel.watchDraftReviews(book, chapter, signal),
      ended: () => new Error('Draft review subscription ended'),
      carrierFailed: () => {
        if (subscription.closed) return
        subscription.connected = false
        this.changed(book, chapter)
      },
    })
    subscription.close = () => {
      if (subscription.closed) return
      subscription.closed = true
      void stream.dispose().catch((error: unknown) => console.warn('magua.ui: review stream cleanup failed', error))
    }
    void (async () => {
      for await (const frame of stream) {
        if (subscription.closed || stream.signal.aborted || frame.signal.aborted) continue
        if (frame.value !== true) throw new Error('Invalid draft review notification')
        // Including the opening signal closes the gap between initial read and registration.
        subscription.connected = true
        this.changed(book, chapter)
        frame.accept()
      }
    })().catch((error: unknown) => {
      if (subscription.closed || subscription.count === 0) return
      subscription.connected = false
      this.changed(book, chapter)
      console.warn('magua.ui: review notifications unavailable', error)
    })
    return subscription
  }

  /** Close any streams still mounted when the workspace is torn down. */
  dispose(): void {
    for (const item of this.subscriptions.values()) item.close()
    this.subscriptions.clear()
  }
}
