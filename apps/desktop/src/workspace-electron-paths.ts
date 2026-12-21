/** Early Electron paths derived from the same workspace registry the Desktop bootstrap will load. */
import { join } from 'node:path'
import { readActiveWorkspaceIdSync, resolveWorkspaceUserDataDirectory } from './workspace-user-data.ts'
import { workspaceRendererStorageRoot } from './renderer-storage.ts'
import { decideWorkspaceStartup, type WorkspaceStartupPolicy } from './workspace-startup-policy.ts'

/** Environment fields that select the workspace root and active workspace. */
export interface WorkspaceElectronEnvironment {
  /** Explicit workspace registry root; defaults to `<appData>/Magua`. */
  readonly MAGUA_WORKSPACE_ROOT?: string
  /** Explicit active workspace id; otherwise the persisted registry value wins. */
  readonly MAGUA_WORKSPACE_ACTIVE?: string
  /** First-run workspace setup flag. */
  readonly MAGUA_WORKSPACE_SETUP?: string
}

/**
 * Keep stable registry detection independent of Electron caches and developer overrides.
 * @param appData The Windows roaming application-data directory.
 * @returns The only workspace override for an installed stable build.
 */
export function stableWindowsWorkspaceEnvironment(appData: string): WorkspaceElectronEnvironment {
  return { MAGUA_WORKSPACE_ROOT: join(appData, 'Magua Desktop', 'registry') }
}

/** Inputs used before Electron opens its cache. */
export interface WorkspaceElectronPathInput {
  /** Electron's application-data root (normally `%APPDATA%`). */
  readonly appDataPath: string
  /** Workspace-selecting process environment. */
  readonly env: WorkspaceElectronEnvironment
}

/** Electron paths for one boot. */
export interface WorkspaceElectronPaths {
  /** Workspace registry root used by both the early path setup and main bootstrap. */
  readonly root: string
  /** Whether this boot should create the default four workspaces when the registry is absent. */
  readonly startup: WorkspaceStartupPolicy
  /** Active workspace when one is known before app ready. */
  readonly activeId?: string
  /** Per-workspace Electron userData directory, when workspace mode owns this boot. */
  readonly userData?: string
  /** Stable renderer partition directory, when workspace mode owns this boot. */
  readonly rendererStorage?: string
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

/**
 * Resolve the registry root and the storage paths Electron needs before it
 * creates a cache. A fresh Magua root defaults to the four-workspace setup;
 * an existing root without a registry, or `MAGUA_WORKSPACE_SETUP=0`, takes the
 * legacy shared path so existing data is never moved implicitly. This only
 * computes paths and the creation flag: registry creation and validation
 * remain with the main bootstrap.
 * @param input - app-data root and workspace-selecting environment variables.
 * @returns consistent registry, userData, and renderer-storage paths for this boot.
 */
export function resolveWorkspaceElectronPaths(input: WorkspaceElectronPathInput): WorkspaceElectronPaths {
  const root = nonEmpty(input.env.MAGUA_WORKSPACE_ROOT) ?? join(input.appDataPath, 'Magua')
  const startup = decideWorkspaceStartup(root, input.env)
  const configuredActive = nonEmpty(input.env.MAGUA_WORKSPACE_ACTIVE)
  const persistedActive = readActiveWorkspaceIdSync(root)
  const activeId = configuredActive ?? persistedActive ?? (startup.create ? 'ws-novel' : undefined)
  const userData = resolveWorkspaceUserDataDirectory(root, activeId)
  if (userData === undefined) return { root, startup, ...(activeId === undefined ? {} : { activeId }) }
  return {
    root,
    startup,
    ...(activeId === undefined ? {} : { activeId }),
    userData,
    rendererStorage: workspaceRendererStorageRoot(root),
  }
}
