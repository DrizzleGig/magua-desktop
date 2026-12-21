// @vitest-environment jsdom
/** The first-run panel chooses the key step, tour, or mode hub from persisted state. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingFlow, type OnboardingFlowProps } from '../src/client/onboarding/OnboardingFlow.tsx'
import { ONBOARDING_STORAGE_KEY, START_MODE_PICKER_KEY, type OnboardingStorage } from '../src/client/onboarding/state.ts'
import { zh } from '../src/client/locales.ts'

const t = ((key: keyof typeof zh): string => zh[key]) as OnboardingFlowProps['t']

function memoryStorage(state: Record<string, unknown> = {}): OnboardingStorage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  data.set(ONBOARDING_STORAGE_KEY, JSON.stringify({
    version: 1, hasApiKey: true, hasCompletedOnboarding: true, activeMode: null, ...state,
  }))
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => { data.set(key, value) },
    removeItem: (key: string): void => { data.delete(key) },
  }
}

function faces(configured: boolean) {
  return {
    keyConfigured: vi.fn(async () => configured),
    saveCredential: vi.fn(async () => {}),
    saveCustomProvider: vi.fn(async () => {}),
    discoverProviderModels: vi.fn(async () => []),
    enterMode: vi.fn(),
    setFullWindow: vi.fn(),
  }
}

afterEach(() => {
  delete window.dshDesktopWorkspace
  cleanup()
})

describe('OnboardingFlow', () => {
  it('opens the tour when a key exists and onboarding is incomplete', async () => {
    render(<OnboardingFlow t={t} storage={memoryStorage({ hasCompletedOnboarding: false })} {...faces(true)} />)
    expect(await screen.findByText('你的书，始终在你手里')).toBeTruthy()
  })

  it('opens the key step without a stored key', async () => {
    render(<OnboardingFlow t={t} storage={memoryStorage()} {...faces(false)} />)
    expect(await screen.findByText('先接入一个模型')).toBeTruthy()
  })

  it('falls back to the key step when the credential check fails', async () => {
    const api = faces(false)
    api.keyConfigured.mockRejectedValueOnce(new Error('host offline'))
    render(<OnboardingFlow t={t} storage={memoryStorage()} {...api} />)
    expect(await screen.findByText('先接入一个模型')).toBeTruthy()
  })

  it('opens the mode hub after onboarding, and opening it from a stored mode enters that mode', async () => {
    render(<OnboardingFlow t={t} storage={memoryStorage()} {...faces(true)} />)
      expect(await screen.findByText('选择创作模式')).toBeTruthy()
  })

  it('enters the stored mode when one is already chosen', async () => {
    const api = faces(true)
    render(<OnboardingFlow t={t} storage={memoryStorage({ activeMode: 'roleplay' })} {...api} />)
    await waitFor(() => { expect(api.enterMode).toHaveBeenCalledWith('roleplay') })
    expect(api.setFullWindow).not.toHaveBeenCalled()
  })

  it('shows the launcher at startup when the opt-in is enabled, with the truthful last-used marker', async () => {
    const api = faces(true)
    const storage = memoryStorage({ activeMode: 'fanfic' })
    storage.setItem(START_MODE_PICKER_KEY, '1')
    render(<OnboardingFlow t={t} storage={storage} {...api} />)
      expect(await screen.findByText('选择创作模式')).toBeTruthy()
    expect(api.enterMode).not.toHaveBeenCalled()
    expect(screen.getByText(zh['onboarding.launch.lastUsed'])).toBeTruthy()
  })

  it('returns to the previously active mode with Escape, but has nowhere to go before a mode exists', async () => {
    const first = faces(true)
    const firstView = render(<OnboardingFlow t={t} storage={memoryStorage()} {...first} />)
    expect(await screen.findByText('选择创作模式')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(first.enterMode).not.toHaveBeenCalled()
    firstView.unmount()

    const api = faces(true)
    const storage = memoryStorage({ activeMode: 'fanfic' })
    storage.setItem(START_MODE_PICKER_KEY, '1')
    render(<OnboardingFlow t={t} storage={storage} {...api} />)
    expect(await screen.findByText('选择创作模式')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(api.enterMode).toHaveBeenCalledWith('fanfic')
  })

  it('delegates Escape to cancelModeSwitch when the sidebar opened the chooser after clearing the active mode', async () => {
    const cancelModeSwitch = vi.fn(async () => true)
    const api = { ...faces(true), cancelModeSwitch }
    render(<OnboardingFlow t={t} storage={memoryStorage()} {...api} />)
    expect(await screen.findByText('选择创作模式')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => { expect(cancelModeSwitch).toHaveBeenCalledTimes(1) })
    expect(api.enterMode).not.toHaveBeenCalled()
  })

  it('keeps the launcher after unchecking the startup opt-in and enters the stored mode on the next boot', async () => {
    const api = faces(true)
    const storage = memoryStorage({ activeMode: 'fanfic' })
    storage.setItem(START_MODE_PICKER_KEY, '1')
    const view = render(<OnboardingFlow t={t} storage={storage} {...api} />)
      expect(await screen.findByText('选择创作模式')).toBeTruthy()
    const checkbox = screen.getByRole('checkbox', { name: zh['onboarding.launch.showOnStartup'] }) as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    fireEvent.click(checkbox)
    expect(storage.getItem(START_MODE_PICKER_KEY)).toBe('0')
    expect(api.enterMode).not.toHaveBeenCalled()
      expect(screen.getByText('选择创作模式')).toBeTruthy()
    view.unmount()
    const next = faces(true)
    render(<OnboardingFlow t={t} storage={storage} {...next} />)
    await waitFor(() => { expect(next.enterMode).toHaveBeenCalledWith('fanfic') })
  })

  it('owns the full window only in the launcher phase and restores it on unmount', async () => {
    const api = faces(true)
    const view = render(<OnboardingFlow t={t} storage={memoryStorage()} {...api} />)
      expect(await screen.findByText('选择创作模式')).toBeTruthy()
    await waitFor(() => { expect(api.setFullWindow).toHaveBeenCalledWith(true) })
    expect(api.setFullWindow.mock.calls).toEqual([[true]])
    view.unmount()
    expect(api.setFullWindow.mock.calls).toEqual([[true], [false]])
  })

  it('keeps the ordinary frame through the key and tour phases, opening full window only at the hub', async () => {
    const api = faces(false)
    const storage = memoryStorage({ hasCompletedOnboarding: false })
    const view = render(<OnboardingFlow t={t} storage={storage} {...api} />)
    fireEvent.change(await screen.findByLabelText('API Key'), {
      target: { value: 'sk-1234567890abcdef1234567890abcdef' },
    })
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    expect(await screen.findByText('你的书，始终在你手里')).toBeTruthy()
    expect(api.setFullWindow).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '跳过介绍' }))
    fireEvent.click(screen.getByRole('button', { name: '跳过调研，直接开始' }))
      expect(await screen.findByText('选择创作模式')).toBeTruthy()
    await waitFor(() => { expect(api.setFullWindow).toHaveBeenCalledWith(true) })
    view.unmount()
    expect(api.setFullWindow.mock.calls).toEqual([[true], [false]])
  })

  it('walks key to tour to hub and records the chosen mode', async () => {
    const api = faces(false)
    const storage = memoryStorage({ hasCompletedOnboarding: false })
    render(<OnboardingFlow t={t} storage={storage} {...api} />)
    fireEvent.change(await screen.findByLabelText('API Key'), {
      target: { value: 'sk-1234567890abcdef1234567890abcdef' },
    })
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    expect(await screen.findByText('你的书，始终在你手里')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '跳过介绍' }))
    fireEvent.click(screen.getByRole('button', { name: '跳过调研，直接开始' }))
      expect(await screen.findByText('选择创作模式')).toBeTruthy()

    fireEvent.click(screen.getByText('同人小说'))
    await waitFor(() => { expect(api.enterMode).toHaveBeenCalledWith('fanfic') })
    expect(JSON.parse(storage.data.get(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBe('fanfic')
  })

  it('does not persist a failed Desktop switch', async () => {
    const api = faces(true)
    const storage = memoryStorage()
    const switchMode = vi.fn(async () => false)
    window.dshDesktopWorkspace = { switchMode }
    render(<OnboardingFlow t={t} storage={storage} {...api} />)

    fireEvent.click(await screen.findByText('同人小说'))

      expect((await screen.findByRole('alert')).textContent).toContain('未能切换到所选模式，请重试。')
    expect(switchMode).toHaveBeenCalledWith('fanfic')
    expect(JSON.parse(storage.data.get(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBeNull()
    expect(api.enterMode).not.toHaveBeenCalled()
  })
})
