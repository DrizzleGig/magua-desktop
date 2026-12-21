/** Chapter list navigation helpers for the long-form workbench. */
import type { ChapterMeta } from '@magua/novel-core/types'

/** One chapter's position in the complete book order. */
export interface ChapterPosition {
  /** Zero-based position, or -1 when the chapter is not in the list. */
  readonly index: number
  readonly total: number
  readonly previous?: ChapterMeta
  readonly next?: ChapterMeta
}

/**
 * Resolve a chapter's neighbors in complete book order.
 * @param chapters - chapters in book order.
 * @param chapterId - current chapter id, or null.
 * @returns the position, total, and adjacent chapters.
 */
export function chapterPosition(
  chapters: readonly ChapterMeta[],
  chapterId: string | null,
): ChapterPosition {
  const index = chapterId === null ? -1 : chapters.findIndex(chapter => chapter.id === chapterId)
  if (index < 0) return { index: -1, total: chapters.length }
  const previous = chapters[index - 1]
  const next = chapters[index + 1]
  return {
    index,
    total: chapters.length,
    ...(previous === undefined ? {} : { previous }),
    ...(next === undefined ? {} : { next }),
  }
}

/**
 * Map a 1-based list position to a chapter.
 * @param chapters - chapters in book order.
 * @param position - 1-based position from the author.
 * @returns the chapter, or undefined when the position is out of range.
 */
export function chapterAtPosition(
  chapters: readonly ChapterMeta[],
  position: number,
): ChapterMeta | undefined {
  if (!Number.isInteger(position) || position < 1 || position > chapters.length) return undefined
  return chapters[position - 1]
}

const CHINESE_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

const CHINESE_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }

/**
 * Parse a Chinese numeral such as `一百二十三` or `一千零一`.
 * @param text - numeral text without `第`/`章`.
 * @returns the positive integer, or null for mixed or zero input.
 */
