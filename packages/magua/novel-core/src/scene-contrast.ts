/** Compare prose without punctuation, case or formatting. Count shingles with
 * multiplicity so a repeated refrain cannot match more often than it occurs.
 * The shorter take is the denominator: padding a copy must not hide a duplicate.
 * @param first The initial take.
 * @param second The alternative take.
 * @returns Whether the pair needs a new direction before it can be offered.
 */
export function repetitiveTakes(first: string, second: string): boolean {
  const normalize = (s: string) => Array.from(s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{C}\s]+/gu, ''))
  const a = normalize(first)
  const b = normalize(second)
  const length = Math.min(a.length, b.length)
  if (!length) return true
  let prefix = 0
  while (prefix < length && a[prefix] === b[prefix]) ++prefix
  if (prefix === length && (a.length === b.length || length >= 12)) return true
  if (length < 12) return false
  if (prefix >= 22 && prefix * 3 >= length) return true
  const counts = new Map<string, number>()
  for (let i = 3; i < a.length; ++i) {
    const part = a.slice(i - 3, i + 1).join('')
    counts.set(part, (counts.get(part) ?? 0) + 1)
  }
  let matches = 0
  for (let i = 3; i < b.length; ++i) {
    const part = b.slice(i - 3, i + 1).join('')
    const left = counts.get(part)
    if (left) {
      ++matches
      counts.set(part, left - 1)
    }
  }
  return matches / (length - 3) >= 0.52
}
