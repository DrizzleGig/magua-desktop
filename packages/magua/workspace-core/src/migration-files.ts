/** Filesystem rehearsal for one migration plan: copy, verify, never overwrite or delete. */
import { createHash } from 'node:crypto'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { WorkspaceError } from './errors.ts'
import { canonicalRoot, pathSyntax, rootContains } from './roots.ts'
import type { PathSyntax } from './roots.ts'
import type { MigrationEntry, MigrationStatus } from './types.ts'

/** Default per-file limit enforced while the rehearsal reads or copies a file. */
export const REHEARSAL_MAX_FILE_BYTES = 5_000_000

/** One migration entry with the filesystem locations it moves between. */
export interface MigrationFileEntry extends MigrationEntry {
  /** Absolute source file path. */
  readonly sourcePath: string
  /** Absolute target file path. */
  readonly targetPath: string
}

/** Result of one rehearsal run. */
export interface MigrationRehearsalReport {
  /** Whether the run was a dry run (no target writes). */
  readonly dryRun: boolean
  /** Total entries considered. */
  readonly total: number
  /** Entries whose target content matches the source. */
  readonly verified: number
  /** Entries that could not be copied or verified. */
  readonly failed: number
  /** Entries left planned by a dry run. */
  readonly planned: number
  /** Bytes written to target files during this run. */
  readonly bytesCopied: number
  /** Whether every source file still has its starting digest. */
  readonly sourceUnchanged: boolean
}

/** Entries after the rehearsal plus its aggregate report. */
export interface MigrationRehearsalResult {
  /** Entries with their final status. */
  readonly entries: readonly MigrationFileEntry[]
  /** Aggregate counts and source-integrity result. */
  readonly report: MigrationRehearsalReport
}

interface RootPair {
  readonly lexical: string
  readonly real: string
}

interface CandidatePath {
  readonly path: string
  readonly exists: boolean
  readonly info?: Stats
  readonly real: string
}

interface SourceIdentity {
  readonly digest: string
  readonly dev: number
  readonly ino: number
}

/**
 * @param value - digest with or without a `sha256:` prefix.
 * @returns lowercase hex digest.
 */
function digestHex(value: string): string {
  const text = value.trim().toLowerCase()
  const hex = text.startsWith('sha256:') ? text.slice(7) : text
  if (!/^[a-f0-9]{64}$/u.test(hex)) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `sourceDigest must be a SHA-256 hex digest: ${value}`)
  }
  return hex
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function outsideRelative(relativePath: string): boolean {
  return relativePath === ''
    || relativePath === '..'
    || relativePath.startsWith('../')
    || relativePath.startsWith('..\\')
}

async function resolveRoot(root: string, label: string): Promise<RootPair> {
  const lexical = resolve(root)
  let info
  try {
    info = await lstat(lexical)
  } catch {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} is unavailable: ${root}`)
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} must be a real directory: ${root}`)
  }
  return { lexical, real: await realpath(lexical) }
}

/**
 * Resolve a candidate path below an already-canonicalized root, rejecting any
 * existing symlink or junction component. Missing trailing components are
 * appended below the deepest existing real directory.
 */
async function resolveCandidate(
  root: RootPair,
  candidate: string,
  label: string,
  syntax: PathSyntax,
): Promise<CandidatePath> {
  const resolved = resolve(candidate)
  const relativePath = relative(root.lexical, resolved)
  if (outsideRelative(relativePath)) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} must be inside ${root.lexical}: ${candidate}`)
  }
  const segments = relativePath.split(/[\\/]+/u).filter(Boolean)
  let current = root.real
  let missing = false
  let info: Stats | undefined
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment)
    if (missing) continue
    try {
      info = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        missing = true
        info = undefined
        continue
      }
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} path contains a symbolic link or junction: ${current}`)
    }
    if (index < segments.length - 1 && !info.isDirectory()) {
      throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} parent is not a directory: ${current}`)
    }
  }
  const real = missing ? current : await realpath(current)
  if (!rootContains(root.real, real, syntax) || canonicalRoot(real, syntax) === canonicalRoot(root.real, syntax)) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} resolves outside ${root.lexical}: ${candidate}`)
  }
  return { path: current, exists: !missing, ...(missing || info === undefined ? {} : { info }), real }
}

