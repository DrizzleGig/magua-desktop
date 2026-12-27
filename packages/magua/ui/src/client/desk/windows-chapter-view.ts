/** Desktop long-chapter editor. Positions are UTF-16 offsets in the original
 * chapter. Only the visible slice is laid out. Persistence always receives
 * the entire chapter, including the unchanged text on both sides. */
export interface ChapterView {
  readonly start: number
  readonly tail: number
}

const span = 65536
export const largeChapter = 1_000_000

function offset(value: number, length: number) {
  if (!Number.isSafeInteger(value)) return 0
  return Math.min(length, Math.max(0, value))
}

// Prefer a paragraph boundary. For an unbroken paragraph, keep a complete
// grapheme together, including surrogate pairs, marks and emoji sequences.
function boundary(text: string, point: number) {
  if (point <= 0) return 0
  if (point >= text.length) return text.length
  const min = Math.max(0, point - 8192)
  const newline = text.slice(min, point).lastIndexOf('\n')
  if (newline >= 0) return min + newline + 1
  // Segment a small neighborhood, not the full source on every page turn.
  const nearby = text.slice(min, point + 8192)
  const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })
  const cluster = segmenter.segment(nearby).containing(point - min)
  if (cluster && (min === 0 || cluster.index > 0)) return min + cluster.index
  return segmenter.segment(text).containing(point)?.index ?? point
}

/** A saved cursor or search result always stays inside a single view. */
export function chapterView(text: string, cursor: number, selection = 0): ChapterView {
  const at = offset(cursor, text.length)
  const start = boundary(text, Math.min(at - span / 2, text.length - span))
  const end = boundary(text, start + span)
  const right = Math.min(text.length, at + offset(selection, text.length))
  if (right > end || (right === end && end < text.length)) {
    const next = boundary(text, right + span / 2)
    return { start, tail: next > right ? text.length - next : 0 }
  }
  return { start, tail: text.length - end }
}

/** A new view begins exactly where the last one ended, also after edits. */
export function turnChapter(text: string, view: ChapterView, direction: -1 | 1): ChapterView {
  if (direction < 0) {
    if (!view.start) return view
    return { start: boundary(text, view.start - span), tail: text.length - view.start }
  }
  if (!view.tail) return view
  const start = text.length - view.tail
  const end = boundary(text, start + span)
  return { start, tail: end > start ? text.length - end : 0 }
}

export function chapterSlice(text: string, view: ChapterView): string {
  return text.slice(view.start, text.length - view.tail)
}

/** Never save an excerpt as a full chapter, even on a stale edit event. */
export function editChapterView(text: string, view: ChapterView, previous: string, value: string): string {
  const end = text.length - view.tail
  if (!Number.isSafeInteger(view.start) || !Number.isSafeInteger(view.tail) ||
      view.start < 0 || view.tail < 0 || end < view.start || chapterSlice(text, view) !== previous) {
    throw new Error('Stale chapter view')
  }
  return text.slice(0, view.start) + value + text.slice(end)
}

/** HTML textareas expose LF offsets, while an imported chapter can retain CRLF.
 * Keep untouched line endings, including those inside the visible section. */
export function chapterField(raw: string) {
  const value = raw.replace(/\r\n?/g, '\n')
  function source(at: number) {
    if (raw.length === value.length) return at
    let j = 0
    for (let i = 0; i < at; i++, j++) if (raw[j] === '\r' && raw[j + 1] === '\n') j++
    return j
  }
  function local(at: number) {
    const index = offset(at, raw.length)
    return raw.length === value.length ? index : raw.slice(0, index).replace(/\r\n/g, '\n').length
  }
  function change(next: string) {
    if (!raw.includes('\r')) return next
    let a = 0, b = 0
    const n = Math.min(value.length, next.length)
    while (a < n && value[a] === next[a]) a++
    while (b < n - a && value[value.length - b - 1] === next[next.length - b - 1]) b++
    return raw.slice(0, source(a)) + next.slice(a, next.length - b) + raw.slice(source(value.length - b))
  }
  return { value, source, local, change }
}


/** A read-only comparison never supplies text to the save or draft handlers.
 * Both columns use the same page number. Each column keeps its own safe breaks. */
export function reviewPage(left: string, right: string, requested: number) {
  const size = span / 2
  const last = Math.max(0, Math.ceil(Math.max(left.length, right.length) / size) - 1)
  const page = offset(requested, last)
  const windowFor = (text: string) => {
    const start = boundary(text, page * size)
    const end = boundary(text, (page + 1) * size)
    return { start, end, visible: text.slice(start, end) }
  }
  return { page, last, left: windowFor(left), right: windowFor(right) }
}
