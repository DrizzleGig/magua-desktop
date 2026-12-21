/** Canon coverage: which structured canon entries the open chapter already mentions. */
import type { CanonEntry } from '@magua/novel-core/types'

/** A parenthetical annotation such as 「陈默（主角）」 also matches its base name 「陈默」. */
function namesOf(entry: CanonEntry): readonly string[] {
  const full = entry.name.trim()
  if (full === '') return []
  const base = full.replace(/\s*[（(][^）)]*[）)]\s*$/u, '').trim()
  const aliases = (entry.aliases ?? []).map(alias => alias.trim()).filter(alias => alias !== '')
  return base === '' || base === full ? [full, ...aliases] : [full, base, ...aliases]
}

/**
 * Find canon entries whose name (or parenthetical base name) appears in the chapter prose.
 * @param entries - the book's canon entries.
 * @param content - current chapter prose.
 * @returns ids of entries mentioned in this chapter.
 */
export function canonCoverage(entries: readonly CanonEntry[], content: string): ReadonlySet<string> {
  const covered = new Set<string>()
  for (const entry of entries) {
    if (namesOf(entry).some(name => content.includes(name))) covered.add(entry.id)
  }
  return covered
}
