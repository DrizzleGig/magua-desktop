/**
 * Stable Electron `sessionData` root for workspace renderer partitions.
 *
 * Electron stores every `persist:magua-<workspace>` partition under the
 * process-wide `sessionData` path, which defaults to `userData`. Workspace mode
 * points `userData` at the STARTUP workspace's `electron-user-data`, so every
 * workspace's localStorage/cookies/cache used to land under whichever workspace
 * happened to be active at launch — a different workspace's userData after a
 * switch. This module gives all renderer partitions one stable root beside the
 * registry and migrates the partitions written by the previous layout.
 *
 * The migration is additive and non-destructive: only `magua-*` directories are
 * moved, an existing target directory wins, and anything unexpected stays in
 * place for the next run.
 * @module magua-desktop/renderer-storage
 */

import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { join, resolve } from 'node:path'

/** Directory below the workspace registry root that owns all renderer partitions. */
export const RENDERER_STORAGE_DIRECTORY = 'renderer-storage'

/** One migrated or retained legacy partition directory. */
export interface RendererPartitionMigration {
  /** Partition directory name (for example `magua-ws-novel`). */
  readonly partition: string
  /** Legacy location the partition came from. */
  readonly from: string
  /** Target location below the stable root. */
  readonly to: string
  /** Whether the partition was moved; false keeps the legacy copy in place. */
  readonly moved: boolean
}

/**
 * @param workspaceRoot - workspace registry root.
 * @returns the absolute `sessionData` root for every renderer partition.
 */
export function workspaceRendererStorageRoot(workspaceRoot: string): string {
  return join(resolve(workspaceRoot), RENDERER_STORAGE_DIRECTORY)
}

/**
 * List real legacy `magua-*` renderer partition directories without moving them.
 * Junction or symlink entries are omitted so a repaired fence never follows a
 * link outside the old workspace tree.
 * @param workspaceRoot - workspace registry root.
 * @returns existing legacy partition directories left by earlier layouts.
 */
export function legacyWorkspacePartitionDirectories(workspaceRoot: string): string[] {
  const workspacesDirectory = join(resolve(workspaceRoot), 'workspaces')
  if (!existsSync(workspacesDirectory)) return []
  const directories: string[] = []
  let workspaceIds: string[]
  try {
    workspaceIds = readdirSync(workspacesDirectory)
  } catch (_unreadableWorkspaces) {
    return []
  }
  for (const workspaceId of workspaceIds) {
    const legacyPartitions = join(workspacesDirectory, workspaceId, 'electron-user-data', 'Partitions')
    let partitionNames: string[]
    try {
      partitionNames = readdirSync(legacyPartitions)
    } catch (_unreadablePartitions) {
      continue
    }
    for (const partition of partitionNames) {
      if (!partition.startsWith('magua-')) continue
      const candidate = join(legacyPartitions, partition)
      try {
        const stat = lstatSync(candidate)
        if (stat.isDirectory() && !stat.isSymbolicLink()) directories.push(candidate)
      } catch (_vanishedPartition) {
        // The directory disappeared between readdir and lstat; it needs no fence.
      }
    }
  }
  return directories
}

/**
 * Move the `magua-*` partition directories written by the startup-userData
 * layout into the stable renderer storage root.
 *
 * Sources are `<workspaceRoot>/workspaces/<id>/electron-user-data/Partitions`;
 * only direct child directories whose name starts with `magua-` qualify. The
 * same partition can exist under two workspaces (the layout wrote it below the
 * workspace active at launch), so duplicates are resolved by keeping the copy
 * with the newest file modification time and leaving the others untouched. A
 * target that already exists is retained (it is the live partition) and the
 * legacy directory is left untouched rather than deleted. Missing roots and
 * unreadable entries are skipped.
 * @param workspaceRoot - workspace registry root.
 * @returns every legacy partition considered, with whether it moved.
 */
export function migrateLegacyWorkspacePartitions(workspaceRoot: string): RendererPartitionMigration[] {
  const workspacesDirectory = join(resolve(workspaceRoot), 'workspaces')
  if (!existsSync(workspacesDirectory)) return []
  const targetPartitions = join(workspaceRendererStorageRoot(workspaceRoot), 'Partitions')
  const candidates: Array<RendererPartitionMigration & { readonly modified: number }> = []
  let workspaceEntries: string[]
  try {
    workspaceEntries = readdirSync(workspacesDirectory)
  } catch (_unreadableWorkspaces) {
    return []
  }
  for (const workspaceId of workspaceEntries) {
    const legacyPartitions = join(workspacesDirectory, workspaceId, 'electron-user-data', 'Partitions')
    if (!existsSync(legacyPartitions)) continue
    let partitionNames: string[]
    try {
      partitionNames = readdirSync(legacyPartitions)
    } catch (_unreadablePartitions) {
      continue
    }
    for (const partition of partitionNames) {
      if (!partition.startsWith('magua-')) continue
      const from = join(legacyPartitions, partition)
      try {
        if (!statSync(from).isDirectory()) continue
      } catch (_vanishedPartition) {
        continue
      }
      candidates.push({
        partition,
        from,
        to: join(targetPartitions, partition),
        moved: false,
        modified: newestModificationTime(from),
      })
    }
  }
  const winners = new Map<string, RendererPartitionMigration & { readonly modified: number }>()
  for (const candidate of candidates) {
    const current = winners.get(candidate.partition)
    if (current === undefined || candidate.modified > current.modified) winners.set(candidate.partition, candidate)
  }
  const migrations: RendererPartitionMigration[] = []
  for (const candidate of candidates) {
    if (winners.get(candidate.partition) !== candidate) {
      // A newer copy of this partition exists under another workspace.
      migrations.push({ partition: candidate.partition, from: candidate.from, to: candidate.to, moved: false })
      continue
    }
    if (existsSync(candidate.to)) {
      migrations.push({ partition: candidate.partition, from: candidate.from, to: candidate.to, moved: false })
      continue
    }
    mkdirSync(targetPartitions, { recursive: true })
    try {
      renameSync(candidate.from, candidate.to)
      migrations.push({ partition: candidate.partition, from: candidate.from, to: candidate.to, moved: true })
    } catch (_moveFailure) {
      // Cross-device or in-use partitions stay in place; the stable root still
      // owns every partition created from now on.
      migrations.push({ partition: candidate.partition, from: candidate.from, to: candidate.to, moved: false })
    }
  }
  return migrations
}

/**
 * Newest file modification time below a partition directory, bounded so a
 * partition with many cache files cannot stall startup.
 * @param directory - partition directory.
 * @returns milliseconds since epoch; 0 when nothing can be read.
 */
function newestModificationTime(directory: string, budget = { entries: 4000 }): number {
  let newestFile = 0
  let newestDirectory = 0
  const pending = [directory]
  while (pending.length > 0 && budget.entries > 0) {
    const current = pending.pop()
    if (current === undefined) break
    budget.entries--
    let entries: Dirent[]
    try {
      entries = readdirSync(current, { withFileTypes: true })
      newestDirectory = Math.max(newestDirectory, statSync(current).mtimeMs)
    } catch (_unreadableEntry) {
      continue
    }
    for (const entry of entries) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        pending.push(path)
      } else {
        try {
          newestFile = Math.max(newestFile, statSync(path).mtimeMs)
        } catch (_vanishedFile) {
          continue
        }
      }
    }
  }
  // File times identify the copy that was actually used; directory times only
  // distinguish empty partitions (whose own creation time is all they have).
  return newestFile > 0 ? newestFile : newestDirectory
}
