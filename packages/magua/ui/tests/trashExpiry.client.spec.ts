import { describe, expect, it } from 'vitest'
import { trashExpiryDate, trashExpiryLabel } from '../src/client/trashExpiry.ts'

describe('trash expiry', () => {
  it('adds the configured days to the deletion time', () => {
    const date = trashExpiryDate('2026-01-01T12:00:00', 7)
    expect(date?.getFullYear()).toBe(2026)
    expect(date?.getMonth()).toBe(0)
    expect(date?.getDate()).toBe(8)
    expect(trashExpiryLabel('2026-01-01T12:00:00', 7)).toBe('2026-01-08')
  })

  it('returns null when the age limit is disabled', () => {
    expect(trashExpiryDate('2026-01-01T12:00:00', 0)).toBeNull()
    expect(trashExpiryLabel('2026-01-01T12:00:00', -1)).toBeNull()
    expect(trashExpiryLabel('2026-01-01T12:00:00', Number.NaN)).toBeNull()
  })

  it('returns null for an unparseable deletion time', () => {
    expect(trashExpiryDate('not-a-date', 7)).toBeNull()
    expect(trashExpiryLabel('', 7)).toBeNull()
  })
})
