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

/** Count non-whitespace code points without allocating one string per character. */
export function manuscriptWords(text: string) {
  return text.replace(/\s|[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g, '').length
}
