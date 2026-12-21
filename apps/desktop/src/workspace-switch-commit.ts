/** Commit and roll back a drained, frozen workspace switch against registry, backend and window state. */
import { WorkspaceActivationStaleError } from '@magua/workspace-core'

/** Side-effecting operations needed for the post-drain commit of one workspace switch. */
export interface WorkspaceSwitchCommitOptions<TWindow> {
  /** Active workspace before the switch; absent in a single-workspace composition. */
  readonly previousWorkspaceId: string | undefined
  /** Workspace the user selected. */
  readonly targetWorkspaceId: string
  /** Window shown before the switch and restored when target presentation fails. */
  readonly previousWindow: TWindow | undefined
  /** Current in-memory active workspace, updated by the backend activation callback. */
  readonly currentWorkspaceId: () => string | undefined
  /** Workspace currently published by the Desktop backend. */
  readonly backendActiveId: () => string | undefined
  /** Restore the main-process workspace state (paths, fences, recovery profile). */
  readonly setActiveWorkspace: (workspaceId: string) => void
  /** Persist the selected workspace in the workspace registry. */
  readonly setRegistryActive: (workspaceId: string) => Promise<void>
  /** Publish a workspace in the Desktop backend and its Host pool. */
  readonly switchBackend: (workspaceId: string) => Promise<void>
  /** True while shutdown or quit preparation owns the lifecycle. */
  readonly isQuitting: () => boolean
  /** Create the replacement main window for the target workspace. */
  readonly createWindow: () => TWindow
  /** Navigate the newly created main window to its application URL. */
  readonly navigateWindow: (window: TWindow) => Promise<void>
  /** Reveal the fully navigated replacement window. */
  readonly showWindow: (window: TWindow) => void
  /** Destroy a window that is being discarded. */
  readonly destroyWindow: (window: TWindow) => void
  /** Whether a window has already been destroyed. */
  readonly isWindowDestroyed: (window: TWindow) => boolean
  /** Restore the main-window reference to the previous window. */
  readonly setMainWindow: (window: TWindow | undefined) => void
  /** Remove the temporary frozen state from the previous window. */
  readonly unfreeze: () => Promise<void>
  /** Report a non-fatal artifact of restoring the previous state. */
  readonly logRestoreFailure: (message: string, error: unknown) => void
  /** Report that both the target switch and its backend rollback failed. */
  readonly reportRollbackFailure: (error: unknown) => void
  /** Present the original switch failure after the previous state was restored. */
  readonly reportFailure: (error: unknown) => Promise<void> | void
}

/**
 * Commit a workspace switch after its editor drain and window freeze succeeded.
 *
 * The registry and backend are only kept on the target after the target window
 * has been shown. A backend failure, a stale activation, or a window/navigation
 * failure restores the previous active state, registry entry, window reference
 * and unfrozen window. A failed rollback is escalated through the caller.
 * @param options - dependencies for the post-drain switch commit.
 * @returns true only when the target window is shown; false for a restored or stale failure.
 */
export async function commitWorkspaceSwitch<TWindow>(
  options: WorkspaceSwitchCommitOptions<TWindow>,
): Promise<boolean> {
  const { previousWorkspaceId, previousWindow, targetWorkspaceId } = options
  let registryCommitted = false
  let backendTouched = false
  let nextWindow: TWindow | undefined

  const restoreRegistry = async (): Promise<void> => {
    if (!registryCommitted || previousWorkspaceId === undefined) return
    try {
      await options.setRegistryActive(previousWorkspaceId)
    } catch (error) {
      options.logRestoreFailure('desktop: previous workspace registry restore failed', error)
    }
  }

  const restoreActiveState = (): void => {
    if (previousWorkspaceId !== undefined) options.setActiveWorkspace(previousWorkspaceId)
  }

  const rollbackBackend = async (): Promise<boolean> => {
    if (!backendTouched || previousWorkspaceId === undefined) return true
    try {
      await options.switchBackend(previousWorkspaceId)
      return true
    } catch (error) {
      options.reportRollbackFailure(error)
      return false
    }
  }

  const restoreAfterFailure = async (report: boolean, error?: unknown): Promise<void> => {
    if (!report) {
      restoreActiveState()
      await restoreRegistry()
      await options.unfreeze()
      return
    }
    const restored = await rollbackBackend()
    if (!restored) {
      await options.unfreeze()
      return
    }
    restoreActiveState()
    await restoreRegistry()
    await options.unfreeze()
    await options.reportFailure(error)
  }

  try {
    if (previousWorkspaceId !== undefined) {
      await options.setRegistryActive(targetWorkspaceId)
      registryCommitted = true
    }
    backendTouched = true
    await options.switchBackend(targetWorkspaceId)
    if (options.backendActiveId() !== targetWorkspaceId
      || options.currentWorkspaceId() !== targetWorkspaceId) {
      await restoreAfterFailure(false)
      return false
    }
    if (options.isQuitting()) {
      await options.unfreeze()
      return false
    }
    nextWindow = options.createWindow()
    await options.navigateWindow(nextWindow)
    options.showWindow(nextWindow)
    if (previousWindow !== undefined && previousWindow !== nextWindow
      && !options.isWindowDestroyed(previousWindow)) {
      options.destroyWindow(previousWindow)
    }
    return true
  } catch (error) {
    if (nextWindow !== undefined && !options.isWindowDestroyed(nextWindow)) {
      try {
        options.destroyWindow(nextWindow)
      } catch (cleanupError) {
        options.logRestoreFailure('desktop: failed workspace window cleanup failed', cleanupError)
      }
    }
    options.setMainWindow(previousWindow)
    if (error instanceof WorkspaceActivationStaleError) {
      restoreActiveState()
      await restoreRegistry()
      await options.unfreeze()
      return false
    }
    await restoreAfterFailure(true, error)
    return false
  }
}
