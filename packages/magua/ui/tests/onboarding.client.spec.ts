import { describe, expect, it } from 'vitest'
import {
  ONBOARDING_STORAGE_KEY,
  SURVEY_STORAGE_KEY,
  clearMode,
  completeOnboarding,
  defaultOnboardingState,
  normalizeOnboardingState,
  onboardingStep,
  presetOfMode,
  readOnboardingState,
  selectMode,
  syncApiKey,
  writeOnboardingState,
  type OnboardingState,
  type OnboardingStorage,
} from '../src/client/onboarding/state.ts'

function memoryStorage(): OnboardingStorage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => { data.set(key, value) },
    removeItem: (key: string): void => { data.delete(key) },
  }
}

function configured(state: OnboardingState = defaultOnboardingState()): OnboardingState {
  return { ...state, hasApiKey: true }
}

describe('Magua onboarding state', () => {
  it('starts at the API key step', () => {
    expect(onboardingStep(defaultOnboardingState(), false)).toBe('api-key')
  })

  it('requires the intro before the launcher', () => {
    expect(onboardingStep(configured(), true)).toBe('intro')
  })

  it('requires a mode after the intro', () => {
    const done = completeOnboarding(configured(), undefined, new Date('2026-12-10T00:00:00Z'))
    expect(onboardingStep(done, true)).toBe('launcher')
  })

  it('enters the chosen workspace', () => {
    const done = selectMode(completeOnboarding(configured(), undefined, new Date()), 'fanfic')
    expect(onboardingStep(done, true)).toBe('workspace')
    expect(done.activeMode).toBe('fanfic')
  })

  it('returns to the launcher without losing completion', () => {
    const done = selectMode(completeOnboarding(configured(), undefined, new Date()), 'novel')
    const back = clearMode(done)
    expect(back.activeMode).toBeNull()
    expect(back.hasCompletedOnboarding).toBe(true)
    expect(onboardingStep(back, true)).toBe('launcher')
  })

  it('forces the key step when the host reports no credential', () => {
    const done = selectMode(completeOnboarding(configured(), undefined, new Date()), 'novel')
    expect(onboardingStep(done, false)).toBe('api-key')
  })

  it('keeps intro completion when a key disappears', () => {
    const done = selectMode(completeOnboarding(configured(), undefined, new Date()), 'novel')
    expect(syncApiKey(done, false)).toMatchObject({ hasApiKey: false, hasCompletedOnboarding: true })
    expect(onboardingStep(syncApiKey(done, false), false)).toBe('api-key')
  })

  it('maps every mode to its agent preset', () => {
    expect(presetOfMode('novel')).toBe('long-form')
    expect(presetOfMode('fanfic')).toBe('fanfic')
    expect(presetOfMode('roleplay')).toBe('character-chat')
    expect(presetOfMode('creative')).toBe('creative')
  })

  it('round-trips state and the survey through storage', () => {
    const storage = memoryStorage()
    const done = completeOnboarding(configured(), { goal: 'serial', experience: 'daily' }, new Date('2026-12-10T01:00:00Z'))
    writeOnboardingState(storage, selectMode(done, 'roleplay'))
    expect(readOnboardingState(storage)).toMatchObject({
      hasApiKey: true, hasCompletedOnboarding: true, activeMode: 'roleplay',
      survey: { goal: 'serial', experience: 'daily' },
      completedAt: '2026-12-10T01:00:00.000Z',
    })
    expect(JSON.parse(storage.data.get(SURVEY_STORAGE_KEY) ?? '{}')).toEqual({ goal: 'serial', experience: 'daily' })
  })

  it('falls back to the default state on corrupt or foreign values', () => {
    expect(normalizeOnboardingState(null)).toEqual(defaultOnboardingState())
    expect(normalizeOnboardingState([])).toEqual(defaultOnboardingState())
    expect(normalizeOnboardingState({ activeMode: 'unknown', hasApiKey: 'yes' })).toEqual(defaultOnboardingState())
    const storage = memoryStorage()
    storage.setItem(ONBOARDING_STORAGE_KEY, '{not json')
    expect(readOnboardingState(storage)).toEqual(defaultOnboardingState())
  })

  it('ignores an empty storage', () => {
    expect(readOnboardingState(undefined)).toEqual(defaultOnboardingState())
    expect(readOnboardingState(memoryStorage())).toEqual(defaultOnboardingState())
  })
})
