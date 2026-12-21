/** Immutable fixed references to confirmed cross-workspace snapshot copies. */
import { createHash, randomUUID } from 'node:crypto'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { authorizeCrossMode } from '@magua/workspace-core'
import { ensureContainedDirectory, resolveContainedPath } from './workspace-cross-mode-paths.ts'
import type { CrossModeCopyMetadata } from './workspace-cross-mode-copy.ts'

/** Input for creating a confirmed fixed reference to one copied snapshot. */
export interface CreateCrossModeReferenceInput {
  /** Workspace receiving the reference. */
  readonly viewerWorkspaceId: string
  /** Workspace that owned the source file. */
  readonly sourceWorkspaceId: string
  /** Absolute library root of the receiving workspace. */
  readonly viewerLibraryRoot: string
  /** Relative metadata sidecar written by the confirmed copy operation. */
  readonly metadataPath: string
  /** Whether the author opened the explicit cross-workspace reader. */
  readonly explicit: boolean
  /** Whether the author confirmed creating this fixed reference. */
  readonly confirmed: boolean
  /** Optional caller-supplied reference ID; defaults to a random UUID. */
  readonly referenceId?: string
  /** Optional ISO timestamp; defaults to the current time. */
  readonly referencedAt?: string
}

/** Immutable record that points at a verified copied snapshot. */
export interface CrossModeReferenceRecord {
  /** Record schema version. */
  readonly version: 1
  /** New identity for this fixed reference. */
  readonly referenceId: string
  /** Copied snapshot identity from its metadata sidecar. */
  readonly copyId: string
  /** Workspace receiving the reference. */
  readonly viewerWorkspaceId: string
  /** Workspace that owned the source file. */
  readonly sourceWorkspaceId: string
  /** Source file name only. */
  readonly sourceFile: string
  /** Snapshot file relative to the viewer library. */
  readonly relativePath: string
  /** Snapshot byte count at confirmation time. */
  readonly bytes: number
  /** Snapshot SHA-256 at confirmation time. */
  readonly sha256: string
  /** Snapshot copy timestamp. */
  readonly copiedAt: string
  /** When the fixed reference was created. */
  readonly referencedAt: string
}

/** Newly written fixed reference and its path relative to the viewer library. */
export interface CrossModeReferenceResult extends CrossModeReferenceRecord {
  /** Reference record path relative to the viewer library. */
  readonly referencePath: string
}

/** Result of resolving one fixed reference without falling back to the live source. */
export type CrossModeReferenceStatus =
  | 'active'
  | 'reference-missing'
  | 'snapshot-missing'
  | 'integrity-mismatch'
  | 'invalid'

/** Resolution of one fixed reference ID. */
export interface CrossModeReferenceResolution {
  /** Whether the immutable snapshot is still present and matches its recorded digest. */
  readonly status: CrossModeReferenceStatus
  /** Validated record; null when no valid record was loaded. */
  readonly reference: CrossModeReferenceRecord | null
}

/** One listed reference id paired with its current resolution. */
export interface ListedCrossModeReference extends CrossModeReferenceResolution {
  /** Reference record identity from the file name. */
  readonly referenceId: string
}

const REFERENCE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/u
const SHA256 = /^[0-9a-f]{64}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validate one copied metadata sidecar before trusting its snapshot path. */
function isCopyMetadata(value: unknown): value is CrossModeCopyMetadata {
  return isRecord(value)
    && value.version === 1
    && typeof value.copyId === 'string' && value.copyId !== ''
    && typeof value.viewerWorkspaceId === 'string'
    && typeof value.sourceWorkspaceId === 'string'
    && typeof value.sourceFile === 'string'
    && typeof value.relativePath === 'string'
    && typeof value.bytes === 'number' && Number.isSafeInteger(value.bytes) && value.bytes >= 0
    && typeof value.sha256 === 'string' && SHA256.test(value.sha256)
    && typeof value.copiedAt === 'string'
}

/** Validate one stored fixed-reference record. */
function isReferenceRecord(value: unknown): value is CrossModeReferenceRecord {
  if (!isCopyMetadata(value)) return false
  return 'referenceId' in value && typeof value.referenceId === 'string'
    && REFERENCE_ID.test(value.referenceId)
    && 'referencedAt' in value && typeof value.referencedAt === 'string'
}

