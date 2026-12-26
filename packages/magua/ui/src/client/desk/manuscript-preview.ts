/** Return a bounded tail for the book cover or margin without splitting a whole chapter into lines. */
export function chapterTail(content: string, lines: 1 | 2, limit: number): string {
  const end = content.trimEnd()
  let start = end.length
  for (let i = 0; i < lines; i++) {
    while (start > 0 && end[start - 1] === '\n') start--
    start = end.lastIndexOf('\n', start - 1) + 1
    if (start === 0) break
  }
  const from = Math.max(start, end.length - limit)
  const boundary = from > 0 && /[\uDC00-\uDFFF]/.test(end[from] ?? '') ? from + 1 : from
  return end.slice(boundary).replace(/\n+/g, '\n').trimStart()
}

/** Count exactly as the library does, including a surrogate pair split by whitespace. */
export function manuscriptWords(text: string) {
  return text.replace(/\s/gu, '').replace(/[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g, '').length
}

/** Reuse the saved count while appending prose. No second draft is retained. */
export function editedWords(saved: string, words: number, text: string) {
  if (text.length < saved.length || !text.startsWith(saved)) return manuscriptWords(text)
  const extra = text.slice(saved.length)
  if (!extra) return words
  const first = extra.trimStart().charCodeAt(0)
  const join = first >= 0xDC00 && first <= 0xDFFF && /[\uD800-\uDBFF]$/.test(saved.trimEnd())
  return words + manuscriptWords(extra) - Number(join)
}

/**
 * Measure a search hit in a full-height editor without laying out all the
 * earlier paragraphs. The suffix begins at a hard line break so soft wraps
 * on either side of the cut match the live textarea. Padding cancels out.
 */
export function manuscriptHitHeight(
  text: string, end: number, fullHeight: number, measure: (part: string) => number,
) {
  if (end === text.length) return fullHeight
  const line = end > text.length / 2 ? text.lastIndexOf('\n', end - 1) + 1 : 0
  if (line && (text.length - line) + (end - line) < end) {
    return fullHeight - measure(text.slice(line)) + measure(text.slice(line, end))
  }
  return measure(text.slice(0, end))
}
