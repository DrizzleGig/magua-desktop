/**
 * Filesystem identity checks for workspace data roots before the Desktop
 * writes Host profiles or ACL fences.
 *
 * A manifest may name absolute data roots. The fence is applied to
 * `workspaces/<id>/`, so every data root must resolve to a real directory
 * strictly inside that workspace root. Junction or symlink components can
 * otherwise redirect a root outside the fenced tree, and two workspaces can
 * name different spellings of the same directory. All checks run before any
 * ACL mutation.
 * @module magua-desktop/workspace-data-roots
 */

import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { WorkspaceRootConflictError, canonicalRoot, findRootConflicts, rootContains, rootRelation } from '@magua/workspace-core'
import type { RootEntry, WorkspaceManifest } from '@magua/workspace-core'

/** One workspace root and its three data roots after filesystem resolution. */
export interface ResolvedWorkspaceRoots {
  /** Workspace id from the manifest. */
  readonly workspaceId: string
  /** Canonical (realpath) workspace root. */
  readonly workspaceRoot: string
  /** Canonical data root paths, all strictly inside the workspace root. */
  readonly dataRoots: readonly string[]
}

/** Reject a path that exists as a reparse point instead of a real directory. */
function requireRealDirectory(path: string, label: string): string {
  const stat = lstatSync(path)
  if (stat.isSymbolicLink()) throw new Error(`desktop: ${label} must not be a symbolic link or junction: ${path}`)
  if (!stat.isDirectory()) throw new Error(`desktop: ${label} must be a directory: ${path}`)
  return realpathSync.native(path)
}

/**
 * Resolve the workspace root below `workspaces/` and ensure no component is a
 * link. The directory is created when absent so a later Host cannot start
 * against an unfenced tree, matching the fence's own mkdir behavior.
 * @param workspacesRoot - registry root supplied by the Desktop.
 * @param workspaceId - manifest workspace id.
 * @returns canonical workspace root.
 */
function prepareWorkspaceRoot(workspacesRoot: string, workspaceId: string): string {
  const base = requireRealDirectory(workspacesRoot, 'workspaces root')
  const workspacesDirectory = join(base, 'workspaces')
  mkdirSync(workspacesDirectory, { recursive: true })
  requireRealDirectory(workspacesDirectory, 'workspaces directory')
  const workspaceRoot = join(workspacesDirectory, workspaceId)
  mkdirSync(workspaceRoot, { recursive: true })
  const realRoot = requireRealDirectory(workspaceRoot, `workspace root for ${workspaceId}`)
  if (canonicalRoot(realRoot) !== canonicalRoot(workspaceRoot)) {
    throw new Error(`desktop: workspace root resolves outside its registry path: ${workspaceId}`)
  }
  return realRoot
}

/**
 * Walk every existing component below the workspace root and reject links or
 * non-directories. Missing components are allowed; they inherit the fence once
 * created inside the root.
 * @param workspaceRoot - canonical workspace root.
 * @param dataRoot - absolute manifest data root.
 * @param workspaceId - manifest owner for diagnostics.
 */
function requireDirectoryChain(workspaceRoot: string, dataRoot: string, workspaceId: string): void {
  const relative = dataRoot.slice(workspaceRoot.length).replace(/^[\\/]+/u, '')
  if (relative === '') throw new Error(`desktop: workspace ${workspaceId} data root must be a subdirectory of its workspace root: ${dataRoot}`)
  let current = workspaceRoot
  for (const segment of relative.split(/[\\/]+/u)) {
    current = join(current, segment)
    let stat
    try {
      stat = lstatSync(current)
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`desktop: workspace ${workspaceId} data root contains a symbolic link or junction: ${current}`)
    }
    if (!stat.isDirectory()) {
      throw new Error(`desktop: workspace ${workspaceId} data path is not a directory: ${current}`)
    }
  }
}

/**
 * Validate that every manifest data root is a real subdirectory of its own
 * workspace root, and that roots from different workspaces do not resolve to
 * the same filesystem location. Runs before ACL mutation and profile writing.
 * @param manifests - every loaded workspace manifest.
 * @param workspacesRoot - registry root containing `workspaces/<id>/`.
 * @returns canonical root and data-root paths in manifest order.
 */
