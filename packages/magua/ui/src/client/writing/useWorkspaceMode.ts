/** Workspace mode and assistant-column state for the writing workbench. */
import { useCallback, useEffect, useState } from 'react'
import { MODE_CHANGED_EVENT, readOnboardingState, type MaguaWorkspaceMode } from '../onboarding/state.ts'
import { assistantStorageKey, readAssistantOpen } from '../layoutState.ts'

function readMode(): MaguaWorkspaceMode | null {
  return typeof localStorage === 'undefined' ? null : readOnboardingState(localStorage).activeMode
}

function readAssistant(mode: MaguaWorkspaceMode | null): boolean {
  return typeof localStorage === 'undefined'
    ? true
    : readAssistantOpen(localStorage, mode, typeof window === 'undefined' ? 0 : window.innerWidth)
}

/** Mode state shared by the writing workbench. */
export interface WorkspaceModeState {
  readonly mode: MaguaWorkspaceMode | null
  readonly fanfic: boolean
  readonly assistantOpen: boolean
  toggleAssistant(): void
}

/**
 * Track the active workspace mode and the per-mode assistant-column preference.
 * @returns mode, whether it is the fan-fiction workspace, assistant visibility, and its toggle.
 */
export function useWorkspaceMode(): WorkspaceModeState {
  const [mode, setMode] = useState<MaguaWorkspaceMode | null>(readMode)
  const [assistantOpen, setAssistantOpen] = useState(() => readAssistant(readMode()))

  useEffect(() => {
    const onChange = (): void => {
      const next = readMode()
      setMode(next)
      setAssistantOpen(readAssistant(next))
    }
    window.addEventListener(MODE_CHANGED_EVENT, onChange)
    return () => { window.removeEventListener(MODE_CHANGED_EVENT, onChange) }
  }, [])

  const toggleAssistant = useCallback((): void => {
    setAssistantOpen((open) => {
      const next = !open
      if (typeof localStorage !== 'undefined') localStorage.setItem(assistantStorageKey(mode), next ? '1' : '0')
      return next
    })
  }, [mode])

  return { mode, fanfic: mode === 'fanfic', assistantOpen, toggleAssistant }
}
