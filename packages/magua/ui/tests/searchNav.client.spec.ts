import { describe, expect, it } from 'vitest'
import { searchStep } from '../src/client/searchNav.ts'

describe('searchStep', () => {
  it('moves inside the loaded hits', () => {
    expect(searchStep(0, 50, 100, 1)).toEqual({ kind: 'hit', index: 1 })
    expect(searchStep(2, 50, 100, -1)).toEqual({ kind: 'hit', index: 1 })
  })

  it('stops at the first hit', () => {
    expect(searchStep(0, 50, 100, -1)).toEqual({ kind: 'none' })
  })

  it('asks for the next page at the last loaded hit', () => {
    expect(searchStep(49, 50, 120, 1)).toEqual({ kind: 'load', offset: 50 })
  })

  it('stops at the last hit when every hit is loaded', () => {
    expect(searchStep(49, 50, 50, 1)).toEqual({ kind: 'none' })
    expect(searchStep(49, 50, 49, 1)).toEqual({ kind: 'none' })
  })
})
