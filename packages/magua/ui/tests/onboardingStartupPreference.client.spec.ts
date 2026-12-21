/** Persisted opt-in for showing the mode hub at startup. */
import { describe, expect, it } from 'vitest'
import {
  START_MODE_PICKER_KEY,
  readStartWithModePicker,
  writeStartWithModePicker,
  type OnboardingStorage,
} from '../src/client/onboarding/state.ts'

function memoryStorage(): OnboardingStorage {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

describe('startup mode-picker preference', () => {
  it('defaults to false and treats only the exact stored 1 as enabled', () => {
    expect(readStartWithModePicker(undefined)).toBe(false)
    expect(readStartWithModePicker({ getItem: () => null })).toBe(false)
    expect(readStartWithModePicker({ getItem: () => 'yes' })).toBe(false)
    expect(readStartWithModePicker({ getItem: () => '1' })).toBe(true)
    expect(readStartWithModePicker({ getItem: () => { throw new Error('blocked') } })).toBe(false)
  })

  it('writes 1/0, reads them back, and reports failures without changing the old value', () => {
    const storage = memoryStorage()
    expect(writeStartWithModePicker(storage, true)).toBe(true)
    expect(storage.getItem(START_MODE_PICKER_KEY)).toBe('1')
    expect(readStartWithModePicker(storage)).toBe(true)
    expect(writeStartWithModePicker(storage, false)).toBe(true)
    expect(storage.getItem(START_MODE_PICKER_KEY)).toBe('0')
    expect(readStartWithModePicker(storage)).toBe(false)
    expect(writeStartWithModePicker(undefined, true)).toBe(false)
    expect(writeStartWithModePicker({
      getItem: () => '1',
      setItem: () => { throw new Error('quota exceeded') },
      removeItem: () => {},
    }, false)).toBe(false)
  })
})
