/** Line-level comparison between committed chapter prose and a proposed draft. */
import { diffArrays } from 'diff'
import { countWords } from '@magua/novel-core'

/** Kind of one displayed diff line. */
export type DiffKind = 'same' | 'added' | 'removed'

/** One line in the rendered diff. */
export interface DiffLine {
  kind: DiffKind
  text: string
}

/** A draft diff plus the counts the card shows in its header. */
export interface DraftDiff {
  lines: DiffLine[]
  added: number
  removed: number
}

/** Split prose into lines without treating a trailing newline as an empty paragraph. */
function toLines(text: string): string[] {
  if (text === '') return []
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

/**
 * Compare two prose blocks line by line.
 * @param before - current committed chapter prose.
 * @param after - proposed draft prose.
 * @returns display lines and added/removed line counts.
 */
export function diffProse(before: string, after: string): DraftDiff {
  const lines: DiffLine[] = []
  let added = 0
  let removed = 0
  for (const change of diffArrays(toLines(before), toLines(after))) {
    const kind: DiffKind = change.added ? 'added' : change.removed ? 'removed' : 'same'
    for (const text of change.value) {
      lines.push({ kind, text })
      if (kind === 'added') added += 1
      else if (kind === 'removed') removed += 1
    }
  }
  return { lines, added, removed }
}

/**
 * Whether a draft still targets the revision it was proposed against.
 * @param draft - candidate draft.
 * @param chapter - chapter as it exists now.
 * @returns true when the chapter moved on and the draft cannot be applied.
 */
export function isDraftStale(
  draft: { readonly baseRevision: number; readonly revisionScope?: 'source' | 'local' },
  chapter: { readonly revision: number },
): boolean {
  return draft.revisionScope === 'source' || draft.baseRevision !== chapter.revision
}

/** Word impact of adopting a draft on top of the current prose. */
export interface DraftImpact {
  /** Current committed word count. */
  readonly before: number
  /** Proposed word count. */
  readonly after: number
  /** after - before. */
  readonly delta: number
}

/**
 * Count both prose versions with the product word counter.
 * @param before - committed prose.
 * @param after - proposed draft.
 * @returns both word counts and their difference.
 */
export function draftImpact(before: string, after: string): DraftImpact {
  const beforeWords = countWords(before)
  const afterWords = countWords(after)
  return { before: beforeWords, after: afterWords, delta: afterWords - beforeWords }
}
