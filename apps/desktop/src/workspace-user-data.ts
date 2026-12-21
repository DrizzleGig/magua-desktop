/** Resolve a per-workspace Electron userData directory. */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SAFE_WORKSPACE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/**
 * @param root - workspace registry root, when workspace mode is enabled.
 * @param activeId - active workspace id.
 * @returns the isolated Electron userData directory, or undefined outside workspace mode.
 */
export function resolveWorkspaceUserDataDirectory(
  root: string | undefined,
  activeId: string | undefined,
): string | undefined {
  if (root === undefined || root.trim() === '' || activeId === undefined || activeId.trim() === '') return undefined
  if (!SAFE_WORKSPACE_ID.test(activeId)) return undefined
  return join(resolve(root), 'workspaces', activeId, 'electron-user-data')
}

/**
 * Read the persisted active id without creating anything. An unreadable or
 * malformed registry simply means no workspace userData directory.
 * @param root - workspace registry root.
 * @returns the active workspace id, when the registry names one.
 */
export function readActiveWorkspaceIdSync(root: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(root, 'workspace-registry.json'), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const active = (parsed as { activeWorkspaceId?: unknown }).activeWorkspaceId
    return typeof active === 'string' && SAFE_WORKSPACE_ID.test(active) ? active : undefined
  } catch (_unreadableRegistry) {
    // No registry yet, or a corrupt one: stay on the shared userData path.
    return undefined
  }
}
