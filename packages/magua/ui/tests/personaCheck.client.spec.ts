/** Narrative-person consistency hint between the persona and the open chapter. */
import { describe, expect, it } from 'vitest'
import { personaWarning } from '../src/client/personaCheck.ts'

describe('personaWarning', () => {
  it('flags first-person persona when the prose never uses 我', () => {
    expect(personaWarning('first', '他走进河堤，灯灭了。')).toBe('first-missing')
  })

  it('accepts first-person prose and ignores quoted speech', () => {
    expect(personaWarning('first', '我走进河堤，灯灭了。')).toBeNull()
    expect(personaWarning('first', '他说：「我明日再来。」灯灭了。')).toBe('first-missing')
  })

  it('flags third-person persona only when first-person prose is heavy', () => {
    expect(personaWarning('third-limited', '我走，我看，我停。')).toBe('third-first-heavy')
    expect(personaWarning('third-limited', '他走，我看了一眼。')).toBeNull()
  })
})
