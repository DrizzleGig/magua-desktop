/** Line-level comparison between a main chapter and a fanfic branch draft. */

/** One line-level difference row. */
export type LineDiffKind = 'same' | 'removed' | 'added'

/** One row of a line-level text comparison. */
export interface LineDiffRow {
  /** Whether the line exists on both sides, only the left (main), or only the right (branch). */
  readonly kind: LineDiffKind
  /** The line text without its newline. */
  readonly text: string
  /** 1-based line number in the left (main) text for `same`/`removed` rows. */
  readonly leftLine?: number
  /** 1-based line number in the right (branch) text for `same`/`added` rows. */
  readonly rightLine?: number
}

/** Upper bound on LCS cells allocated for one comparison. */
const MAX_LCS_CELLS = 4_000_000

function coarseDiffLines(left: readonly string[], right: readonly string[]): LineDiffRow[] {
  const limit = Math.min(left.length, right.length)
  let prefix = 0
  while (prefix < limit && left[prefix] === right[prefix]) prefix += 1
  let suffix = 0
  while (suffix < limit - prefix
    && left[left.length - 1 - suffix] === right[right.length - 1 - suffix]) suffix += 1
  const rows: LineDiffRow[] = []
  for (let index = 0; index < prefix; index += 1) {
    rows.push({ kind: 'same', text: left[index] ?? '', leftLine: index + 1, rightLine: index + 1 })
  }
  for (let index = prefix; index < left.length - suffix; index += 1) {
    rows.push({ kind: 'removed', text: left[index] ?? '', leftLine: index + 1 })
  }
  for (let index = prefix; index < right.length - suffix; index += 1) {
    rows.push({ kind: 'added', text: right[index] ?? '', rightLine: index + 1 })
  }
  for (let index = left.length - suffix; index < left.length; index += 1) {
    rows.push({
      kind: 'same', text: left[index] ?? '', leftLine: index + 1,
      rightLine: right.length - left.length + index + 1,
    })
  }
  return rows
}

/**
 * Compare two texts by line using a longest-common-subsequence table. A changed
 * line appears as a removed row followed by an added row; rows always come in
 * left/right reading order. A table above 4,000,000 cells is not allocated: the
 * common prefix/suffix remain unchanged and the changed middle is conservatively
 * reported as all removed then all added.
 * @param base - left text (the main chapter).
 * @param next - right text (the branch draft).
 * @returns the ordered line-level rows, including unchanged lines.
 */
export function diffTextLines(base: string, next: string): LineDiffRow[] {
  const left = base.split('\n')
  const right = next.split('\n')
  const leftCount = left.length
  const rightCount = right.length
  if (leftCount + 1 > MAX_LCS_CELLS / (rightCount + 1)) return coarseDiffLines(left, right)
  const table: Uint32Array[] = Array.from({ length: leftCount + 1 }, () => new Uint32Array(rightCount + 1))
  for (let i = leftCount - 1; i >= 0; i -= 1) {
    const row = table[i]!
    const below = table[i + 1]!
    for (let j = rightCount - 1; j >= 0; j -= 1) {
      row[j] = left[i] === right[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const rows: LineDiffRow[] = []
  let i = 0
  let j = 0
  while (i < leftCount && j < rightCount) {
    if (left[i] === right[j]) {
      rows.push({ kind: 'same', text: left[i] ?? '', leftLine: i + 1, rightLine: j + 1 })
      i += 1
      j += 1
    } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
      rows.push({ kind: 'removed', text: left[i] ?? '', leftLine: i + 1 })
      i += 1
    } else {
      rows.push({ kind: 'added', text: right[j] ?? '', rightLine: j + 1 })
      j += 1
    }
  }
  while (i < leftCount) {
    rows.push({ kind: 'removed', text: left[i] ?? '', leftLine: i + 1 })
    i += 1
  }
  while (j < rightCount) {
    rows.push({ kind: 'added', text: right[j] ?? '', rightLine: j + 1 })
    j += 1
  }
  return rows
}

/**
 * Return the 0-based line indexes of the right text that have no unchanged
 * counterpart on the left (added or changed lines).
 * @param base - left text (the main chapter).
 * @param next - right text (the branch draft).
 * @returns ascending indexes into `next.split('\n')`.
 */
export function changedRightLineIndexes(base: string, next: string): number[] {
  const indexes: number[] = []
  for (const row of diffTextLines(base, next)) {
    if (row.kind === 'added' && row.rightLine !== undefined) indexes.push(row.rightLine - 1)
  }
  return indexes
}

/**
 * Return the 0-based line indexes of the left text that have no unchanged
 * counterpart on the right (removed or replaced lines).
 * @param base - left text (the main chapter).
 * @param next - right text (the branch draft).
 * @returns ascending indexes into `base.split('\n')`.
 */
export function removedLeftLineIndexes(base: string, next: string): number[] {
  const indexes: number[] = []
  for (const row of diffTextLines(base, next)) {
    if (row.kind === 'removed' && row.leftLine !== undefined) indexes.push(row.leftLine - 1)
  }
  return indexes
}