/** Normalize one library-relative path while refusing traversal segments. */
function normalizeRelative(relativePath: string): string | null {
  if (relativePath === '' || isAbsolute(relativePath)) return null
  const normalized = relativePath.replaceAll('\\', '/')
  if (normalized.startsWith('/')) return null
  if (normalized.split('/').some(part => part === '' || part === '.' || part === '..')) return null
  return normalized
}

/** Resolve a library-relative snapshot path only below imports/cross-mode. */
function snapshotRelative(relativePath: string): string | null {
  const normalized = normalizeRelative(relativePath)
  if (normalized === null || !normalized.startsWith('imports/cross-mode/')) return null
  return normalized
}

/** Resolve a relative metadata path below imports/cross-mode and the library root. */
function metadataRelative(relativePath: string): string | null {
  const normalized = normalizeRelative(relativePath)
  if (normalized === null || !normalized.startsWith('imports/cross-mode/') || !normalized.endsWith('.json')) return null
  return normalized
}

function readErrorCode(error: unknown): string | null {
  return isRecord(error) && typeof error.code === 'string' ? error.code : null
}

/**
 * Create an immutable fixed reference from one explicitly confirmed cross-workspace
 * snapshot. The policy is enforced inside the operation; metadata must match the
 * requesting workspaces, and the snapshot bytes must still match its recorded digest.
 * Every metadata/snapshot path and the reference directory must be real (not a
 * symbolic link or junction). The reference is a new record only and never copies
 * or rewrites source content.
 * @param input - viewer/source workspaces, copied metadata path, and author decisions.
 * @returns the verified immutable reference record.
 * @throws Error when policy denies creation or the copied snapshot cannot be verified.
 */
