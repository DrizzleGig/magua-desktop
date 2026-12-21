/** Decide whether this Desktop boot should create the four workspaces by default. */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** Why this launch selected or skipped automatic workspace creation. */
export type WorkspaceStartupReason =
  | 'explicit-setup'
  | 'setup-disabled'
  | 'registry'
  | 'existing-data'
  | 'fresh-default'

/** Automatic workspace-creation decision for one Desktop launch. */
export interface WorkspaceStartupPolicy {
  /** Whether bootstrap should create the four workspaces when no registry exists. */
  readonly create: boolean
  /** The input that decided the action. */
  readonly reason: WorkspaceStartupReason
}

/** Environment fields that influence whether a first launch creates workspaces. */
export interface WorkspaceStartupEnvironment {
  /** `1` requests four-workspace setup; `0` forces the legacy shared path. */
  readonly MAGUA_WORKSPACE_SETUP?: string | undefined
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

function hasExistingEntries(root: string): boolean {
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch (error: unknown) {
    // An unreadable directory is unproven state, never an empty first run.
    return !isMissing(error)
  }
  return entries.length > 0
}

/**
 * Decide whether a boot may create four isolated workspaces. A registry is
 * never recreated and an existing Magua data directory is never taken over by
 * an implicit setup. `MAGUA_WORKSPACE_SETUP=1` keeps the explicit override;
 * `=0` turns automatic first-run creation off for diagnostics and tests.
 * @param root - Magua data root that also holds workspace-registry.json.
 * @param env - workspace startup environment fields.
 * @returns the creation flag and the evidence controlling it.
 */
export function decideWorkspaceStartup(
  root: string,
  env: WorkspaceStartupEnvironment,
): WorkspaceStartupPolicy {
  const setup = env.MAGUA_WORKSPACE_SETUP?.trim()
  if (setup === '1') return { create: true, reason: 'explicit-setup' }
  if (setup === '0') return { create: false, reason: 'setup-disabled' }
  if (existsSync(join(root, 'workspace-registry.json'))) return { create: false, reason: 'registry' }
  if (hasExistingEntries(root)) return { create: false, reason: 'existing-data' }
  return { create: true, reason: 'fresh-default' }
}
