/** Decide the next search-match step across loaded pages. */

/** One navigation step over loaded search hits. */
export type SearchNavigation =
  | { readonly kind: 'hit'; readonly index: number }
  | { readonly kind: 'load'; readonly offset: number }
  | { readonly kind: 'none' }

/**
 * Compute the next match position.
 * @param index - current position in the loaded hits.
 * @param loaded - number of loaded hits.
 * @param total - total hits in the book.
 * @param delta - +1 for next, -1 for previous.
 * @returns the next loaded index, a page to load, or nothing at the boundary.
 */
export function searchStep(index: number, loaded: number, total: number, delta: number): SearchNavigation {
  const next = index + delta
  if (next < 0) return { kind: 'none' }
  if (next >= loaded) {
    if (loaded >= total) return { kind: 'none' }
    return { kind: 'load', offset: loaded }
  }
  return { kind: 'hit', index: next }
}
