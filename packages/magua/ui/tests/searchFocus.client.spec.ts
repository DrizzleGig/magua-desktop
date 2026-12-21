import { describe, expect, it } from 'vitest'
import { matchRange, stepMatchIndex } from '../src/client/searchFocus.ts'

describe('matchRange', () => {
  it('returns the hit range', () => {
    expect(matchRange(10, 2, 100)).toEqual({ start: 10, end: 12 })
  })

  it('clamps offsets past the end and negative values', () => {
    expect(matchRange(200, 2, 100)).toEqual({ start: 100, end: 100 })
    expect(matchRange(-5, 2, 100)).toEqual({ start: 0, end: 2 })
  })

  it('clamps the end at the content length', () => {
    expect(matchRange(99, 10, 100)).toEqual({ start: 99, end: 100 })
    expect(matchRange(0, 0, 0)).toEqual({ start: 0, end: 0 })
  })
})

describe('stepMatchIndex', () => {
  it('moves within the match list', () => {
    expect(stepMatchIndex(0, 28, 1)).toBe(1)
    expect(stepMatchIndex(27, 28, 1)).toBe(27)
    expect(stepMatchIndex(0, 28, -1)).toBe(0)
  })

  it('returns zero when no matches exist', () => {
    expect(stepMatchIndex(3, 0, 1)).toBe(0)
  })
})
