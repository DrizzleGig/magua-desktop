/**
 * Route a workspace Host failure without turning background work into a global
 * crash. Desktop keeps several workspace Hosts alive; only the Host behind the
 * visible main window makes the whole app unrecoverable. A failed background or
 * target Host is already stopped by the workspace backend, so it is logged and
 * the remaining workspaces stay usable.
 * @module magua-desktop/workspace-host-failure
 */

/** One failure routed from a workspace Host process. */
export interface WorkspaceHostFailureOptions {
  /** Failed workspace. */
  readonly workspaceId: string
  /** Workspace currently shown by the main window. */
  readonly activeWorkspaceId: string | undefined
  /** Original Host failure. */
  readonly error: Error
  /** Reports a failure that requires global recovery. */
  reportFatal(error: Error): void
  /** Diagnostic sink for an isolated failure. */
  log(message: string, error: Error): void
}

/**
 * Report a Host failure globally only when it belongs to the active workspace.
 * @param options - failure, active workspace, and sinks.
 */
export function handleWorkspaceHostFailure(options: WorkspaceHostFailureOptions): void {
  if (options.activeWorkspaceId !== undefined && options.workspaceId === options.activeWorkspaceId) {
    options.reportFatal(options.error)
    return
  }
  options.log(`desktop: workspace ${options.workspaceId} host failed (isolated)`, options.error)
}
