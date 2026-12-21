/** Per-mode layout state kept in browser storage. */
import type { MaguaWorkspaceMode } from './onboarding/state.ts'

/** Minimal storage surface so tests avoid the browser. */
export interface LayoutStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** @param mode - workspace mode, null before the author chooses one. @returns storage key for that mode's assistant column. */
export function assistantStorageKey(mode: MaguaWorkspaceMode | null): string {
  return `magua.assistantOpen.${mode ?? 'none'}`
}

/**
 * Default assistant visibility for a mode.
 * Fan-fiction cards live in the assistant column, so it opens by default there.
 * @param mode - workspace mode.
 * @param viewportWidth - window inner width in CSS pixels.
 * @returns whether the assistant column should start open.
 */
export function defaultAssistantOpen(mode: MaguaWorkspaceMode | null, viewportWidth: number): boolean {
  if (mode === 'fanfic') return true
  return viewportWidth >= 1400
}

/**
 * Read the stored assistant preference, falling back to the mode default.
 * @param storage - browser storage or a test double.
 * @param mode - workspace mode.
 * @param viewportWidth - window inner width in CSS pixels.
 * @returns whether the assistant column should be open.
 */
export function readAssistantOpen(
  storage: Pick<LayoutStorage, 'getItem'>,
  mode: MaguaWorkspaceMode | null,
  viewportWidth: number,
): boolean {
  const stored = storage.getItem(assistantStorageKey(mode))
  if (stored !== null) return stored === '1'
  return defaultAssistantOpen(mode, viewportWidth)
}