export function assertWorkspaceDataRootCoverage(
  manifests: readonly WorkspaceManifest[],
  workspacesRoot: string,
): ResolvedWorkspaceRoots[] {
  if (manifests.length === 0) return []
  const resolved: ResolvedWorkspaceRoots[] = []
  const identityEntries: RootEntry[] = []
  const identities: Array<{ workspaceId: string; path: string; dev: bigint; ino: bigint }> = []
  for (const manifest of manifests) {
    const workspaceRoot = prepareWorkspaceRoot(workspacesRoot, manifest.workspaceId)
    const dataRoots: string[] = []
    for (const [kind, value] of Object.entries(manifest.dataRoots)) {
      if (!isAbsolute(value)) {
        throw new Error(`desktop: workspace ${manifest.workspaceId} ${kind} root must be absolute: ${value}`)
      }
      if (canonicalRoot(workspaceRoot) === canonicalRoot(resolve(value))) {
        throw new Error(`desktop: workspace ${manifest.workspaceId} ${kind} root must be strictly inside its workspace root: ${value}`)
      }
      if (rootRelation(workspaceRoot, value) !== 'contains') {
        throw new Error(`desktop: workspace ${manifest.workspaceId} ${kind} root is outside its workspace root: ${value}`)
      }
      const lexicalRoot = resolve(workspaceRoot, relative(workspaceRoot, resolve(value)))
      requireDirectoryChain(workspaceRoot, lexicalRoot, manifest.workspaceId)
      let realRoot = lexicalRoot
      let exists = true
      try {
        realRoot = realpathSync.native(lexicalRoot)
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        exists = false
      }
      if (!rootContains(workspaceRoot, realRoot) || canonicalRoot(workspaceRoot) === canonicalRoot(realRoot)) {
        throw new Error(`desktop: workspace ${manifest.workspaceId} ${kind} root resolves outside its workspace root: ${value}`)
      }
      dataRoots.push(realRoot)
      identityEntries.push({ workspaceId: manifest.workspaceId, kind, path: realRoot })
      if (exists) {
        const stat = statSync(realRoot, { bigint: true })
        identities.push({ workspaceId: manifest.workspaceId, path: realRoot, dev: stat.dev, ino: stat.ino })
      }
    }
    identityEntries.push({ workspaceId: manifest.workspaceId, kind: 'workspace', path: workspaceRoot })
    const rootStat = statSync(workspaceRoot, { bigint: true })
    identities.push({ workspaceId: manifest.workspaceId, path: workspaceRoot, dev: rootStat.dev, ino: rootStat.ino })
    resolved.push({ workspaceId: manifest.workspaceId, workspaceRoot, dataRoots })
  }
  for (const entry of identityEntries) {
    for (const other of identityEntries) {
      if (entry.workspaceId === other.workspaceId) continue
      if (rootRelation(entry.path, other.path) !== 'disjoint') {
        throw new WorkspaceRootConflictError(findRootConflicts([entry, other]))
      }
    }
  }
  for (const entry of identities) {
    for (const other of identities) {
      if (entry.workspaceId === other.workspaceId) continue
      if (entry.dev === other.dev && entry.ino === other.ino) {
        throw new WorkspaceRootConflictError(findRootConflicts([
          { workspaceId: entry.workspaceId, kind: 'data', path: entry.path },
          { workspaceId: other.workspaceId, kind: 'data', path: other.path },
        ]))
      }
    }
  }
  return resolved
}

/**
 * Validate renderer storage before its ACL is written. It must be a real
 * directory (not a junction into a workspace) and disjoint from all workspace
 * and data roots.
 * @param manifests - every loaded workspace manifest.
 * @param workspacesRoot - registry root containing `workspaces/<id>/`.
 * @returns canonical renderer storage root.
 */
export function assertRendererStorageRoot(
  manifests: readonly WorkspaceManifest[],
  workspacesRoot: string,
): string {
  const base = requireRealDirectory(workspacesRoot, 'workspaces root')
  const storage = join(base, 'renderer-storage')
  mkdirSync(storage, { recursive: true })
  const realStorage = requireRealDirectory(storage, 'renderer storage')
  if (canonicalRoot(realStorage) !== canonicalRoot(storage)) {
    throw new Error(`desktop: renderer storage resolves outside its registry path: ${storage}`)
  }
  const resolved = assertWorkspaceDataRootCoverage(manifests, workspacesRoot)
  for (const workspace of resolved) {
    for (const path of [workspace.workspaceRoot, ...workspace.dataRoots]) {
      if (rootRelation(path, realStorage) !== 'disjoint') {
        throw new WorkspaceRootConflictError(findRootConflicts([
          { workspaceId: workspace.workspaceId, kind: 'workspace-data', path },
          { workspaceId: 'renderer', kind: 'renderer-storage', path: realStorage },
        ]))
      }
    }
  }
  return realStorage
}
