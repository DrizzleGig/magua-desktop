/** Markdown export for the loaded hits of a full-book prose search. */
import type { BookSearchHit } from '@magua/api-novel/types'

/** One chapter's loaded search hits, in result order. */
export interface SearchExportGroup {
  readonly chapterTitle: string
  readonly hits: readonly BookSearchHit[]
}

/** Localized labels the exported document carries. */
export interface SearchExportLabels {
  readonly title: string
  readonly query: string
  readonly total: string
  readonly loaded: string
  readonly truncated: string
  readonly hitUnit: string
}

/** Inputs for one loaded-hits Markdown document. */
export interface SearchExportInput {
  readonly bookTitle: string
  readonly query: string
  readonly total: number
  readonly truncated: boolean
  readonly groups: readonly SearchExportGroup[]
  readonly labels: SearchExportLabels
}

function inline(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/**
 * Render loaded search hits as a Markdown document grouped by chapter.
 * @param input - book and query facts, loaded hit groups, and localized labels.
 * @returns a Markdown document ending with one newline; whitespace inside snippets collapses to spaces.
 */
export function searchExportMarkdown(input: SearchExportInput): string {
  const labels = input.labels
  const loaded = input.groups.reduce((count, group) => count + group.hits.length, 0)
  const lines = [
    `# ${inline(input.bookTitle)} · ${labels.title}`,
    '',
    `- ${labels.query}: ${inline(input.query)}`,
    `- ${labels.total}: ${String(input.total)} ${labels.hitUnit}`,
    `- ${labels.loaded}: ${String(loaded)} ${labels.hitUnit}`,
  ]
  if (input.truncated) lines.push(`- ${labels.truncated}`)
  for (const group of input.groups) {
    lines.push('', `## ${inline(group.chapterTitle)}`)
    for (const hit of group.hits) lines.push(`- ${inline(hit.snippet)}`)
  }
  return `${lines.join('\n')}\n`
}