function parseChineseNumber(text: string): number | null {
  let total = 0
  let section = 0
  let pending: number | null = null
  for (const character of text) {
    const digit = CHINESE_DIGITS[character]
    if (digit !== undefined) {
      if (digit === 0) continue
      if (pending !== null) return null
      pending = digit
      continue
    }
    const unit = CHINESE_UNITS[character]
    if (unit !== undefined) {
      section += (pending ?? 1) * unit
      pending = null
      continue
    }
    if (character === '万') {
      section += pending ?? 0
      total += section * 10_000
      section = 0
      pending = null
      continue
    }
    return null
  }
  const value = total + section + (pending ?? 0)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

/**
 * Parse a jump-input chapter number, accepting Arabic or Chinese numerals.
 * @param text - input such as `123`, `第123章`, or `第一百二十三章`; volume markers return null.
 * @returns the 1-based chapter number, or null when invalid.
 */
export function parseChapterOrdinalInput(text: string): number | null {
  const target = parseJumpInput(text)
  return target !== null && target.kind === 'chapter' ? target.ordinal : null
}

/** A jump target: an author chapter number or a volume/episode number. */
export interface ChapterJumpTarget {
  readonly kind: 'chapter' | 'volume'
  readonly ordinal: number
}

const VOLUME_MARKER = /[卷巻集部篇]/u

function parsePositiveNumber(text: string): number | null {
  if (text === '') return null
  if (/^[0-9]+$/u.test(text)) {
    const value = Number(text)
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (/^[零〇一二两三四五六七八九十百千万]+$/u.test(text)) return parseChineseNumber(text)
  return null
}

/**
 * Parse a jump input into a chapter or volume target.
 * @param text - input such as `12`, `第十二回`, `第三卷`, or `第 3 集`; no marker means chapter.
 * @returns the parsed target, or null when invalid.
 */
export function parseJumpInput(text: string): ChapterJumpTarget | null {
  const cleaned = text.trim().replace(/\s+/gu, '')
  if (cleaned === '') return null
  const body = cleaned.replace(/^第/u, '').replace(/[章回节卷巻集部篇]$/u, '')
  const ordinal = parsePositiveNumber(body)
  if (ordinal === null) return null
  return { kind: VOLUME_MARKER.test(cleaned) ? 'volume' : 'chapter', ordinal }
}

/**
 * Parse the author's volume number from a volume label.
 * @param volume - label such as `第一卷 风起`, `第3集 斗罗世界`, or a bare title.
 * @returns the 1-based volume number, or null when the label carries none.
 */
export function volumeOrdinal(volume: string): number | null {
  const match = /第?\s*([0-9]+|[零〇一二两三四五六七八九十百千万]+)\s*[卷巻集部篇]/u.exec(volume)
  if (match === null) return null
  return parsePositiveNumber(match[1] ?? '')
}

/**
 * Find the first chapter of a volume by its number.
 * When no volume label carries a number, volumes are counted in first-appearance order.
 * @param chapters - chapters in book order.
 * @param ordinal - 1-based volume number.
 * @returns the first chapter in that volume, or undefined when absent.
 */
export function chapterAtVolume(
  chapters: readonly ChapterMeta[],
  ordinal: number,
): ChapterMeta | undefined {
  if (!Number.isInteger(ordinal) || ordinal < 1) return undefined
  const volumes: string[] = []
  for (const chapter of chapters) {
    const volume = chapter.volume?.trim()
    if (volume !== undefined && volume !== '' && !volumes.includes(volume)) volumes.push(volume)
  }
  if (volumes.length === 0) return undefined
  const numbered = volumes.some(volume => volumeOrdinal(volume) !== null)
  for (const volume of volumes) {
    if (volumeOrdinal(volume) === ordinal) return chapters.find(chapter => chapter.volume?.trim() === volume)
  }
  if (numbered) return undefined
  const fallback = volumes[ordinal - 1]
  return fallback === undefined ? undefined : chapters.find(chapter => chapter.volume?.trim() === fallback)
}

/**
 * Parse the author's chapter number from a title.
 * @param title - chapter title such as `第12章 标题` or `第十二章 标题`.
 * @returns the 1-based chapter number, or null when the title carries none.
 */
export function chapterOrdinal(title: string): number | null {
  const match = /第\s*([0-9]+|[零〇一二两三四五六七八九十百千万]+)\s*[章回节]/u.exec(title)
  if (match === null) return null
  const raw = match[1] ?? ''
  if (/^[0-9]+$/u.test(raw)) {
    const value = Number(raw)
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  return parseChineseNumber(raw)
}

/**
 * Find the chapter whose title carries the author's chapter number.
 * @param chapters - chapters in book order.
 * @param ordinal - 1-based author chapter number.
 * @returns the first matching chapter, or undefined when absent.
 */
export function chapterAtOrdinal(
  chapters: readonly ChapterMeta[],
  ordinal: number,
): ChapterMeta | undefined {
  if (!Number.isInteger(ordinal) || ordinal < 1) return undefined
  return chapters.find(chapter => chapterOrdinal(chapter.title) === ordinal)
}

/** One resolved chapter jump. */
export interface ChapterJumpResolution {
  /** Chapter to select. */
  chapter: ChapterMeta
  /** True when the author chapter number matched; false when book order was used. */
  exact: boolean
}

/**
 * Resolve a chapter jump by author number, falling back to book order.
 * Readers often count every entry (including 引子), so a number beyond the
 * highest title number can still be a valid position in the book.
 * @param chapters - chapters in book order.
 * @param ordinal - 1-based author number or book position.
 * @returns the chapter and whether the author number matched, or undefined when out of range.
 */
export function resolveChapterJump(
  chapters: readonly ChapterMeta[],
  ordinal: number,
): ChapterJumpResolution | undefined {
  const exact = chapterAtOrdinal(chapters, ordinal)
  if (exact !== undefined) return { chapter: exact, exact: true }
  if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > chapters.length) return undefined
  const chapter = chapters[ordinal - 1]
  return chapter === undefined ? undefined : { chapter, exact: false }
}
