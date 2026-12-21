/** Workspace manifest validation and set-level ownership checks. */
import { findRootConflicts } from './roots.ts'
import { WorkspaceError, WorkspaceRootConflictError } from './errors.ts'
import { isModeId } from './modes.ts'
import type {
  ModeId,
  RootEntry,
  WorkspaceDataRoots,
  WorkspaceManifest,
  WorkspaceRuntime,
  WorkspaceStatus,
} from './types.ts'
import type { PathSyntax } from './roots.ts'
import { pathSyntax } from './roots.ts'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `${field} must be an object`)
  }
  return value as Record<string, unknown>
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `${field} must be a non-empty string`)
  }
  return value.trim()
}

function identifier(value: unknown, field: string): string {
  const result = text(value, field)
  if (!ID_PATTERN.test(result)) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `${field} must be a safe identifier: ${result}`)
  }
  return result
}

function status(value: unknown): WorkspaceStatus {
  switch (value) {
    case 'preparing':
    case 'ready':
    case 'migrating':
    case 'blocked':
    case 'disabled':
      return value
    default:
      throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `status is not a known workspace state: ${String(value)}`)
  }
}

function mode(value: unknown): ModeId {
  if (!isModeId(value)) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `modeId is not one of the four product modes: ${String(value)}`)
  }
  return value
}

function runtime(value: unknown): WorkspaceRuntime {
  const source = record(value, 'runtime')
  const homeRef = text(source.homeRef, 'runtime.homeRef')
  const profile = identifier(source.profile, 'runtime.profile')
  const defaultPreset = text(source.defaultPreset, 'runtime.defaultPreset')
  const defaultDshWorkspaceId = source.defaultDshWorkspaceId === undefined
    ? undefined
    : identifier(source.defaultDshWorkspaceId, 'runtime.defaultDshWorkspaceId')
  return {
    homeRef,
    profile,
    defaultPreset,
    ...(defaultDshWorkspaceId === undefined ? {} : { defaultDshWorkspaceId }),
  }
}

function dataRoots(value: unknown, syntax: PathSyntax): WorkspaceDataRoots {
  const source = record(value, 'dataRoots')
  const library = text(source.library, 'dataRoots.library')
  const tasks = text(source.tasks, 'dataRoots.tasks')
  const backups = text(source.backups, 'dataRoots.backups')
  const roots = { library, tasks, backups }
  const entries: RootEntry[] = [
    { workspaceId: 'workspace', kind: 'library', path: library },
    { workspaceId: 'workspace', kind: 'tasks', path: tasks },
    { workspaceId: 'workspace', kind: 'backups', path: backups },
  ]
  const conflicts = findRootConflicts(entries, syntax)
  if (conflicts.length > 0) {
    throw new WorkspaceRootConflictError(conflicts)
  }
  return roots
}

/**
 * Validate one manifest without touching the filesystem.
 * @param value - parsed JSON value.
 * @param syntax - path syntax used for root validation.
 * @returns a new manifest with trimmed strings.
 */
export function parseWorkspaceManifest(value: unknown, syntax: PathSyntax = pathSyntax()): WorkspaceManifest {
  const source = record(value, 'workspace manifest')
  if (source.schemaVersion !== 1) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `schemaVersion must be 1, received ${String(source.schemaVersion)}`)
  }
  const workspaceId = identifier(source.workspaceId, 'workspaceId')
  const profileId = identifier(source.profileId, 'profileId')
  const displayName = text(source.displayName, 'displayName')
  const storageGeneration = source.storageGeneration
  if (typeof storageGeneration !== 'number' || !Number.isSafeInteger(storageGeneration) || storageGeneration < 1) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', 'storageGeneration must be a positive integer')
  }
  const createdAt = text(source.createdAt, 'createdAt')
  if (Number.isNaN(Date.parse(createdAt))) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `createdAt must be a parseable ISO-8601 instant: ${createdAt}`)
  }
  const modeId = mode(source.modeId)
  const manifest: WorkspaceManifest = {
    schemaVersion: 1,
    workspaceId,
    profileId,
    modeId,
    displayName,
    storageGeneration,
    runtime: runtime(source.runtime),
    dataRoots: dataRoots(source.dataRoots, syntax),
    status: status(source.status),
    createdAt,
  }
  return manifest
}

/**
 * @param manifest - validated workspace manifest.
 * @returns its three writable roots labelled for conflict reporting.
 */
export function workspaceRootEntries(manifest: WorkspaceManifest): RootEntry[] {
  return [
    { workspaceId: manifest.workspaceId, kind: 'library', path: manifest.dataRoots.library },
    { workspaceId: manifest.workspaceId, kind: 'tasks', path: manifest.dataRoots.tasks },
    { workspaceId: manifest.workspaceId, kind: 'backups', path: manifest.dataRoots.backups },
  ]
}

/**
 * Validate a set of manifests and reject duplicate workspace ids or shared roots.
 * @param values - parsed manifest values.
 * @param syntax - path syntax used for root validation.
 * @returns validated manifests in input order.
 */
export function parseWorkspaceSet(values: readonly unknown[], syntax: PathSyntax = pathSyntax()): WorkspaceManifest[] {
  const manifests = values.map(value => parseWorkspaceManifest(value, syntax))
  const seen = new Set<string>()
  for (const manifest of manifests) {
    if (seen.has(manifest.workspaceId)) {
      throw new WorkspaceError('WORKSPACE_ID_DUPLICATE', `duplicate workspaceId: ${manifest.workspaceId}`)
    }
    seen.add(manifest.workspaceId)
  }
  const entries = manifests.flatMap(manifest => workspaceRootEntries(manifest))
  const conflicts = findRootConflicts(entries, syntax)
  if (conflicts.length > 0) throw new WorkspaceRootConflictError(conflicts)
  return manifests
}
