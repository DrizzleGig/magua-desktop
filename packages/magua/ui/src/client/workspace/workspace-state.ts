/** Persisted per-mode workspace state: the last valid main panel of each mode. */
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { MaguaWorkspaceMode } from '../onboarding/state.ts'

/** Minimal browser-storage surface the workspace state needs. */
export interface WorkspaceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** One persisted workspace snapshot. */
export interface WorkspaceState {
  version: 1
  lastPanel: Partial<Record<MaguaWorkspaceMode, string>>
}

/** localStorage key holding {@link WorkspaceState}. */
export const WORKSPACE_STORAGE_KEY = 'magua.workspace.v1'

const MODES: readonly MaguaWorkspaceMode[] = ['novel', 'fanfic', 'roleplay', 'creative']

function emptyState(): WorkspaceState {
  return { version: 1, lastPanel: {} }
}

function normalize(raw: unknown): WorkspaceState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return emptyState()
  const record = raw as Record<string, unknown>
  const lastPanelRaw = record.lastPanel
  if (typeof lastPanelRaw !== 'object' || lastPanelRaw === null || Array.isArray(lastPanelRaw)) return emptyState()
  const source = lastPanelRaw as Record<string, unknown>
  const lastPanel: Partial<Record<MaguaWorkspaceMode, string>> = {}
  for (const mode of MODES) {
    const value = source[mode]
    if (typeof value === 'string' && value.trim() !== '') lastPanel[mode] = value
  }
  return { version: 1, lastPanel }
}

/**
 * Read the workspace snapshot without throwing on corrupt values.
 * @param storage - browser storage, or undefined outside a browser.
 * @returns the parsed snapshot or an empty one.
 */
export function readWorkspaceState(storage: WorkspaceStorage | undefined): WorkspaceState {
  if (storage === undefined) return emptyState()
  const raw = storage.getItem(WORKSPACE_STORAGE_KEY)
  if (raw === null || raw.trim() === '') return emptyState()
  try {
    return normalize(JSON.parse(raw))
  } catch {
    return emptyState()
  }
}

/**
 * Persist the workspace snapshot.
 * @param storage - browser storage, or undefined outside a browser.
 * @param state - snapshot to write.
 */
export function writeWorkspaceState(storage: WorkspaceStorage | undefined, state: WorkspaceState): void {
  storage?.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state))
}

/**
 * @param state - workspace snapshot.
 * @param mode - workspace mode.
 * @returns the remembered panel id, if any.
 */
export function lastPanelFor(state: WorkspaceState, mode: MaguaWorkspaceMode): MainPanelId | null {
  const value = state.lastPanel[mode]
  return value === undefined ? null : value as MainPanelId
}

/**
 * Remember the last panel of one mode.
 * @param storage - browser storage, or undefined outside a browser.
 * @param mode - workspace mode.
 * @param panelId - panel to remember.
 */
export function rememberPanel(
  storage: WorkspaceStorage | undefined,
  mode: MaguaWorkspaceMode,
  panelId: MainPanelId,
): void {
  const state = readWorkspaceState(storage)
  state.lastPanel[mode] = panelId
  writeWorkspaceState(storage, state)
}
