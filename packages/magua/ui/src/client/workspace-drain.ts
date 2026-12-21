/** Main-window workspace switching asks the renderer to save before the Host swaps. */
import { runVersionedLeaveGuard, type LeaveGuardOutcome } from './workspace/leave-guard.ts'

declare global {
  interface Window {
    /**
     * Save/confirm hook the Electron main process awaits before a workspace
     * switch. The revision lets Main verify that a second drain after freezing
     * the window observed the same saved editor state.
     */
    __maguaWorkspaceDrain?: () => Promise<LeaveGuardOutcome>
  }
}

/**
 * Install the renderer-side drain hook for a main-process workspace switch.
 * The hook runs the currently registered editor leave guard, which flushes the
 * writing controller and asks the author before abandoning unsaved text.
 * @returns disposer that removes this exact hook.
 */
export function installWorkspaceDrain(): () => void {
  if (typeof window === 'undefined') return () => {}
  const drain = (): Promise<LeaveGuardOutcome> => runVersionedLeaveGuard()
  window.__maguaWorkspaceDrain = drain
  return () => {
    if (window.__maguaWorkspaceDrain === drain) delete window.__maguaWorkspaceDrain
  }
}
