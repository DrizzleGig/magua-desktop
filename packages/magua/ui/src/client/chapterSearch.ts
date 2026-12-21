/** Client-side chapter filtering for long books. */
import type { ChapterMeta } from '@magua/novel-core/types'

/**
 * Filter chapters by a title/volume substring and an optional volume.
 * @param chapters - chapters in book order.
 * @param query - case-insensitive substring matched against title and volume.
 * @param volume - exact volume heading, or an empty string for all volumes.
 * @returns matching chapters in their original order.
 */
export function filterChapters(
  chapters: readonly ChapterMeta[],
  query: string,
  volume: string,
): ChapterMeta[] {
  const needle = query.trim().toLocaleLowerCase()
  return chapters.filter((chapter) => {
    if (volume !== '' && (chapter.volume ?? '') !== volume) return false
    if (needle === '') return true
    return `${chapter.title} ${chapter.volume ?? ''}`.toLocaleLowerCase().includes(needle)
  })
}
