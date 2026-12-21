import { describe, expect, it } from 'vitest'
import { appendFocusCharacter } from '../src/client/focusRoster.ts'

describe('appendFocusCharacter', () => {
  it('adds a primary character to an empty focus', () => {
    expect(appendFocusCharacter('', '唐三', true)).toBe('主:唐三')
    expect(appendFocusCharacter('   ', '唐三', true)).toBe('主:唐三')
  })

  it('keeps the existing terms and appends a marked term', () => {
    expect(appendFocusCharacter('次:小舞', '唐三', true)).toBe('次:小舞，主:唐三')
    expect(appendFocusCharacter('断桩，陈默', '唐三', false)).toBe('断桩，陈默，次:唐三')
    expect(appendFocusCharacter('唐三, 小舞', '陈默', true)).toBe('唐三，小舞，主:陈默')
  })

  it('does not duplicate a name already present with any marker', () => {
    expect(appendFocusCharacter('主:唐三', '唐三', false)).toBe('主:唐三')
    expect(appendFocusCharacter('次:唐三，小舞', '唐三', true)).toBe('次:唐三，小舞')
    expect(appendFocusCharacter('唐三', '唐三', true)).toBe('唐三')
  })

  it('ignores blank names', () => {
    expect(appendFocusCharacter('主:唐三', '   ', true)).toBe('主:唐三')
  })
})
