/** Canonical workspace roots and overlap detection. */
import { posix, win32 } from 'node:path'
import { WorkspaceError, WorkspaceRootConflictError } from './errors.ts'
import type { RootConflict, RootEntry, RootRelation } from './types.ts'

/** Path syntax used for root comparison. */
export type PathSyntax = 'win32' | 'posix'

/**
 * @param platform - Node platform, defaulting to the running one.
 * @returns the matching path syntax.
 */
export function pathSyntax(platform: NodeJS.Platform = process.platform): PathSyntax {
  return platform === 'win32' ? 'win32' : 'posix'
}

function pathApi(syntax: PathSyntax): typeof win32 {
  return syntax === 'win32' ? win32 : posix
}

/**
 * Resolve one root to a comparable canonical spelling.
 * Symlinks and junctions are not resolved here; callers that touch the disk
 * must run `realpath` before binding a root.
 * @param root - absolute root path.
 * @param syntax - path syntax to apply.
 * @returns canonical root, lowercased on Windows.
 */
export function canonicalRoot(root: string, syntax: PathSyntax = pathSyntax()): string {
  const trimmed = root.trim()
  if (trimmed === '') throw new WorkspaceError('WORKSPACE_ROOT_INVALID', 'workspace root must not be empty')
  const api = pathApi(syntax)
  if (!api.isAbsolute(trimmed)) {
    throw new WorkspaceError('WORKSPACE_ROOT_INVALID', `workspace root must be absolute: ${root}`)
  }
  const resolved = api.resolve(trimmed)
  const parsed = api.parse(resolved)
  const withoutTrailing = resolved.length > parsed.root.length && resolved.endsWith(api.sep)
    ? resolved.slice(0, -1)
    : resolved
  return syntax === 'win32' ? withoutTrailing.toLowerCase() : withoutTrailing
}

/**
 * @param parent - canonical or raw parent root.
 * @param child - canonical or raw child root.
 * @param syntax - path syntax to apply.
 * @returns whether the child equals or sits below the parent.
 */
export function rootContains(parent: string, child: string, syntax: PathSyntax = pathSyntax()): boolean {
  const left = canonicalRoot(parent, syntax)
  const right = canonicalRoot(child, syntax)
  if (left === right) return true
  const api = pathApi(syntax)
  const prefix = left.endsWith(api.sep) ? left : `${left}${api.sep}`
  return right.startsWith(prefix)
}

/**
 * @param first - first root.
 * @param second - second root.
 * @param syntax - path syntax to apply.
 * @returns how the two roots overlap.
 */
export function rootRelation(first: string, second: string, syntax: PathSyntax = pathSyntax()): RootRelation {
  const left = canonicalRoot(first, syntax)
  const right = canonicalRoot(second, syntax)
  if (left === right) return 'same'
  if (rootContains(left, right, syntax)) return 'contains'
  if (rootContains(right, left, syntax)) return 'contained'
  return 'disjoint'
}

/**
 * Find every pair of roots that cannot both be writable.
 * @param entries - labelled roots from one or more workspaces.
 * @param syntax - path syntax to apply.
 * @returns overlapping pairs in input order.
 */
export function findRootConflicts(entries: readonly RootEntry[], syntax: PathSyntax = pathSyntax()): RootConflict[] {
  const conflicts: RootConflict[] = []
  for (let index = 0; index < entries.length; index += 1) {
    const left = entries[index]
    if (left === undefined) continue
    for (let other = index + 1; other < entries.length; other += 1) {
      const right = entries[other]
      if (right === undefined) continue
      const relation = rootRelation(left.path, right.path, syntax)
      if (relation !== 'disjoint') conflicts.push({ left, right, relation })
    }
  }
  return conflicts
}

/**
 * @param entries - labelled roots from one or more workspaces.
 * @param syntax - path syntax to apply.
 * @throws `WorkspaceRootConflictError` when any pair overlaps.
 */
export function assertNoRootConflicts(entries: readonly RootEntry[], syntax: PathSyntax = pathSyntax()): void {
  const conflicts = findRootConflicts(entries, syntax)
  if (conflicts.length > 0) throw new WorkspaceRootConflictError(conflicts)
}
