/**
 * Bind fatal-recovery profile maintenance to the workspace that failed.
 *
 * The default Harness home is shared with npm-installed DSH; disabling plugins
 * there would edit unrelated configuration and leave the broken workspace
 * untouched. Workspace mode always targets the active workspace profile.
 * @module magua-desktop/recovery-profile
 */

import { join } from 'node:path'

/** Profile location used for recovery plugin disabling. */
export interface RecoveryProfileTarget {
  /** DSH profile directory. */
  readonly profile: string
  /** Profile lock file. */
  readonly lock: string
  /** Workspace the profile belongs to, absent outside workspace mode. */
  readonly workspaceId?: string
}

/**
 * @param activeWorkspace - active workspace and its resolved profile, when workspace mode is on.
 * @param fallback - default Desktop paths outside workspace mode.
 * @returns the profile recovery must modify.
 */
export function resolveRecoveryProfileTarget(
  activeWorkspace: { readonly workspaceId: string; readonly profile: string } | undefined,
  fallback: RecoveryProfileTarget,
): RecoveryProfileTarget {
  if (activeWorkspace === undefined) return fallback
  return {
    profile: activeWorkspace.profile,
    lock: join(activeWorkspace.profile, 'lock'),
    workspaceId: activeWorkspace.workspaceId,
  }
}
