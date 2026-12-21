/** Fixed-height layout and viewport window for the chapter list. */

/** Estimated chapter row heights for one, two and three title lines, in pixels. */
export const CHAPTER_ROW_HEIGHTS = [42, 60, 80] as const

/** Height of one default chapter row (two title lines) in pixels. */
export const CHAPTER_ROW_HEIGHT = CHAPTER_ROW_HEIGHTS[1]

/** Height of one volume label including its margins, in pixels. */
export const CHAPTER_VOLUME_HEIGHT = 24

/** Extra rows rendered above and below the viewport. */
export const CHAPTER_OVERSCAN = 6

/** Estimated CJK characters that fit on one title line. */
const TITLE_LINE_UNITS = 13

/** One chapter position in the virtual list. */
export interface ChapterLayout {
  readonly offsets: readonly number[]
  readonly heights: readonly number[]
  readonly totalHeight: number
}

/** Inclusive start and exclusive end of the rendered chapter slice. */
export interface ChapterWindow {
  readonly start: number
  readonly end: number
}

/**
 * Estimate how many lines a chapter title occupies (1–3).
 * ASCII characters count as roughly half a CJK character.
 * @param title - chapter title; missing titles keep the two-line default.
 * @returns estimated line count.
 */
export function chapterTitleLines(title: string | undefined): number {
  if (title === undefined) return 2
  let units = 0
  for (const character of title) {
    units += /^[\u0000-\u00ff]$/u.test(character) ? 0.55 : 1
  }
  return Math.min(3, Math.max(1, Math.ceil(units / TITLE_LINE_UNITS)))
}

/**
 * Lay out chapters, preferring measured row content heights over estimates.
 * @param chapters - chapters in display order.
 * @param measured - measured button content height per chapter id; missing ids fall back to the estimate.
 * @returns row offsets, row heights, and the total canvas height.
 */
export function layoutChapters(
  chapters: readonly { readonly id?: string; readonly title?: string; readonly volume?: string }[],
  measured?: ReadonlyMap<string, number>,
): ChapterLayout {
  const offsets: number[] = []
  const heights: number[] = []
  let top = 0
  for (let index = 0; index < chapters.length; index += 1) {
    const chapter = chapters[index]
    const volume = chapter?.volume
    const previous = chapters[index - 1]?.volume
    const withLabel = volume !== undefined && volume !== '' && volume !== previous
    const lines = chapterTitleLines(chapter?.title)
    const estimated = CHAPTER_ROW_HEIGHTS[lines - 1] ?? CHAPTER_ROW_HEIGHT
    const measuredHeight = chapter?.id === undefined ? undefined : measured?.get(chapter.id)
    const contentHeight = measuredHeight !== undefined && measuredHeight > 0 ? measuredHeight : estimated
    const height = contentHeight + (withLabel ? CHAPTER_VOLUME_HEIGHT : 0)
    offsets.push(top)
    heights.push(height)
    top += height
  }
  return { offsets, heights, totalHeight: top }
}

/**
 * Select the chapter rows intersecting the viewport plus overscan.
 * @param layout - virtual layout of the displayed chapters.
 * @param scrollTop - current scroll offset of the viewport.
 * @param viewportHeight - visible height of the viewport.
 * @param overscan - extra rows above and below.
 * @returns the half-open render range.
 */
export function chapterWindow(
  layout: ChapterLayout,
  scrollTop: number,
  viewportHeight: number,
  overscan: number = CHAPTER_OVERSCAN,
): ChapterWindow {
  const total = layout.offsets.length
  if (total === 0) return { start: 0, end: 0 }
  const top = Math.max(0, scrollTop)
  const bottom = top + Math.max(0, viewportHeight)
  let start = 0
  while (start < total) {
    const rowBottom = (layout.offsets[start] ?? 0) + (layout.heights[start] ?? 0)
    if (rowBottom >= top) break
    start += 1
  }
  let end = start
  while (end < total && (layout.offsets[end] ?? 0) < bottom) end += 1
  return {
    start: Math.max(0, start - overscan),
    end: Math.min(total, end + overscan),
  }
}
