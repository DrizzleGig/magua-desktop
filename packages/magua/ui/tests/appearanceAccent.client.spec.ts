// @vitest-environment jsdom
/** Accent color preference, token resolution, and document override. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ACCENT_CSS_VARIABLE,
  ACCENT_PREFERENCE_KEY,
  accentColorFor,
  applyAccentColor,
  effectiveAccentPreset,
  readAccentPreference,
  writeAccentPreference,
} from '../src/client/appearance-accent.ts'

afterEach(() => {
  document.documentElement.style.removeProperty(ACCENT_CSS_VARIABLE)
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('appearance accent preference', () => {
  it('defaults unknown, missing, and unreadable stored values to auto', () => {
    expect(readAccentPreference(undefined)).toBe('auto')
    expect(readAccentPreference({ getItem: () => null })).toBe('auto')
    expect(readAccentPreference({ getItem: () => 'grid' })).toBe('auto')
    expect(readAccentPreference({ getItem: () => 'amber' })).toBe('amber')
    expect(readAccentPreference({ getItem: () => { throw new Error('blocked') } })).toBe('auto')
  })

  it('uses the design light/dark pairs and follows the active mode only for auto', () => {
    expect(accentColorFor('auto', 'novel', 'light')).toBe('#7054c0')
    expect(accentColorFor('auto', 'novel', 'dark')).toBe('#bca7ff')
    expect(accentColorFor('auto', 'fanfic', 'light')).toBe('#386cb1')
    expect(accentColorFor('auto', 'roleplay', 'dark')).toBe('#f4aec4')
    expect(accentColorFor('auto', 'creative', 'light')).toBe('#187561')
    expect(accentColorFor('auto', null, 'light')).toBeNull()
    expect(accentColorFor('amber', null, 'dark')).toBe('#ffd091')
    expect(effectiveAccentPreset('auto', null)).toBeNull()
    expect(effectiveAccentPreset('fanfic', 'novel')).toBe('fanfic')
  })

  it('writes and verifies the preference, and reports storage refusals without overwriting', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    }
    expect(writeAccentPreference(storage, 'creative')).toBe(true)
    expect(values.get(ACCENT_PREFERENCE_KEY)).toBe('creative')
    expect(readAccentPreference(storage)).toBe('creative')

    const refusing = {
      getItem: () => 'novel',
      setItem: () => { throw new Error('quota exceeded') },
    }
    expect(writeAccentPreference(refusing, 'amber')).toBe(false)
    expect(readAccentPreference(refusing)).toBe('novel')
    expect(writeAccentPreference(undefined, 'novel')).toBe(false)
  })

  it('sets and clears the document token without touching storage', () => {
    const root = document.documentElement
    applyAccentColor(root, 'auto', 'novel', 'dark')
    expect(root.style.getPropertyValue(ACCENT_CSS_VARIABLE)).toBe('#bca7ff')
    applyAccentColor(root, 'amber', null, 'light')
    expect(root.style.getPropertyValue(ACCENT_CSS_VARIABLE)).toBe('#b06725')
    applyAccentColor(root, 'auto', null, 'light')
    expect(root.style.getPropertyValue(ACCENT_CSS_VARIABLE)).toBe('')
    expect(localStorage.length).toBe(0)
  })
})
