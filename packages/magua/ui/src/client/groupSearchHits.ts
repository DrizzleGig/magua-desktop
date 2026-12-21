/** Group full-book search hits by chapter for a compact result list. */
import type { BookSearchHit } from '@magua/api-novel/types'

/** One chapter's matching hits, in book order. */
export interface SearchHitGroup {
  readonly chapterId: string
  readonly chapterTitle: string
  readonly order: number
  readonly hits: BookSearchHit[]
}

/**
 * Group hits by chapter without reordering chapters.
 * @param hits - search hits in book order.
 * @returns one group per chapter, in first-hit order.
 */
export function groupSearchHits(hits: readonly BookSearchHit[]): SearchHitGroup[] {
  const groups = new Map<string, SearchHitGroup>()
  for (const hit of hits) {
    const existing = groups.get(hit.chapterId)
    if (existing === undefined) {
      groups.set(hit.chapterId, {
        chapterId: hit.chapterId,
        chapterTitle: hit.chapterTitle,
        order: hit.order,
        hits: [hit],
      })
    } else {
      existing.hits.push(hit)
    }
  }
  return [...groups.values()]
}
