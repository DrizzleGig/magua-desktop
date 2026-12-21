/** Local, literal line matching. Project files never supply executable code. */
export interface LineReport {
  readonly hits: number
  readonly examples: readonly string[]
}

/**
 * Count matching lines and retain at most six short excerpts.
 * @param text - explicit sample or local text copy.
 * @param term - literal search term.
 * @param skip - exclude lines enclosed in dialogue quotes.
 * @returns Count and original one-based line numbers.
 */
export function checkLines(text: string, term: string, skip: boolean): LineReport {
  const examples: string[] = []
  let hits = 0
  if (!term.trim()) return { hits, examples }
  let number = 0
  for (const [line] of text.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    number++
    const content = line.trim()
    if (!content.includes(term)) continue
    if (skip && ((content.startsWith('“') && content.endsWith('”'))
      || (content.startsWith('「') && content.endsWith('」'))
      || (content.startsWith('"') && content.endsWith('"')))) continue
    hits++
    if (examples.length < 6) {
      const start = Math.max(0, content.indexOf(term) - 32)
      examples.push(number + ' · ' + (start ? '…' : '') + content.slice(start, start + 96)
        + (content.length > start + 96 ? '…' : ''))
    }
  }
  return { hits, examples }
}
