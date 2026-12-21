/** Route panel and mode changes through one guard-aware entry point. */
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import {
  clearMode, notifyModeChanged, readOnboardingState, selectMode, writeOnboardingState,
  type MaguaWorkspaceMode, type OnboardingState, type OnboardingStorage,
} from '../onboarding/state.ts'
import {
  defaultPanelForMode, isGlobalPanel, isPanelAllowed, modesForPanel, PANEL,
} from './mode-registry.ts'
import { runLeaveGuard } from './leave-guard.ts'
import { switchDesktopWorkspace } from '../desktop-workspace.ts'
import { lastPanelFor, readWorkspaceState, rememberPanel } from './workspace-state.ts'

/** Where a navigation request originated. */
export type NavigationSource = 'sidebar' | 'command' | 'page' | 'deep-link' | 'restore'

/** Outcome of one navigation attempt. */
export interface NavigationResult {
  readonly status: 'opened' | 'mode-switch' | 'blocked' | 'cancelled' | 'invalid'
  readonly panelId?: MainPanelId
  readonly mode?: MaguaWorkspaceMode
  /** Panels blocked in the current mode name the modes that own them. */
  readonly allowedModes?: readonly MaguaWorkspaceMode[]
}

/** Host operations and injected policy the router needs. */
export interface WorkspaceRouterOptions {
  selectPanel(panelId: MainPanelId): void
  storage: OnboardingStorage | undefined
  /** Optional confirmation for a cross-mode deep link; without it the request stays blocked. */
  confirm?: ((panelId: MainPanelId, modes: readonly MaguaWorkspaceMode[]) => boolean) | undefined
  /** Desktop workspace activation used before committing a cross-mode link. */
  switchMode?: ((mode: MaguaWorkspaceMode) => Promise<boolean>) | undefined
}

/** Guard-aware workspace router. All UI entry points go through this object. */
export interface WorkspaceRouter {
  /** Current onboarding mode, or null while the mode picker owns the window. */
  currentMode(): MaguaWorkspaceMode | null
  /** Monotonic id of the newest navigation request; older results must be discarded. */
  activationId(): number
  /** Open an allowed panel through the guard-aware route. */
  openPanel(panelId: MainPanelId, source?: NavigationSource): Promise<NavigationResult>
  /** Open the saved or default panel for the active mode. */
  openDefault(source?: NavigationSource): Promise<NavigationResult>
  /** Enter a mode at its default panel and persist the mode selection. */
  enterMode(mode: MaguaWorkspaceMode, target?: MainPanelId): Promise<NavigationResult>
  /** Restore the active mode's remembered panel after boot. */
  restore(): Promise<NavigationResult>
  /** Clear the active mode and open the full-window mode picker after leaving the guarded page. */
  requestModeSwitch(): Promise<NavigationResult>
  /** Return from the mode picker to the mode and panel that opened it, without changing Desktop workspaces. */
  cancelModeSwitch(): Promise<NavigationResult>
}

function blocked(panelId: MainPanelId): NavigationResult {
  return { status: 'blocked', panelId, allowedModes: modesForPanel(panelId) }
}

/**
 * Create one router for the product shell.
 * @param options - layout selection, storage, and optional cross-mode confirmation.
 * @returns the router.
 */