export async function createConfirmedCrossModeReference(
  input: CreateCrossModeReferenceInput,
): Promise<CrossModeReferenceResult> {
  const decision = authorizeCrossMode({
    viewerWorkspaceId: input.viewerWorkspaceId,
    sourceWorkspaceId: input.sourceWorkspaceId,
    operation: 'reference',
    explicit: input.explicit,
    confirmed: input.confirmed,
  })
  if (!decision.allowed) throw new Error(`${decision.code}: ${decision.reason}`)

  const root = resolve(input.viewerLibraryRoot)
  const metadataFile = metadataRelative(input.metadataPath)
  if (metadataFile === null) throw new Error('CROSS_MODE_REFERENCE_INVALID_METADATA')
  const metadataLocation = await resolveContainedPath(root, metadataFile)
  if (metadataLocation.state !== 'found' || !metadataLocation.stats.isFile()) {
    throw new Error('CROSS_MODE_REFERENCE_INVALID_METADATA')
  }
  let metadata: unknown
  try {
    metadata = JSON.parse(await readFile(metadataLocation.path, 'utf8'))
  } catch {
    throw new Error('CROSS_MODE_REFERENCE_INVALID_METADATA')
  }
  if (!isCopyMetadata(metadata)
    || metadata.viewerWorkspaceId !== input.viewerWorkspaceId
    || metadata.sourceWorkspaceId !== input.sourceWorkspaceId) {
    throw new Error('CROSS_MODE_REFERENCE_INVALID_METADATA')
  }
  const snapshotFile = snapshotRelative(metadata.relativePath)
  if (snapshotFile === null) throw new Error('CROSS_MODE_REFERENCE_INVALID_METADATA')
  const snapshotLocation = await resolveContainedPath(root, snapshotFile)
  if (snapshotLocation.state === 'missing') throw new Error('CROSS_MODE_REFERENCE_SNAPSHOT_MISSING')
  if (snapshotLocation.state !== 'found' || !snapshotLocation.stats.isFile()) {
    throw new Error('CROSS_MODE_REFERENCE_INVALID_METADATA')
  }
  let content: Buffer
  try {
    content = await readFile(snapshotLocation.path)
  } catch {
    throw new Error('CROSS_MODE_REFERENCE_SNAPSHOT_MISSING')
  }
  if (content.byteLength !== metadata.bytes
    || createHash('sha256').update(content).digest('hex') !== metadata.sha256) {
    throw new Error('CROSS_MODE_REFERENCE_INTEGRITY_MISMATCH')
  }

  const referenceId = input.referenceId ?? randomUUID()
  if (!REFERENCE_ID.test(referenceId)) throw new Error('CROSS_MODE_REFERENCE_INVALID_ID')
  const referencedAt = input.referencedAt ?? new Date().toISOString()
  const record: CrossModeReferenceRecord = {
    version: 1,
    referenceId,
    copyId: metadata.copyId,
    viewerWorkspaceId: metadata.viewerWorkspaceId,
    sourceWorkspaceId: metadata.sourceWorkspaceId,
    sourceFile: metadata.sourceFile,
    relativePath: metadata.relativePath,
    bytes: metadata.bytes,
    sha256: metadata.sha256,
    copiedAt: metadata.copiedAt,
    referencedAt,
  }
  let directory: string
  try {
    directory = await ensureContainedDirectory(root, ['imports', 'cross-mode', 'references'])
  } catch (error) {
    throw new Error(`CROSS_MODE_REFERENCE_FAILED: ${readErrorCode(error) ?? 'PATH_INVALID'}`)
  }
  try {
    await writeFile(join(directory, `${referenceId}.json`), `${JSON.stringify(record, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    })
  } catch (error) {
    throw new Error(`CROSS_MODE_REFERENCE_FAILED: ${readErrorCode(error) ?? 'WRITE_FAILED'}`)
  }
  return { ...record, referencePath: `imports/cross-mode/references/${referenceId}.json` }
}

/**
 * Resolve a fixed reference against its immutable copied snapshot. A missing or
 * modified snapshot never falls back to the live source; it reports a failure.
 * Symbolic links/junctions in the record or snapshot path resolve as invalid.
 * @param viewerLibraryRoot - absolute library root of the reference owner.
 * @param referenceId - reference ID created by createConfirmedCrossModeReference.
 * @returns resolution state and the validated reference record when available.
 */
export async function resolveCrossModeReference(
  viewerLibraryRoot: string,
  referenceId: string,
): Promise<CrossModeReferenceResolution> {
  if (!REFERENCE_ID.test(referenceId)) return { status: 'invalid', reference: null }
  const root = resolve(viewerLibraryRoot)
  const recordLocation = await resolveContainedPath(root, `imports/cross-mode/references/${referenceId}.json`)
  if (recordLocation.state === 'missing') return { status: 'reference-missing', reference: null }
  if (recordLocation.state !== 'found' || !recordLocation.stats.isFile()) return { status: 'invalid', reference: null }
  let raw: string
  try {
    raw = await readFile(recordLocation.path, 'utf8')
  } catch (error) {
    return { status: readErrorCode(error) === 'ENOENT' ? 'reference-missing' : 'invalid', reference: null }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'invalid', reference: null }
  }
  if (!isReferenceRecord(parsed) || parsed.referenceId !== referenceId) {
    return { status: 'invalid', reference: null }
  }
  const snapshotFile = snapshotRelative(parsed.relativePath)
  if (snapshotFile === null) return { status: 'invalid', reference: null }
  const snapshotLocation = await resolveContainedPath(root, snapshotFile)
  if (snapshotLocation.state === 'missing') return { status: 'snapshot-missing', reference: parsed }
  if (snapshotLocation.state !== 'found' || !snapshotLocation.stats.isFile()) {
    return { status: 'invalid', reference: parsed }
  }
  let content: Buffer
  try {
    content = await readFile(snapshotLocation.path)
  } catch (error) {
    return { status: readErrorCode(error) === 'ENOENT' ? 'snapshot-missing' : 'invalid', reference: parsed }
  }
  if (content.byteLength !== parsed.bytes
    || createHash('sha256').update(content).digest('hex') !== parsed.sha256) {
    return { status: 'integrity-mismatch', reference: parsed }
  }
  return { status: 'active', reference: parsed }
}

/**
 * List every fixed reference stored in one viewer library with its resolution.
 * Symbolic link/junction entries are not followed, and an unreadable directory
 * lists as empty rather than inventing records.
 * @param viewerLibraryRoot - absolute library root of the reference owner.
 * @returns references sorted by referenceId.
 */
export async function listCrossModeReferences(viewerLibraryRoot: string): Promise<ListedCrossModeReference[]> {
  const root = resolve(viewerLibraryRoot)
  const directory = await resolveContainedPath(root, 'imports/cross-mode/references')
  if (directory.state !== 'found' || !directory.stats.isDirectory()) return []
  let entries
  try {
    entries = await readdir(directory.path, { withFileTypes: true })
  } catch {
    return []
  }
  const ids = entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => entry.name.slice(0, -'.json'.length))
    .filter(id => REFERENCE_ID.test(id))
    .sort()
  const results: ListedCrossModeReference[] = []
  for (const referenceId of ids) {
    results.push({ referenceId, ...(await resolveCrossModeReference(root, referenceId)) })
  }
  return results
}

/**
 * Remove one fixed-reference record from a viewer library. The immutable
 * snapshot/copy itself is kept; only the record that points at it is removed.
 * @param viewerLibraryRoot - absolute library root of the reference owner.
 * @param referenceId - id of the reference record to revoke.
 * @returns true when a valid record was removed, false when absent or invalid.
 */
export async function revokeCrossModeReference(viewerLibraryRoot: string, referenceId: string): Promise<boolean> {
  if (!REFERENCE_ID.test(referenceId)) return false
  const root = resolve(viewerLibraryRoot)
  const located = await resolveContainedPath(root, `imports/cross-mode/references/${referenceId}.json`)
  if (located.state !== 'found' || !located.stats.isFile()) return false
  try {
    await rm(located.path)
  } catch {
    return false
  }
  return true
}

/** Bounded text preview of one fixed reference's immutable copied snapshot. */
export interface CrossModeReferencePreview extends CrossModeReferenceResolution {
  /** Decoded snapshot text; null unless the resolution is active. */
  readonly text: string | null
  /** Whether the snapshot text was shortened to the requested character limit. */
  readonly truncated: boolean
  /** Character limit used for the returned text. */
  readonly limit: number
}

/**
 * Read a bounded text preview of one fixed reference's copied snapshot. The
 * snapshot digest is verified from the same bytes that are decoded, and the
 * path must resolve through real (non-link) components. Missing or modified
 * snapshots never fall back to the live source.
 * @param viewerLibraryRoot - absolute library root of the reference owner.
 * @param referenceId - reference ID to preview.
 * @param maxChars - maximum characters returned from the snapshot text (default 8000).
 * @returns resolution plus preview text when the reference is active.
 */
export async function readCrossModeReferencePreview(
  viewerLibraryRoot: string,
  referenceId: string,
  maxChars = 8_000,
): Promise<CrossModeReferencePreview> {
  const limit = Number.isSafeInteger(maxChars) && maxChars > 0 ? maxChars : 8_000
  const resolution = await resolveCrossModeReference(viewerLibraryRoot, referenceId)
  if (resolution.status !== 'active' || resolution.reference === null) {
    return { ...resolution, text: null, truncated: false, limit }
  }
  const record = resolution.reference
  const relative = snapshotRelative(record.relativePath)
  if (relative === null) return { status: 'invalid', reference: null, text: null, truncated: false, limit }
  const root = resolve(viewerLibraryRoot)
  const location = await resolveContainedPath(root, relative)
  if (location.state === 'missing') {
    return { status: 'snapshot-missing', reference: record, text: null, truncated: false, limit }
  }
  if (location.state !== 'found' || !location.stats.isFile()) {
    return { status: 'invalid', reference: record, text: null, truncated: false, limit }
  }
  let content: Buffer
  try {
    content = await readFile(location.path)
  } catch (error) {
    const status = readErrorCode(error) === 'ENOENT' ? 'snapshot-missing' : 'invalid'
    return { status, reference: record, text: null, truncated: false, limit }
  }
  if (content.byteLength !== record.bytes
    || createHash('sha256').update(content).digest('hex') !== record.sha256) {
    return { status: 'integrity-mismatch', reference: record, text: null, truncated: false, limit }
  }
  const characters = Array.from(content.toString('utf8'))
  const truncated = characters.length > limit
  return {
    status: 'active',
    reference: record,
    text: truncated ? characters.slice(0, limit).join('') : characters.join(''),
    truncated,
    limit,
  }
}
