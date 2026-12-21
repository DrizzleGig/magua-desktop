/** Fan-fiction workspace helpers: synopsis search and OOC hints over canon. */
import type { CanonEntry, Material } from '@magua/novel-core/types'
import type { CanonIssue } from '@magua/api-novel/types'

/** One synopsis search hit. */
export interface SynopsisHit {
  id: string
  source: 'canon' | 'material'
  title: string
  detail: string
}

/**
 * Search canon entries and materials for a fan-fiction synopsis query.
 * @param query - author query; matching is case-insensitive substring.
 * @param canon - canon entries of the book.
 * @param materials - material entries known to the workbench.
 * @param limit - maximum hits.
 * @returns hits in canon-first order.
 */
export function synopsisMatches(
  query: string,
  canon: readonly CanonEntry[],
  materials: readonly Material[],
  limit = 8,
): SynopsisHit[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return []
  const hits: SynopsisHit[] = []
  for (const entry of canon) {
    const haystack = [entry.name, entry.detail, ...(entry.aliases ?? [])].join(' ').toLowerCase()
    if (!haystack.includes(needle)) continue
    hits.push({ id: `canon:${entry.id}`, source: 'canon', title: entry.name, detail: entry.detail })
    if (hits.length >= limit) return hits
  }
  for (const item of materials) {
    const haystack = [item.title, item.body].join(' ').toLowerCase()
    if (!haystack.includes(needle)) continue
    hits.push({ id: `material:${item.id}`, source: 'material', title: item.title, detail: item.body.slice(0, 120) })
    if (hits.length >= limit) return hits
  }
  return hits
}

/**
 * Group canon-check findings by the canon entry they mention.
 * @param issues - findings of one canon check.
 * @param entries - character entries shown in the workbench.
 * @returns each entry with its warnings, warnings first, empty groups dropped.
 */
export function oocWarnings(
  issues: readonly CanonIssue[],
  entries: readonly CanonEntry[],
): Array<{ entry: CanonEntry; warnings: CanonIssue[] }> {
  return entries.flatMap((entry) => {
    const warnings = issues.filter((issue) => {
      if (issue.entryId !== undefined || issue.entryName !== undefined) {
        return issue.entryId === entry.id || issue.entryName === entry.name
      }
      const evidence = issue.evidence ?? ''
      return evidence.includes(entry.name) || (entry.aliases ?? []).some(alias => evidence.includes(alias))
    })
    return warnings.length === 0 ? [] : [{ entry, warnings }]
  })
}

/** @param entry - canon entry. @returns whether it is a character card. */
export function isCharacterEntry(entry: CanonEntry): boolean {
  return entry.kind === 'entity'
}

/** @param entry - canon entry. @returns whether it anchors the original timeline. */
export function isTimelineAnchor(entry: CanonEntry): boolean {
  return entry.kind === 'timeline'
}
