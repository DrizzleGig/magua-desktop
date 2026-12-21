import { describe, expect, it } from 'vitest'
import { isNovelMode, modeOfPreset } from '../src/client/modes.ts'

describe('Magua product modes', () => {
  it('maps the four presets to product surfaces', () => {
    expect(modeOfPreset('long-form')).toBe('long-form')
    expect(modeOfPreset('fanfic')).toBe('fanfic')
    expect(modeOfPreset('character-chat')).toBe('character')
    expect(modeOfPreset('creative')).toBe('creative')
  })

  it('treats an absent preset as unknown', () => {
    expect(modeOfPreset(undefined)).toBe('unknown')
    expect(modeOfPreset('standard')).toBe('unknown')
  })

  it('treats only long-form and fanfic as novel modes', () => {
    expect(isNovelMode('long-form')).toBe(true)
    expect(isNovelMode('fanfic')).toBe(true)
    expect(isNovelMode('character')).toBe(false)
    expect(isNovelMode('creative')).toBe(false)
    expect(isNovelMode('unknown')).toBe(false)
  })
})
