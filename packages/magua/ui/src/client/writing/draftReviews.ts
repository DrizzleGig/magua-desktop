/** Workspace-local chapter review reads. Only pending requests retain a response. */
import type { Chapter, Draft, DraftReviewSnapshot } from '@magua/novel-core/types'
import { isDraftStale } from '../draft-diff.ts'

/** The minimum address a tool card may supply to the writing panel. */
export type DraftTarget = Pick<Draft, 'bookId' | 'chapterId' | 'id'>

/**
 * Compare the selected target and the text the author actually reviewed.
 * @param candidate - current persisted record or reply.
 * @param reviewed - candidate captured when the author confirmed.
 * @returns whether the reply is about the exact reviewed proposal.
 */
export function matchesReview(candidate: Draft, reviewed: Draft): boolean {
  return candidate.bookId === reviewed.bookId && candidate.chapterId === reviewed.chapterId
    && candidate.id === reviewed.id && candidate.baseRevision === reviewed.baseRevision && candidate.content === reviewed.content
}

/**
 * Evaluate one proposal for either presentation and for the confirmation handler.
 * @param chapter - verified saved chapter, never the unsaved text.
 * @param draft - candidate being presented.
 * @returns target, version and eligibility for the two decisions.
 */
export function reviewEligibility(chapter: Chapter, draft: Draft): {
  owned: boolean
  stale: boolean
  apply: boolean
  discard: boolean
} {
  const owned = draft.bookId === chapter.bookId && draft.chapterId === chapter.id
  const valid = Number.isSafeInteger(draft.baseRevision) && draft.baseRevision >= 1
  const stale = !valid || isDraftStale(draft, chapter)
  const proposed = owned && valid && draft.status === 'proposed'
  return { owned, stale, apply: proposed && !stale, discard: proposed }
}

interface PendingRead {
  readonly response: Promise<DraftReviewSnapshot>
  invalidated: boolean
}

/** A workspace shares only simultaneous reads. An invalidation also supersedes any older response. */
export class DraftReviews {
  private library = 0
  private readonly reads = new Map<string, PendingRead>()
  private readonly listeners = new Map<string, Set<() => void>>()

  constructor(private readonly fetch: (bookId: string, chapterId: string) => Promise<DraftReviewSnapshot>) {}

  /**
   * Read one chapter, waiting for fresh data if a mutation overtakes the read.
   * @param bookId - selected book.
   * @param chapterId - selected chapter.
   * @returns the live chapter and its candidates from a single read.
   */
  async read(bookId: string, chapterId: string): Promise<DraftReviewSnapshot> {
    const key = JSON.stringify([bookId, chapterId])
    const library = this.library
    const request = this.reads.get(key) ?? { response: this.fetch(bookId, chapterId), invalidated: false }
    this.reads.set(key, request)
    try {
      const result = await request.response
      if (!request.invalidated) {
        if (result.chapter.id !== chapterId || result.chapter.bookId !== bookId
          || result.drafts.some(row => row.bookId !== bookId || row.chapterId !== chapterId)) {
          throw new Error('Inconsistent draft review')
        }
        return result
      }
    } catch (failure) {
      if (!request.invalidated) throw failure
    } finally {
      if (this.reads.get(key) === request) this.reads.delete(key)
    }
    if (library !== this.library) throw new Error('Library changed during draft review')
    return this.read(bookId, chapterId)
  }

  /**
   * Observe writes to one chapter while a card or panel is mounted.
   * @param bookId - selected book.
   * @param chapterId - selected chapter.
   * @param refresh - schedule a fresh read and invalidate any old confirmation.
   * @returns unsubscribe this observer.
   */
  watch(bookId: string, chapterId: string, refresh: () => void): () => void {
    const key = JSON.stringify([bookId, chapterId])
    const readers = this.listeners.get(key) ?? new Set<() => void>()
    readers.add(refresh)
    this.listeners.set(key, readers)
    return () => {
      readers.delete(refresh)
      if (!readers.size) this.listeners.delete(key)
    }
  }

  private invalidate(key: string): void {
    const pending = this.reads.get(key)
    if (pending) {
      pending.invalidated = true
      this.reads.delete(key)
    }
    for (const refresh of this.listeners.get(key) ?? []) {
      try {
        refresh()
      } catch (failure) {
        console.warn('magua.ui: review observer failed', failure)
      }
    }
  }

  /**
   * Recheck even rejected writes, since the original receipt may have been lost.
   * @param bookId - affected book.
   * @param chapterId - affected chapter.
   */
  changed(bookId: string, chapterId: string): void {
    this.invalidate(JSON.stringify([bookId, chapterId]))
  }

  /** The Host opened another library. Invalidate all requests issued against the previous one. */
  reset(): void {
    this.library += 1
    for (const key of new Set([...this.reads.keys(), ...this.listeners.keys()])) this.invalidate(key)
  }
}