export function createWorkspaceRouter(options: WorkspaceRouterOptions): WorkspaceRouter {
  const { selectPanel, storage, confirm, switchMode = switchDesktopWorkspace } = options
  let activation = 0
  let returnFromModeSwitch: { readonly mode: MaguaWorkspaceMode; readonly panelId: MainPanelId } | null = null

  const begin = (): number => ++activation
  const isStale = (requestId: number): boolean => requestId !== activation

  const stateOf = (): OnboardingState => readOnboardingState(storage)

  const remember = (mode: MaguaWorkspaceMode, panelId: MainPanelId): void => {
    rememberPanel(storage, mode, panelId)
  }

  const openPanel = async (panelId: MainPanelId, source: NavigationSource = 'page'): Promise<NavigationResult> => {
    const requestId = begin()
    const state = stateOf()
    const mode = state.activeMode
    if (panelId === PANEL.onboarding) {
      selectPanel(PANEL.onboarding)
      return { status: 'opened', panelId }
    }
    if (mode === null && !isGlobalPanel(panelId)) {
      selectPanel(PANEL.onboarding)
      return { status: 'invalid', panelId }
    }
    if (mode === null) {
      selectPanel(panelId)
      return { status: 'opened', panelId }
    }
    if (isPanelAllowed(mode, panelId)) {
      if (!(await runLeaveGuard())) return { status: 'cancelled', panelId }
      if (isStale(requestId)) return { status: 'cancelled', panelId }
      selectPanel(panelId)
      if (!isGlobalPanel(panelId) && panelId !== PANEL.onboarding) remember(mode, panelId)
      return { status: 'opened', panelId, mode }
    }
    const modes = modesForPanel(panelId)
    if (modes.length === 0) return blocked(panelId)
    if (source !== 'deep-link' || confirm === undefined) return blocked(panelId)
    if (!confirm(panelId, modes)) return { status: 'blocked', panelId, allowedModes: modes }
    if (!(await runLeaveGuard())) return { status: 'cancelled', panelId }
    if (isStale(requestId)) return { status: 'cancelled', panelId }
    const target = modes[0] as MaguaWorkspaceMode
    if (!(await switchMode(target))) return { status: 'blocked', panelId, allowedModes: modes }
    if (isStale(requestId)) return { status: 'cancelled', panelId }
    writeOnboardingState(storage, selectMode(state, target))
    notifyModeChanged()
    selectPanel(panelId)
    remember(target, panelId)
    return { status: 'opened', panelId, mode: target }
  }

  const openDefault = async (source: NavigationSource = 'page'): Promise<NavigationResult> => {
    const mode = stateOf().activeMode
    if (mode === null) {
      selectPanel(PANEL.onboarding)
      return { status: 'invalid' }
    }
    return openPanel(defaultPanelForMode(mode), source)
  }

  const enterMode = async (mode: MaguaWorkspaceMode, target?: MainPanelId): Promise<NavigationResult> => {
    if (target !== undefined && (!isPanelAllowed(mode, target) || isGlobalPanel(target) || target === PANEL.onboarding)) {
      return blocked(target)
    }
    begin()
    returnFromModeSwitch = null
    const state = stateOf()
    writeOnboardingState(storage, selectMode(state, mode))
    notifyModeChanged()
    const panelId = target ?? defaultPanelForMode(mode)
    selectPanel(panelId)
    remember(mode, panelId)
    return { status: 'opened', panelId, mode }
  }

  const restore = async (): Promise<NavigationResult> => {
    begin()
    const state = stateOf()
    const mode = state.activeMode
    if (mode === null) {
      selectPanel(PANEL.onboarding)
      return { status: 'invalid' }
    }
    const saved = lastPanelFor(readWorkspaceState(storage), mode)
    const panelId = saved !== null && isPanelAllowed(mode, saved) ? saved : defaultPanelForMode(mode)
    selectPanel(panelId)
    remember(mode, panelId)
    return { status: 'opened', panelId, mode }
  }

  const requestModeSwitch = async (): Promise<NavigationResult> => {
    const requestId = begin()
    if (!(await runLeaveGuard())) return { status: 'cancelled' }
    if (isStale(requestId)) return { status: 'cancelled' }
    const state = stateOf()
    if (state.activeMode !== null) {
      const saved = lastPanelFor(readWorkspaceState(storage), state.activeMode)
      const panelId = saved !== null && isPanelAllowed(state.activeMode, saved)
        ? saved
        : defaultPanelForMode(state.activeMode)
      returnFromModeSwitch = { mode: state.activeMode, panelId }
    }
    writeOnboardingState(storage, clearMode(state))
    notifyModeChanged()
    selectPanel(PANEL.onboarding)
    return { status: 'mode-switch' }
  }

  const cancelModeSwitch = async (): Promise<NavigationResult> => {
    const pending = returnFromModeSwitch
    if (pending === null) return { status: 'invalid' }
    if (stateOf().activeMode !== null) {
      returnFromModeSwitch = null
      return { status: 'invalid' }
    }
    begin()
    writeOnboardingState(storage, selectMode(stateOf(), pending.mode))
    notifyModeChanged()
    selectPanel(pending.panelId)
    remember(pending.mode, pending.panelId)
    returnFromModeSwitch = null
    return { status: 'opened', panelId: pending.panelId, mode: pending.mode }
  }

  return {
    currentMode: () => stateOf().activeMode,
    activationId: () => activation,
    openPanel,
    openDefault,
    enterMode,
    restore,
    requestModeSwitch,
    cancelModeSwitch,
  }
}
