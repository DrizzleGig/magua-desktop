/** Character range helpers for locating a search hit in the editor. */

/** Clamped selection range inside the current chapter text. */
export interface MatchRange {
  readonly start: number
  readonly end: number
}

/**
 * Clamp a search hit to the editor's current text.
 * @param offset - hit offset from the search result.
 * @param length - query length.
 * @param contentLength - current chapter length.
 * @returns a valid start/end range, never outside the text.
 */
export function matchRange(offset: number, length: number, contentLength: number): MatchRange {
  const max = Math.max(0, Math.trunc(contentLength))
  const start = Math.min(Math.max(0, Math.trunc(offset)), max)
  const end = Math.min(max, start + Math.max(0, Math.trunc(length)))
  return { start, end }
}

/**
 * Clamp a previous/next step over one chapter's search matches.
 * @param index - current zero-based match index.
 * @param total - number of matches in the chapter.
 * @param step - -1 for previous, 1 for next.
 * @returns the bounded index, or 0 when there are no matches.
 */
export function stepMatchIndex(index: number, total: number, step: number): number {
  if (!Number.isInteger(total) || total <= 0) return 0
  return Math.min(Math.max(Math.trunc(index) + Math.trunc(step), 0), total - 1)
}
