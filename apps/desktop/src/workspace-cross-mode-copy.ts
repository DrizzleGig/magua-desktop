/** Confirmed cross-workspace copy creates a new file in the viewer's own library. */
import { createHash, randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { authorizeCrossMode } from '@magua/workspace-core'
import { ensureContainedDirectory } from './workspace-cross-mode-paths.ts'

/** Input for one explicitly confirmed cross-workspace text copy. */
export interface CrossModeCopyInput {
  /** Workspace receiving the independent copy. */
  readonly viewerWorkspaceId: string
  /** Workspace that owns the source file. */
  readonly sourceWorkspaceId: string
  /** Absolute library root of the receiving workspace. */
  readonly viewerLibraryRoot: string
  /** Source file name, as shown in the preview. */
  readonly sourceName: string
  /** UTF-8 text already validated by the explicit reader. */
  readonly content: string
  /** Whether the author opened the explicit cross-workspace reader. */
  readonly explicit: boolean
  /** Whether the author confirmed this copy action. */
  readonly confirmed: boolean
  /** Optional caller-supplied copy ID and filename token; defaults to a random UUID. */
  readonly nonce?: string
  /** Optional ISO timestamp for the snapshot; defaults to the current time. */
  readonly copiedAt?: string
}

/** Metadata persisted beside one confirmed cross-workspace snapshot. */
export interface CrossModeCopyMetadata {
  /** Metadata schema version. */
  readonly version: 1
  /** New identity for this independent copy. */
  readonly copyId: string
  /** Workspace receiving the independent copy. */
  readonly viewerWorkspaceId: string
  /** Workspace that owns the source file. */
  readonly sourceWorkspaceId: string
  /** Source file name only; no directory or absolute path is stored. */
  readonly sourceFile: string
  /** Destination relative to the receiving library root. */
  readonly relativePath: string
  /** Number of UTF-8 bytes in the copied content. */
  readonly bytes: number
  /** Lowercase SHA-256 of the UTF-8 bytes in the copied file. */
  readonly sha256: string
  /** ISO timestamp when the independent copy was created. */
  readonly copiedAt: string
}

/** Result of one newly written cross-workspace copy. */
export interface CrossModeCopyResult {
  /** New identity stored in the copy metadata. */
  readonly copyId: string
  /** Safe destination file name. */
  readonly name: string
  /** Destination relative to the receiving library root. */
  readonly relativePath: string
  /** Metadata sidecar relative to the receiving library root. */
  readonly metadataPath: string
  /** Number of UTF-8 bytes written. */
  readonly bytes: number
  /** Lowercase SHA-256 of the copied UTF-8 bytes. */
  readonly sha256: string
  /** ISO timestamp when the independent copy was created. */
  readonly copiedAt: string
}

/**
 * Build a safe destination basename that cannot traverse outside its directory.
 * @param sourceName - original source file name or path.
 * @param nonce - caller token that keeps distinct copies from colliding.
 * @returns a sanitized file name with a unique token prefix.
 */
export function crossModeCopyName(sourceName: string, nonce: string): string {
  const token = nonce.replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 36) || 'copy'
  const cleaned = basename(sourceName)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/gu, '_')
    .replace(/[. ]+$/gu, '')
    .trim()
  const suffix = Array.from(cleaned).slice(0, 100).join('') || 'file'
  return `cross-${token}-${suffix}`
}

/**
 * Copy one confirmed cross-workspace text into the viewer's own imports directory,
 * with an independent snapshot ID and metadata sidecar. The policy check runs
 * inside this operation, exclusive creation prevents overwriting, and a failed
 * metadata write removes this call's newly written data file.
 * @param input - source, receiving library, content, author decisions, and optional nonce.
 * @returns destination name, relative path, and written byte count.
 * @throws Error when policy denies the copy or exclusive creation fails.
 */
export async function copyConfirmedCrossModeFile(input: CrossModeCopyInput): Promise<CrossModeCopyResult> {
  const decision = authorizeCrossMode({
    viewerWorkspaceId: input.viewerWorkspaceId,
    sourceWorkspaceId: input.sourceWorkspaceId,
    operation: 'copy',
    explicit: input.explicit,
    confirmed: input.confirmed,
  })
  if (!decision.allowed) throw new Error(`${decision.code}: ${decision.reason}`)

  const copyId = input.nonce ?? randomUUID()
  const name = crossModeCopyName(input.sourceName, copyId)
  let directory: string
  try {
    directory = await ensureContainedDirectory(input.viewerLibraryRoot, ['imports', 'cross-mode'])
  } catch (error) {
    throw copyFailure(error)
  }
  const destination = join(directory, name)
  const metadataFile = `${destination}.json`
  const relativePath = `imports/cross-mode/${name}`
  const metadataPath = `${relativePath}.json`
  const bytes = Buffer.byteLength(input.content, 'utf8')
  const sha256 = createHash('sha256').update(input.content, 'utf8').digest('hex')
  const copiedAt = input.copiedAt ?? new Date().toISOString()
  const metadata: CrossModeCopyMetadata = {
    version: 1,
    copyId,
    viewerWorkspaceId: input.viewerWorkspaceId,
    sourceWorkspaceId: input.sourceWorkspaceId,
    sourceFile: basename(input.sourceName),
    relativePath,
    bytes,
    sha256,
    copiedAt,
  }
  let wroteData = false
  try {
    await writeFile(destination, input.content, { encoding: 'utf8', flag: 'wx' })
    wroteData = true
  } catch (error) {
    throw copyFailure(error)
  }
  let wroteMetadata = false
  try {
    const storedHash = createHash('sha256').update(await readFile(destination)).digest('hex')
    if (storedHash !== sha256) throw Object.assign(new Error('copy digest mismatch'), { code: 'INTEGRITY_MISMATCH' })
    await writeFile(metadataFile, `${JSON.stringify(metadata, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    wroteMetadata = true
  } catch (error) {
    if (wroteMetadata) await rm(metadataFile, { force: true }).catch(() => undefined)
    if (wroteData) await rm(destination, { force: true }).catch(() => undefined)
    throw copyFailure(error)
  }
  return {
    copyId,
    name,
    relativePath,
    metadataPath,
    bytes,
    sha256,
    copiedAt,
  }
}

/** Normalize one filesystem failure to a path-free audit code. */
function copyFailure(error: unknown): Error {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : 'COPY_FAILED'
  return new Error(`CROSS_MODE_COPY_FAILED: ${code}`)
}
