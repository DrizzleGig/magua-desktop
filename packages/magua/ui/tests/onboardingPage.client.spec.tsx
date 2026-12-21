// @vitest-environment jsdom
/** The first-run key step validates, saves, and hands control back to the app. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingPage, type OnboardingPageProps } from '../src/client/onboarding/OnboardingPage.tsx'
import { ONBOARDING_STORAGE_KEY, type OnboardingStorage } from '../src/client/onboarding/state.ts'
import { zh } from '../src/client/locales.ts'

const t = ((key: keyof typeof zh): string => zh[key]) as OnboardingPageProps['t']

function memoryStorage(): OnboardingStorage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => { data.set(key, value) },
    removeItem: (key: string): void => { data.delete(key) },
  }
}

function faces() {
  return {
    saveCredential: vi.fn(async () => {}),
    saveCustomProvider: vi.fn(async () => {}),
    discoverProviderModels: vi.fn(async () => ['gpt-4o-mini']),
    onConfigured: vi.fn(),
  }
}

afterEach(cleanup)

describe('OnboardingPage', () => {
  it('shows the key form with DeepSeek selected', () => {
    render(<OnboardingPage t={t} storage={memoryStorage()} {...faces()} />)
    expect(screen.getByText('欢迎来到 Magua')).toBeTruthy()
    expect(screen.getByText('先接入一个模型')).toBeTruthy()
    expect(screen.queryByText(/第 1 步|共 3 步|Step 1 of 3/u)).toBeNull()
    expect(screen.getByRole('button', { name: 'DeepSeek' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByLabelText('API Key').getAttribute('type')).toBe('password')
  })

  it('reveals the key when the toggle is pressed', () => {
    render(<OnboardingPage t={t} storage={memoryStorage()} {...faces()} />)
    const input = screen.getByLabelText('API Key')
    fireEvent.click(screen.getByRole('button', { name: '显示 Key' }))
    expect(input.getAttribute('type')).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: '隐藏 Key' }))
    expect(input.getAttribute('type')).toBe('password')
  })

  it('explains an empty or malformed key without saving', () => {
    const api = faces()
    render(<OnboardingPage t={t} storage={memoryStorage()} {...api} />)
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    expect(screen.getByRole('alert').textContent).toBe('请先填写 API Key。')

    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    expect(screen.getByRole('alert').textContent).toContain('sk-')
    expect(api.saveCredential).not.toHaveBeenCalled()
  })

  it('stores a valid DeepSeek key and records the configured state', async () => {
    const storage = memoryStorage()
    const api = faces()
    render(<OnboardingPage t={t} storage={storage} {...api} />)
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-1234567890abcdef1234567890abcdef' } })
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    await waitFor(() => { expect(api.onConfigured).toHaveBeenCalledOnce() })
    expect(api.saveCredential).toHaveBeenCalledWith('sk-1234567890abcdef1234567890abcdef')
    const saved = JSON.parse(storage.data.get(ONBOARDING_STORAGE_KEY) ?? '{}')
    expect(saved.hasApiKey).toBe(true)
    expect(saved.hasCompletedOnboarding).toBe(false)
  })

  it('verifies and saves an OpenAI-compatible provider', async () => {
    const api = faces()
    render(<OnboardingPage t={t} storage={memoryStorage()} {...api} />)
    fireEvent.click(screen.getByRole('button', { name: 'OpenAI 兼容接口' }))
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-custom' } })
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://example.com/v1' } })
    fireEvent.change(screen.getByLabelText('模型'), { target: { value: 'gpt-4o-mini' } })
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    await waitFor(() => { expect(api.onConfigured).toHaveBeenCalledOnce() })
    expect(api.discoverProviderModels).toHaveBeenCalledWith(expect.objectContaining({
      baseURL: 'https://example.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-custom',
    }))
    expect(api.saveCustomProvider).toHaveBeenCalledOnce()
  })

  it('reports a failed connection without saving the provider', async () => {
    const api = faces()
    api.discoverProviderModels.mockRejectedValueOnce(new Error('401 Unauthorized'))
    render(<OnboardingPage t={t} storage={memoryStorage()} {...api} />)
    fireEvent.click(screen.getByRole('button', { name: 'OpenAI 兼容接口' }))
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-custom' } })
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://example.com/v1' } })
    fireEvent.change(screen.getByLabelText('模型'), { target: { value: 'gpt-4o-mini' } })
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('401 Unauthorized') })
    expect(api.saveCustomProvider).not.toHaveBeenCalled()
    expect(api.onConfigured).not.toHaveBeenCalled()
  })

  it('saves without verifying when the secondary action is used', async () => {
    const api = faces()
    render(<OnboardingPage t={t} storage={memoryStorage()} {...api} />)
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-1234567890abcdef1234567890abcdef' } })
    fireEvent.click(screen.getByRole('button', { name: '仅保存，稍后验证' }))
    await waitFor(() => { expect(api.onConfigured).toHaveBeenCalledOnce() })
    expect(api.discoverProviderModels).not.toHaveBeenCalled()
  })
})
