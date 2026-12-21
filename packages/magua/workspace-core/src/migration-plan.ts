/** Read-only directory plan for a migration preview: digest, map, never write. */
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { lstat, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { WorkspaceError } from './errors.ts'
import { canonicalRoot, pathSyntax, rootContains } from './roots.ts'
import type { PathSyntax } from './roots.ts'
import type { MigrationFileEntry } from './migration-files.ts'

/** One source file the plan could not include, with the reason. */
export interface DirectoryMigrationSkip {
  /** Source-relative path using forward slashes. */
  readonly relativePath: string
  /** Why the file is not in the plan. */
  readonly reason: string
}

/** Plan for importing one directory into a workspace `imports/` subtree. */
export interface DirectoryMigrationPlan {
  /** Entries ready for `runMigrationRehearsal`. */
  readonly entries: readonly MigrationFileEntry[]
  /** Files excluded before rehearsal. */
  readonly skipped: readonly DirectoryMigrationSkip[]
  /** Whether any traversal limit stopped the walk. */
  readonly truncated: boolean
  /** Which limit stopped the walk, when truncated is true. */
  readonly truncatedBy?: 'entries' | 'files' | 'directories' | 'totalBytes'
}

/** Limits that keep a preview bounded on large legacy directories. */
export interface DirectoryMigrationLimits {
  /** Maximum regular files included; the walk stops at this count. */
  readonly maxFiles: number
  /** Maximum size of one source file. */
  readonly maxFileBytes: number
  /** Maximum combined size of included files; defaults to 200,000,000 bytes. */
  readonly maxTotalBytes?: number
  /** Maximum directories read, including the source root; defaults to 2,000. */
  readonly maxDirectories?: number
  /** Maximum directory entries visited, including skipped ones; defaults to 10,000. */
  readonly maxEntries?: number
}

/** Bounded defaults for a Desktop preview. */
export const DIRECTORY_MIGRATION_LIMITS: DirectoryMigrationLimits = {
  maxFiles: 2_000,
  maxFileBytes: 5_000_000,
  maxTotalBytes: 200_000_000,
  maxDirectories: 2_000,
  maxEntries: 10_000,
}

const DEFAULT_MAX_TOTAL_BYTES = 200_000_000
const DEFAULT_MAX_DIRECTORIES = 2_000
const DEFAULT_MAX_ENTRIES = 10_000

type TruncationReason = NonNullable<DirectoryMigrationPlan['truncatedBy']>

interface WalkState {
  readonly files: string[]
  readonly skipped: DirectoryMigrationSkip[]
  totalBytes: number
  directories: number
  entries: number
  truncatedBy?: TruncationReason
}

function positiveLimit(value: number | undefined, fallback: number): number {
  const effective = value ?? fallback
  return Number.isSafeInteger(effective) && effective >= 1 ? effective : Number.NaN
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function slashPath(value: string): string {
  return value.split(sep).join('/')
}

async function fileDigest(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

function migrationId(sourceRoot: string, relativePath: string): string {
  return `import-${createHash('sha256').update(`${sourceRoot}\0${relativePath}`).digest('hex').slice(0, 16)}`
}

async function walk(
  root: string,
  limits: Required<DirectoryMigrationLimits>,
): Promise<WalkState> {
  const state: WalkState = { files: [], skipped: [], totalBytes: 0, directories: 0, entries: 0 }
  const stack: Array<{ readonly path: string; readonly isRoot: boolean }> = [{ path: root, isRoot: true }]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined) break
    if (!current.isRoot) {
      state.entries += 1
      if (state.entries > limits.maxEntries) {
        state.truncatedBy = 'entries'
        break
      }
    }
    let info
    try {
      info = await lstat(current.path)
    } catch (error) {
      state.skipped.push({ relativePath: slashPath(relative(root, current.path)), reason: messageOf(error) })
      continue
    }
    if (info.isSymbolicLink()) {
      state.skipped.push({ relativePath: slashPath(relative(root, current.path)), reason: 'symbolic links are not followed' })
      continue
    }
    if (info.isDirectory()) {
      state.directories += 1
      if (state.directories > limits.maxDirectories) {
        state.truncatedBy = 'directories'
        break
      }
      const names = await readdir(current.path, { withFileTypes: true })
      names.sort((left, right) => left.name.localeCompare(right.name))
      for (const name of [...names].reverse()) {
        stack.push({ path: join(current.path, name.name), isRoot: false })
      }
      continue
    }
    if (!info.isFile()) {
      state.skipped.push({ relativePath: slashPath(relative(root, current.path)), reason: 'not a regular file' })
      continue
    }
    if (info.size > limits.maxFileBytes) {
      state.skipped.push({
        relativePath: slashPath(relative(root, current.path)),
        reason: `file exceeds ${String(limits.maxFileBytes)} bytes`,
      })
      continue
    }
    if (state.files.length >= limits.maxFiles) {
      state.truncatedBy = 'files'
      break
    }
    if (state.totalBytes + info.size > limits.maxTotalBytes) {
      state.truncatedBy = 'totalBytes'
      break
    }
    state.files.push(current.path)
    state.totalBytes += info.size
  }
  return state
}

/**
 * Build a deterministic dry-run plan for every regular file below `sourceRoot`.
 * Files map to `<targetRoot>/<importsDirectory>/<relative path>`, so a preview
 * never overwrites an existing target silently and the caller can settle the
 * plan with `runMigrationRehearsal({ dryRun: true })`.
 * @param input - source and target roots, owner workspace, limits.
 * @returns entries, skipped files, and whether the walk hit its file limit.
 */
export async function planDirectoryMigration(input: {
  readonly sourceRoot: string
  readonly targetRoot: string
  readonly targetWorkspaceId: string
  readonly importsDirectory?: string
  readonly limits?: DirectoryMigrationLimits
  readonly syntax?: PathSyntax
}): Promise<DirectoryMigrationPlan> {
  const syntax = input.syntax ?? pathSyntax()
  const sourceRoot = canonicalRoot(input.sourceRoot, syntax)
  const targetRoot = canonicalRoot(input.targetRoot, syntax)
  const sourceInfo = await lstat(sourceRoot)
  if (!sourceInfo.isDirectory() || sourceInfo.isSymbolicLink()) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `source must be a real directory: ${input.sourceRoot}`)
  }
  if (rootContains(sourceRoot, targetRoot, syntax) || rootContains(targetRoot, sourceRoot, syntax)) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', 'source and target directories must not overlap')
  }
  if (input.targetWorkspaceId === 'UNASSIGNED') {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'unassigned data cannot be copied to a workspace')
  }
  const imports = input.importsDirectory ?? 'imports'
  if (imports.trim() === '' || imports.startsWith('/') || imports.startsWith('\\')
    || imports.split(/[\\/]/u).includes('..')) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `imports directory must be a simple relative path: ${imports}`)
  }
  const limits = input.limits ?? DIRECTORY_MIGRATION_LIMITS
  const maxFiles = positiveLimit(limits.maxFiles, 0)
  const maxFileBytes = positiveLimit(limits.maxFileBytes, 0)
  const maxTotalBytes = positiveLimit(limits.maxTotalBytes, DEFAULT_MAX_TOTAL_BYTES)
  const maxDirectories = positiveLimit(limits.maxDirectories, DEFAULT_MAX_DIRECTORIES)
  const maxEntries = positiveLimit(limits.maxEntries, DEFAULT_MAX_ENTRIES)
  if ([maxFiles, maxFileBytes, maxTotalBytes, maxDirectories, maxEntries].some(value => Number.isNaN(value))) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration preview limits must be positive integers')
  }
  const walked = await walk(sourceRoot, { maxFiles, maxFileBytes, maxTotalBytes, maxDirectories, maxEntries })
  const entries: MigrationFileEntry[] = []
  for (const sourcePath of walked.files) {
    const relativePath = slashPath(relative(sourceRoot, sourcePath))
    const targetPath = join(targetRoot, imports, ...relativePath.split('/'))
    const digest = await fileDigest(sourcePath)
    entries.push({
      migrationId: migrationId(sourceRoot, relativePath),
      sourceType: 'file',
      sourceId: relativePath,
      sourceDigest: `sha256:${digest}`,
      targetWorkspaceId: input.targetWorkspaceId,
      status: 'planned',
      sourcePath,
      targetPath,
    })
  }
  return {
    entries,
    skipped: walked.skipped,
    truncated: walked.truncatedBy !== undefined,
    ...(walked.truncatedBy === undefined ? {} : { truncatedBy: walked.truncatedBy }),
  }
}