/** Open a validated regular file and verify the opened handle still matches its path entry. */
async function openValidatedFile(
  root: RootPair,
  candidate: CandidatePath,
  maxBytes: number,
  label: string,
  syntax: PathSyntax,
): Promise<{ readonly handle: FileHandle; readonly info: Stats }> {
  const info = candidate.info
  if (!candidate.exists || info === undefined || !info.isFile()) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} is not a regular file: ${candidate.path}`)
  }
  if (info.size > maxBytes) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `${label} exceeds ${String(maxBytes)} bytes: ${candidate.path}`)
  }
  const handle = await open(candidate.real, 'r')
  try {
    const opened = await handle.stat()
    if (!opened.isFile()) {
      throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} is not a regular file: ${candidate.path}`)
    }
    if (opened.size > maxBytes) {
      throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `${label} exceeds ${String(maxBytes)} bytes: ${candidate.path}`)
    }
    if (opened.dev !== info.dev || opened.ino !== info.ino) {
      throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `${label} changed while being opened: ${candidate.path}`)
    }
    const real = await realpath(candidate.real)
    if (!rootContains(root.real, real, syntax) || canonicalRoot(real, syntax) === canonicalRoot(root.real, syntax)) {
      throw new WorkspaceError('MIGRATION_PATH_INVALID', `${label} resolves outside ${root.lexical}: ${candidate.path}`)
    }
    return { handle, info: opened }
  } catch (error) {
    await handle.close().catch(() => undefined)
    throw error
  }
}

/** Hash a file through its open handle, bounding bytes read while hashing. */
async function digestHandle(
  handle: FileHandle,
  maxBytes: number,
  label: string,
): Promise<{ readonly digest: string; readonly bytes: number }> {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(64 * 1024)
  let position = 0
  let bytes = 0
  for (;;) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
    if (bytesRead === 0) break
    position += bytesRead
    bytes += bytesRead
    if (bytes > maxBytes) {
      throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `${label} exceeds ${String(maxBytes)} bytes while reading`)
    }
    hash.update(buffer.subarray(0, bytesRead))
  }
  return { digest: hash.digest('hex'), bytes }
}

async function writeAll(target: FileHandle, buffer: Buffer, length: number, position: number): Promise<void> {
  let offset = 0
  while (offset < length) {
    const { bytesWritten } = await target.write(buffer, offset, length - offset, position + offset)
    if (bytesWritten === 0) throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'target write made no progress')
    offset += bytesWritten
  }
}

/** Copy through the opened handles, hashing and bounding the bytes read. */
async function copyHandle(
  source: FileHandle,
  target: FileHandle,
  maxBytes: number,
  label: string,
): Promise<{ readonly digest: string; readonly bytes: number }> {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(64 * 1024)
  let position = 0
  let bytes = 0
  for (;;) {
    const { bytesRead } = await source.read(buffer, 0, buffer.length, position)
    if (bytesRead === 0) break
    const start = position
    position += bytesRead
    bytes += bytesRead
    if (bytes > maxBytes) {
      throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `${label} exceeds ${String(maxBytes)} bytes while reading`)
    }
    await writeAll(target, buffer, bytesRead, start)
    hash.update(buffer.subarray(0, bytesRead))
  }
  return { digest: hash.digest('hex'), bytes }
}

/**
 * Rehearse a migration plan against real files.
 *
 * Every entry is checked before any target write: source and target must
 * resolve to real files/directories inside their supplied real roots with no
 * symlink or junction component, the source must be a regular file, the source
 * digest must match, and an existing target must already have identical
 * content. Sources and existing targets are read through open file handles and
 * bounded by `maxFileBytes`. A conflicting target is failed rather than
 * overwritten; a source is never deleted or rewritten. Re-running with the
 * same plan is idempotent. An optional `recordMigration` sink receives every
 * final entry once, after the whole plan has settled.
 * @param input - entries, roots, read limit, and dry-run choice.
 * @returns final entries and aggregate report.
 */
