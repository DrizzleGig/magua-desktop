/**
 * Desktop resolution of the Windows restricted-token Host launcher.
 *
 * The launcher lives in the packaged DSH runtime's
 * `@deepseek-ai/dsh-sandbox-windows-acl` package. The Desktop bundle
 * deliberately does not import that package statically (electron-builder would
 * copy it beside the app without its peers), so it is addressed by absolute
 * packaged path exactly like the workspace fence module.
 *
 * Fail-closed: a packaged Windows app with workspace manifests must find the
 * launcher. Running the Host unisolated after a packaging regression would
 * silently drop the R23 B3 boundary.
 * @module magua-desktop/workspace-host-isolation
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopHostIsolation } from './host-process.ts'

/** Resolution options for {@link resolveHostLauncherEntry}. */
export interface ResolveHostLauncherOptions {
  /** Platform gate; defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform
  /** Existence check; defaults to `existsSync`. */
  readonly exists?: (path: string) => boolean
  /**
   * Throw when a Windows runtime lacks the launcher (packaged builds). False
   * lets an unpackaged development runtime run unisolated.
   */
  readonly required?: boolean
}

/**
 * Resolve the packaged launcher entry.
 * @param runtimeDir - packaged DSH runtime directory (`resources/app.asar/dsh` or the dev project).
 * @param options - platform gate, existence check, and fail-closed flag.
 * @returns the launcher path on Windows, or undefined elsewhere/unpackaged without it.
 * @throws when `required` and the Windows runtime lacks the launcher.
 */
export function resolveHostLauncherEntry(
  runtimeDir: string,
  options: ResolveHostLauncherOptions = {},
): string | undefined {
  if ((options.platform ?? process.platform) !== 'win32') return undefined
  const entry = join(runtimeDir, 'node_modules', '@deepseek-ai', 'dsh-sandbox-windows-acl', 'lib', 'host-launcher.js')
  if ((options.exists ?? existsSync)(entry)) return entry
  if (options.required === true) {
    throw new Error(`desktop: packaged Windows runtime has no restricted-token Host launcher: ${entry}`)
  }
  return undefined
}

/** One workspace's deny-only fence SID. */
export interface WorkspaceFenceEntry {
  /** Workspace id. */
  readonly workspaceId: string
  /** Derived fence SID for that workspace root. */
  readonly fenceSid: string
}

/**
 * Build the launcher configuration for one workspace: its own fence SID plus
 * every other workspace's fence SID for the protected IPC pipe DACL.
 * @param launcherEntry - resolved launcher path.
 * @param fences - every registered workspace's fence SID.
 * @param workspaceId - the workspace about to start.
 * @returns the launcher configuration.
 * @throws when the workspace has no fence entry (starting it unisolated would drop the boundary).
 */
export function workspaceHostIsolation(
  launcherEntry: string,
  fences: readonly WorkspaceFenceEntry[],
  workspaceId: string,
): DesktopHostIsolation {
  const own = fences.find(entry => entry.workspaceId === workspaceId)
  if (own === undefined) throw new Error(`desktop: workspace ${workspaceId} has no Windows read fence`)
  return {
    launcherEntry,
    fenceSid: own.fenceSid,
    deniedFenceSids: fences
      .filter(entry => entry.workspaceId !== workspaceId)
      .map(entry => entry.fenceSid),
  }
}
