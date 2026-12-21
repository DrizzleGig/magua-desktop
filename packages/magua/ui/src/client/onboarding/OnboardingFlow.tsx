/** The first-run panel: key setup, the tour, and the mode hub. */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  notifyModeChanged,
  readOnboardingState,
  readStartWithModePicker,
  selectMode,
  writeOnboardingState,
  writeStartWithModePicker,
  type MaguaWorkspaceMode,
  type OnboardingStorage,
} from './state.ts'
import { OnboardingLaunch } from './OnboardingLaunch.tsx'
import { readDesktopWorkspaceIsolation, switchDesktopWorkspace } from '../desktop-workspace.ts'
import { installWorkspaceDrain } from '../workspace-drain.ts'
import { OnboardingIntro } from './OnboardingIntro.tsx'
import { OnboardingPage, type OnboardingProviderDraft } from './OnboardingPage.tsx'
import css from './OnboardingPage.module.css'

/** Host operations the first-run panel needs. */
export interface OnboardingFlowFace {
  /** @returns whether a model key is already stored. */
  keyConfigured(): Promise<boolean>
  /** Persist the DeepSeek API key. */
  saveCredential(value: string): Promise<void>
  /** Persist one OpenAI-compatible provider and its key. */
  saveCustomProvider(input: OnboardingProviderDraft): Promise<void>
  /** Verify an OpenAI-compatible endpoint by listing its models. */
  discoverProviderModels(input: OnboardingProviderDraft): Promise<string[]>
  /** Open the workspace that belongs to the chosen mode. */
  enterMode(mode: MaguaWorkspaceMode): void
  readonly desktopMode?: MaguaWorkspaceMode
  openConnections?(): void
  openSettings?(): void
  openCommunity?(): void
  openExtensions?(): void
  /** Switch the application frame to its transient full-window main area. */
  setFullWindow(enabled: boolean): void
  /** Return from a sidebar-initiated mode switch to the previous mode and panel without switching Desktop workspaces. */
  cancelModeSwitch?(): Promise<boolean>
}

/** Props for the first-run panel. */
export type OnboardingFlowProps = PropsLocale<'magua.home'> & { storage?: OnboardingStorage | undefined } & OnboardingFlowFace

type Phase = 'loading' | 'key' | 'intro' | 'launcher'

function storageOf(storage: OnboardingStorage | undefined): OnboardingStorage | undefined {
  if (storage !== undefined) return storage
  return typeof localStorage === 'undefined' ? undefined : localStorage
}

/**
 * Render the first-run phase the author is in.
 * @param props - locale, storage override, and host operations.
 * @returns the current first-run phase.
 */
export function OnboardingFlow(props: OnboardingFlowProps): ReactElement {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- React callbacks are passed as stable functions.
  const { t, storage, keyConfigured, saveCredential, saveCustomProvider, discoverProviderModels, enterMode, setFullWindow, cancelModeSwitch } = props
  const [phase, setPhase] = useState<Phase>(props.desktopMode ? 'launcher' : 'loading')

  // Onboarding has no editor, so its drain confirms immediately. This also
  // lets the Desktop switch path find a hook before the workspace opens.
  useEffect(() => installWorkspaceDrain(), [])
  const [pendingMode, setPendingMode] = useState<MaguaWorkspaceMode | null>(null)
  const [switchFailed, setSwitchFailed] = useState(false)
  const [isolationActive, setIsolationActive] = useState<boolean | null>(null)
  const switching = useRef(false)
  const initialShowModePicker = useRef<boolean>(readStartWithModePicker(storageOf(storage), Boolean(props.desktopMode))).current
  const [showModePicker, setShowModePicker] = useState(initialShowModePicker)
  const activeMode = readOnboardingState(storageOf(storage)).activeMode

  useEffect(() => {
    let live = true
    void readDesktopWorkspaceIsolation().then((active) => { if (live) setIsolationActive(active) })
    return () => { live = false }
  }, [])

  // Only the mode hub owns the whole window; the key and tour steps keep the
  // ordinary frame so first-run setup never loses its surrounding chrome.
  const launcher = phase === 'launcher'
  useEffect(() => {
    if (!launcher) return
    setFullWindow(true)
    return () => { setFullWindow(false) }
  }, [launcher, setFullWindow])

  useEffect(() => {
    if (phase !== 'launcher' || pendingMode !== null) return
    if (activeMode === null && cancelModeSwitch === undefined) return
    const closeLauncher = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[data-shortcut-modal]')) return
      event.preventDefault()
      if (cancelModeSwitch !== undefined) {
        void cancelModeSwitch().then((restored) => {
          if (!restored && activeMode !== null) enterMode(activeMode)
        })
        return
      }
      if (activeMode === null) return
      enterMode(activeMode)
    }
    window.addEventListener('keydown', closeLauncher)
    return () => { window.removeEventListener('keydown', closeLauncher) }
  }, [activeMode, cancelModeSwitch, enterMode, pendingMode, phase])

  useEffect(() => {
    if (props.desktopMode) {
      setPhase('launcher')
      return
    }
    let live = true
    void keyConfigured().then(
      (configured) => {
        if (!live) return
        if (!configured) { setPhase('key'); return }
        const state = readOnboardingState(storageOf(storage))
        if (!state.hasCompletedOnboarding) setPhase('intro')
        else if (state.activeMode === null || initialShowModePicker) setPhase('launcher')
        else enterMode(state.activeMode)
      },
      () => { if (live) setPhase('key') },
    )
    return () => { live = false }
  }, [keyConfigured, enterMode, initialShowModePicker, storage, props.desktopMode])

  const updateShowModePicker = (enabled: boolean): void => {
    if (writeStartWithModePicker(storageOf(storage), enabled)) setShowModePicker(enabled)
  }

  const select = (mode: MaguaWorkspaceMode): void => {
    if (switching.current) return
    switching.current = true
    setPendingMode(mode)
    setSwitchFailed(false)
    void switchDesktopWorkspace(mode).then((switched) => {
      if (!switched) {
        setSwitchFailed(true)
        return
      }
      // A new partition is entered by the new renderer, never by this one.
      if (props.desktopMode && mode !== props.desktopMode) return
      const storageValue = storageOf(storage)
      writeOnboardingState(storageValue, selectMode(readOnboardingState(storageValue), mode))
      notifyModeChanged()
      enterMode(mode)
    }).finally(() => {
      switching.current = false
      setPendingMode(null)
    })
  }

  if (phase === 'loading') return <main className={css.page} aria-busy="true" />
  if (phase === 'key') {
    return (
      <OnboardingPage
        t={t}
        storage={storage}
        saveCredential={saveCredential}
        saveCustomProvider={saveCustomProvider}
        discoverProviderModels={discoverProviderModels}
        onConfigured={() => { setPhase('intro') }}
      />
    )
  }
  if (phase === 'intro') {
    return <OnboardingIntro t={t} storage={storage} onDone={() => { setPhase('launcher') }} />
  }
  return (
    <>
      <OnboardingLaunch
        t={t}
        onSelect={select}
        openCommunity={props.openCommunity}
        openConnections={props.openConnections}
        openSettings={props.openSettings}
        openExtensions={props.openExtensions}
        isolationActive={isolationActive}
        pending={pendingMode !== null}
        error={switchFailed ? t('onboarding.launch.switchFailed') : null}
        lastUsed={readOnboardingState(storageOf(storage)).activeMode}
        showOnStartup={showModePicker}
        onShowOnStartupChange={updateShowModePicker}
      />
    </>
  )
}
