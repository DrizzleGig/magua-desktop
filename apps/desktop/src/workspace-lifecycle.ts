/**
 * Workspace lifecycle aggregation for quit and update preparation.
 *
 * Desktop keeps one Host per workspace and starts them on demand. A quit or an
 * installer restart stops every Host, so the confirmation and the task lock
 * must consider every started Host, not only the one behind the visible
 * window. While either operation is being decided, switching workspaces and
 * starting new Hosts is refused so the checked set cannot grow behind the
 * dialog.
 * @module magua-desktop/workspace-lifecycle
 */

import type { DesktopQuitInspection } from './host-process.ts'

/** One Host inspection result: a real answer, unknown, or skipped. */
export type WorkspaceQuitInspection = DesktopQuitInspection | 'unknown'

/**
 * Merge quit inspections across every started Host.
 * @param inspections - each Host's answer; unknown when it missed its deadline.
 * @returns undefined when no Host was inspected, unknown when any inspection
 * failed, otherwise the OR of every Host's active/scheduled flags.
 */
export function mergeQuitInspections(
  inspections: readonly WorkspaceQuitInspection[],
): DesktopQuitInspection | 'unknown' | undefined {
  if (inspections.length === 0) return undefined
  if (inspections.includes('unknown')) return 'unknown'
  return {
    activeTasks: inspections.some(inspection => inspection !== 'unknown' && inspection.activeTasks),
    scheduledTasks: inspections.some(inspection => inspection !== 'unknown' && inspection.scheduledTasks),
  }
}

/**
 * Merge the `updateTasks('inspect'|'lock')` answers of every started Host.
 * @param active - one boolean per Host.
 * @returns whether any Host still has active tasks.
 */
export function mergeTaskActivity(active: readonly boolean[]): boolean {
  return active.some(Boolean)
}

/** Why workspace switching and new Host starts are currently blocked. */
export type WorkspaceOperationReason = 'quit' | 'update'

/** A workspace switch or start attempted during quit/update preparation. */
export class DesktopWorkspaceBusyError extends Error {
  /** @param reason - operation that owns the workspace set. */
  constructor(readonly reason: WorkspaceOperationReason) {
    super(`desktop: workspace changes are blocked while ${reason} is being prepared`)
    this.name = 'DesktopWorkspaceBusyError'
  }
}

/**
 * One exclusive lifecycle operation at a time. Entering an already-held gate
 * returns a no-op release so a repeated quit request cannot unlock the first
 * operation.
 */
export class WorkspaceOperationGate {
  #reason: WorkspaceOperationReason | undefined

  /** @returns the active operation, or undefined when workspaces may change. */
  get reason(): WorkspaceOperationReason | undefined {
    return this.#reason
  }

  /**
   * Block workspace changes for one operation.
   * @param reason - operation starting.
   * @returns release; a no-op when this gate is already held.
   */
  begin(reason: WorkspaceOperationReason): () => void {
    if (this.#reason !== undefined) return () => {}
    this.#reason = reason
    return () => {
      if (this.#reason === reason) this.#reason = undefined
    }
  }

  /**
   * @throws DesktopWorkspaceBusyError while either operation is being prepared.
   */
  assertAvailable(): void {
    if (this.#reason !== undefined) throw new DesktopWorkspaceBusyError(this.#reason)
  }
}
