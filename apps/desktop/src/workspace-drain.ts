/**
 * Parsed result of the renderer `__maguaWorkspaceDrain` hook.
 *
 * The renderer flushes the editing controller and reports the Host chapter
 * revision its final content was saved at. Main drains before freezing the
 * window and again after freezing it; equal revisions prove no edit or save
 * slipped between the two drains, so the workspace swap may proceed.
 *
 * `coverage` says which save surface answered: the chapter editor, another
 * registered panel guard, or `none` when no guard was registered. Only an
 * editor outcome may carry a Host revision; `none` never counts as a save.
 * @module magua-desktop/workspace-drain
 */

/** Which save surface answered the renderer drain. */
export type WorkspaceDrainCoverage = 'editor' | 'panel' | 'none'

/** One drain result from the renderer. */
export interface WorkspaceDrainResult {
  /** True when the editor saved and may be left. */
  readonly ok: boolean
  /** Host chapter revision after the save; 0 for panels without an editor. */
  readonly revision: number
  /** Which save surface produced this outcome. */
  readonly coverage: WorkspaceDrainCoverage
}

function isCoverage(value: unknown): value is WorkspaceDrainCoverage {
  return value === 'editor' || value === 'panel' || value === 'none'
}

/**
 * Validate the renderer's structured-clone result. A missing hook, a boolean
 * from an older renderer, a malformed coverage, or a malformed revision all
 * fail closed.
 * @param value - value returned by `executeJavaScript`.
 * @returns the parsed result, or undefined when the value is not a drain response.
 */
export function parseWorkspaceDrainResult(value: unknown): WorkspaceDrainResult | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as { ok?: unknown; revision?: unknown; coverage?: unknown }
  if (typeof record.ok !== 'boolean') return undefined
  if (typeof record.revision !== 'number' || !Number.isSafeInteger(record.revision) || record.revision < 0) return undefined
  if (!isCoverage(record.coverage)) return undefined
  // Only the chapter editor owns a Host revision. Any other surface that
  // reports a non-zero revision is malformed and cancels the change.
  if (record.coverage !== 'editor' && record.revision !== 0) return undefined
  return { ok: record.ok, revision: record.revision, coverage: record.coverage }
}

/**
 * Whether a second post-freeze drain observed the exact state the first drain
 * reported. Both outcomes must succeed with the same coverage, and the same
 * editor revision where an editor answered.
 * @param first - drain before freezing the window.
 * @param second - drain after freezing the window.
 * @returns true only when both outcomes describe the same successful state.
 */
export function sameDrainRevision(
  first: WorkspaceDrainResult | undefined,
  second: WorkspaceDrainResult | undefined,
): boolean {
  return first !== undefined && second !== undefined
    && first.ok && second.ok
    && first.coverage === second.coverage
    && first.revision === second.revision
}
