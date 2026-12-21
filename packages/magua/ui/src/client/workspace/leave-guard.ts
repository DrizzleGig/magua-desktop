/** The active workbench's request to save before the workspace changes panels. */

/** Which save surface produced one drain outcome. */
export type LeaveGuardCoverage = 'editor' | 'panel' | 'none'

/** Outcome of one drain: whether saving succeeded, the saved editor revision, and which surface answered. */
export interface LeaveGuardOutcome {
  /** True when the workbench may be left; false cancels the workspace change. */
  readonly ok: boolean
  /** Host chapter revision after the save; 0 for panels without an editor or no guard. */
  readonly revision: number
  /**
   * The save surface that answered: `editor` for the chapter editor, `panel`
   * for another registered panel guard, or `none` when no guard was registered.
   * `none` must never be read as an editor save confirmation.
   */
  readonly coverage: LeaveGuardCoverage
}

/** Runs before a mode or panel change; false/ok:false or an error cancels the change. */
export type LeaveGuard = () => Promise<boolean | LeaveGuardOutcome>

const guards = new Set<LeaveGuard>()

/**
 * Replace the registered leave guards with this guard.
 * A later `setLeaveGuard` replaces everything registered before; disposing only
 * removes this exact guard.
 * @param guard - async save/confirm callback.
 * @returns disposer that removes this exact guard.
 */
export function setLeaveGuard(guard: LeaveGuard): () => void {
  guards.clear()
  guards.add(guard)
  return () => {
    guards.delete(guard)
  }
}

/**
 * Add one leave guard beside the others (for panels that own unsaved input).
 * Disposing removes only this guard; ordering follows registration.
 * @param guard - async save/confirm callback for one save surface.
 * @returns disposer that removes this exact guard.
 */
export function addLeaveGuard(guard: LeaveGuard): () => void {
  guards.add(guard)
  return () => {
    guards.delete(guard)
  }
}

function isCoverage(value: unknown): value is LeaveGuardCoverage {
  return value === 'editor' || value === 'panel' || value === 'none'
}

function toOutcome(result: boolean | LeaveGuardOutcome): LeaveGuardOutcome {
  if (typeof result === 'boolean') return { ok: result, revision: 0, coverage: 'panel' }
  if (typeof result === 'object' && result !== null
    && typeof result.ok === 'boolean' && Number.isSafeInteger(result.revision) && result.revision >= 0
    && isCoverage(result.coverage)) {
    // Only the chapter editor owns a Host revision. Any other surface that
    // reports a non-zero revision is malformed and cancels the change.
    if (result.coverage !== 'editor' && result.revision !== 0) {
      return { ok: false, revision: 0, coverage: 'none' }
    }
    return result
  }
  return { ok: false, revision: 0, coverage: 'none' }
}

/**
 * Ask the active editor to save before a workspace change.
 * @returns true when the change may proceed; false when the editor cancels or saving fails.
 */
export async function runLeaveGuard(): Promise<boolean> {
  return (await runVersionedLeaveGuard()).ok
}

/**
 * Ask every registered save surface to save and return the combined outcome,
 * so a workspace switch can compare it with a second drain after the window
 * freezes. A missing guard allows the change but reports `coverage:'none'`
 * instead of pretending a revision 0 was saved.
 * @returns the drain outcome; `coverage:'none'` means no surface registered.
 */
export async function runVersionedLeaveGuard(): Promise<LeaveGuardOutcome> {
  if (guards.size === 0) return { ok: true, revision: 0, coverage: 'none' }
  let hasEditor = false
  let revision = 0
  for (const guard of [...guards]) {
    let outcome: LeaveGuardOutcome
    try {
      outcome = toOutcome(await guard())
    } catch {
      return { ok: false, revision: 0, coverage: 'none' }
    }
    if (!outcome.ok) return outcome
    if (outcome.coverage === 'editor') {
      if (hasEditor && outcome.revision !== revision) {
        return { ok: false, revision: 0, coverage: 'none' }
      }
      hasEditor = true
      revision = outcome.revision
    }
  }
  return hasEditor
    ? { ok: true, revision, coverage: 'editor' }
    : { ok: true, revision: 0, coverage: 'panel' }
}

/** @returns whether at least one save surface currently registered a guard (used by router tests). */
export function hasLeaveGuard(): boolean {
  return guards.size > 0
}
