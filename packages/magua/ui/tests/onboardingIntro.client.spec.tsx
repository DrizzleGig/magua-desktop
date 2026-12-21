// @vitest-environment jsdom
/** The tour walks four pages, records the survey, and only then enters the app. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingIntro } from '../src/client/onboarding/OnboardingIntro.tsx'
import { ONBOARDING_STORAGE_KEY, SURVEY_STORAGE_KEY, type OnboardingStorage } from '../src/client/onboarding/state.ts'
import { zh } from '../src/client/locales.ts'
import type { OnboardingFlowProps } from '../src/client/onboarding/OnboardingFlow.tsx'

const t = ((key: keyof typeof zh): string => zh[key]) as OnboardingFlowProps['t']

function memoryStorage(): OnboardingStorage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => { data.set(key, value) },
    removeItem: (key: string): void => { data.delete(key) },
  }
}

afterEach(cleanup)

describe('OnboardingIntro', () => {
  it('starts on the first page with four dots', () => {
    render(<OnboardingIntro t={t} storage={memoryStorage()} onDone={() => {}} />)
    expect(screen.getByText('你的书，始终在你手里')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /介绍页面/u })).toHaveLength(4)
    expect(screen.queryByText(/第 2 步|共 3 步|Step 2 of 3/u)).toBeNull()
  })

  it('pages forward and back', () => {
    render(<OnboardingIntro t={t} storage={memoryStorage()} onDone={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    expect(screen.getByText('长篇也不会写崩')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '上一步' }))
    expect(screen.getByText('你的书，始终在你手里')).toBeTruthy()
    expect((screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('skips the tour and the survey into the app', async () => {
    const storage = memoryStorage()
    const onDone = vi.fn()
    render(<OnboardingIntro t={t} storage={storage} onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: '跳过介绍' }))
    expect(screen.getByText('先认识一下你')).toBeTruthy()
    expect(screen.queryByText(/第 2 步|共 3 步|Step 2 of 3/u)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '跳过调研，直接开始' }))
    await waitFor(() => { expect(onDone).toHaveBeenCalledOnce() })
    const saved = JSON.parse(storage.data.get(ONBOARDING_STORAGE_KEY) ?? '{}')
    expect(saved.hasCompletedOnboarding).toBe(true)
    expect(saved.survey).toBeUndefined()
    expect(storage.data.has(SURVEY_STORAGE_KEY)).toBe(false)
  })

  it('records the survey answers', async () => {
    const storage = memoryStorage()
    const onDone = vi.fn()
    render(<OnboardingIntro t={t} storage={storage} onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: /介绍页面 4/u }))
    fireEvent.click(screen.getByRole('button', { name: '长篇连载' }))
    fireEvent.click(screen.getByRole('button', { name: '日更网文作者' }))
    fireEvent.click(screen.getByRole('button', { name: '开始使用' }))
    await waitFor(() => { expect(onDone).toHaveBeenCalledOnce() })
    const saved = JSON.parse(storage.data.get(ONBOARDING_STORAGE_KEY) ?? '{}')
    expect(saved).toMatchObject({
      hasCompletedOnboarding: true,
      survey: { goal: 'serial', experience: 'daily' },
    })
    expect(JSON.parse(storage.data.get(SURVEY_STORAGE_KEY) ?? '{}')).toEqual({ goal: 'serial', experience: 'daily' })
  })

  it('records a partial survey when only one answer is chosen', async () => {
    const storage = memoryStorage()
    render(<OnboardingIntro t={t} storage={storage} onDone={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /介绍页面 4/u }))
    fireEvent.click(screen.getByRole('button', { name: '同人二创' }))
    fireEvent.click(screen.getByRole('button', { name: '开始使用' }))
    await waitFor(() => { expect(JSON.parse(storage.data.get(ONBOARDING_STORAGE_KEY) ?? '{}').survey).toEqual({ goal: 'fanfic' }) })
  })
})
