// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ONBOARDING_STORAGE_KEY, MODE_CHANGED_EVENT } from '../src/client/onboarding/state.ts'
import { useWorkspaceMode } from '../src/client/writing/useWorkspaceMode.ts'

function setMode(mode: 'novel' | 'fanfic' | 'roleplay' | 'creative' | null): void {
  localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({
    version: 1,
    hasApiKey: true,
    hasCompletedOnboarding: true,
    activeMode: mode,
  }))
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); localStorage.clear() })

describe('useWorkspaceMode', () => {
  it('opens the fan-fiction assistant by default and persists its toggle', () => {
    setMode('fanfic')
    const { result } = renderHook(() => useWorkspaceMode())
    expect(result.current.fanfic).toBe(true)
    expect(result.current.assistantOpen).toBe(true)

    act(() => { result.current.toggleAssistant() })
    expect(result.current.assistantOpen).toBe(false)
    expect(localStorage.getItem('magua.assistantOpen.fanfic')).toBe('0')
  })

  it('follows a mode change event from another panel', () => {
    setMode('novel')
    const { result } = renderHook(() => useWorkspaceMode())
    expect(result.current.fanfic).toBe(false)

    setMode('fanfic')
    act(() => { window.dispatchEvent(new Event(MODE_CHANGED_EVENT)) })
    expect(result.current.fanfic).toBe(true)
    expect(result.current.assistantOpen).toBe(true)
  })
})