export async function runMigrationRehearsal(input: {
  readonly entries: readonly MigrationFileEntry[]
  readonly sourceRoot: string
  readonly targetRoot: string
  readonly syntax?: PathSyntax
  readonly dryRun?: boolean
  /** Maximum bytes read from one source or existing target file. */
  readonly maxFileBytes?: number
  /** Durable audit sink; called once per entry after the whole plan settles. */
  readonly recordMigration?: (entry: MigrationEntry) => Promise<unknown>
}): Promise<MigrationRehearsalResult> {
  const syntax = input.syntax ?? pathSyntax()
  const maxFileBytes = input.maxFileBytes ?? REHEARSAL_MAX_FILE_BYTES
  if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes < 1) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration rehearsal maxFileBytes must be a positive integer')
  }
  const sourceRoot = await resolveRoot(input.sourceRoot, 'sourceRoot')
  const targetRoot = await resolveRoot(input.targetRoot, 'targetRoot')
  if (rootContains(sourceRoot.real, targetRoot.real, syntax) || rootContains(targetRoot.real, sourceRoot.real, syntax)) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', 'source and target directories must not overlap')
  }
  const dryRun = input.dryRun ?? false
  const before = new Map<string, SourceIdentity>()
  let bytesCopied = 0

  const entries: MigrationFileEntry[] = []
  for (const entry of input.entries) {
    let sourceHandle: FileHandle | undefined
    let targetHandle: FileHandle | undefined
    try {
      if (entry.targetWorkspaceId === 'UNASSIGNED') {
        throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'unassigned data cannot be copied to a workspace')
      }
      const sourceCandidate = await resolveCandidate(sourceRoot, entry.sourcePath, 'sourcePath', syntax)
      if (!sourceCandidate.exists || sourceCandidate.info === undefined || !sourceCandidate.info.isFile()) {
        throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `source is not a regular file: ${entry.sourcePath}`)
      }
      const openedSource = await openValidatedFile(sourceRoot, sourceCandidate, maxFileBytes, 'source', syntax)
      sourceHandle = openedSource.handle
      const sourceRead = await digestHandle(sourceHandle, maxFileBytes, 'source')
      before.set(entry.sourcePath, { digest: sourceRead.digest, dev: openedSource.info.dev, ino: openedSource.info.ino })
      if (sourceRead.digest !== digestHex(entry.sourceDigest)) {
        throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `source digest does not match: ${entry.sourcePath}`)
      }

      const targetCandidate = await resolveCandidate(targetRoot, entry.targetPath, 'targetPath', syntax)
      if (targetCandidate.exists) {
        if (targetCandidate.info === undefined || !targetCandidate.info.isFile()) {
          throw new WorkspaceError('MIGRATION_PATH_INVALID', `target is not a regular file: ${entry.targetPath}`)
        }
        const openedTarget = await openValidatedFile(targetRoot, targetCandidate, maxFileBytes, 'target', syntax)
        targetHandle = openedTarget.handle
        try {
          const targetRead = await digestHandle(targetHandle, maxFileBytes, 'target')
          if (targetRead.digest !== sourceRead.digest) {
            throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `target exists with different content; refusing to overwrite: ${entry.targetPath}`)
          }
        } finally {
          await targetHandle.close()
          targetHandle = undefined
        }
        entries.push({ ...entry, status: 'verified' })
        continue
      }

      if (dryRun) {
        entries.push({ ...entry, status: 'planned' })
        continue
      }

      await mkdir(dirname(targetCandidate.path), { recursive: true })
      const readyTarget = await resolveCandidate(targetRoot, entry.targetPath, 'targetPath', syntax)
      if (readyTarget.exists) {
        throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `target appeared before it could be created: ${entry.targetPath}`)
      }
      targetHandle = await open(readyTarget.real, 'wx')
      const openedTargetInfo = await targetHandle.stat()
      if (!openedTargetInfo.isFile()) {
        throw new WorkspaceError('MIGRATION_PATH_INVALID', `target is not a regular file: ${entry.targetPath}`)
      }
      const realTarget = await realpath(readyTarget.real)
      if (!rootContains(targetRoot.real, realTarget, syntax)
        || canonicalRoot(realTarget, syntax) === canonicalRoot(targetRoot.real, syntax)) {
        throw new WorkspaceError('MIGRATION_PATH_INVALID', `target resolves outside ${targetRoot.lexical}: ${entry.targetPath}`)
      }
      const copied = await copyHandle(sourceHandle, targetHandle, maxFileBytes, 'source')
      if (copied.digest !== sourceRead.digest) {
        throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `copied file digest does not match: ${entry.targetPath}`)
      }
      const targetStat = await targetHandle.stat()
      if (targetStat.size !== copied.bytes) {
        throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `copied file size does not match: ${entry.targetPath}`)
      }
      bytesCopied += copied.bytes
      entries.push({ ...entry, status: 'verified' })
    } catch (error) {
      entries.push({ ...entry, status: 'failed', error: messageOf(error) })
    } finally {
      if (targetHandle !== undefined) await targetHandle.close().catch(() => undefined)
      if (sourceHandle !== undefined) await sourceHandle.close().catch(() => undefined)
    }
  }

  if (input.recordMigration !== undefined) {
    for (const entry of entries) await input.recordMigration(entry)
  }

  let sourceUnchanged = true
  for (const [path, identity] of before) {
    let handle: FileHandle | undefined
    try {
      const candidate = await resolveCandidate(sourceRoot, path, 'sourcePath', syntax)
      const opened = await openValidatedFile(sourceRoot, candidate, maxFileBytes, 'source', syntax)
      handle = opened.handle
      const digest = await digestHandle(handle, maxFileBytes, 'source')
      if (opened.info.dev !== identity.dev || opened.info.ino !== identity.ino || digest.digest !== identity.digest) {
        sourceUnchanged = false
      }
    } catch {
      sourceUnchanged = false
    } finally {
      if (handle !== undefined) await handle.close().catch(() => undefined)
    }
  }

  const count = (status: MigrationStatus): number => entries.filter(entry => entry.status === status).length
  return {
    entries,
    report: {
      dryRun,
      total: entries.length,
      verified: count('verified'),
      failed: count('failed'),
      planned: count('planned'),
      bytesCopied,
      sourceUnchanged,
    },
  }
}
