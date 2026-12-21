import { describe, expect, it } from 'vitest'
import { parseWorkspaceDrainResult, sameDrainRevision } from '../src/workspace-drain.ts'

describe('workspace drain result', () => {
  it('accepts a structured save result with a non-negative integer revision and coverage', () => {
    expect(parseWorkspaceDrainResult({ ok: true, revision: 12, coverage: 'editor' }))
      .toEqual({ ok: true, revision: 12, coverage: 'editor' })
    expect(parseWorkspaceDrainResult({ ok: true, revision: 0, coverage: 'editor' }))
      .toEqual({ ok: true, revision: 0, coverage: 'editor' })
    expect(parseWorkspaceDrainResult({ ok: true, revision: 0, coverage: 'panel' }))
      .toEqual({ ok: true, revision: 0, coverage: 'panel' })
    expect(parseWorkspaceDrainResult({ ok: true, revision: 0, coverage: 'none' }))
      .toEqual({ ok: true, revision: 0, coverage: 'none' })
  })

  it('rejects booleans from older renderers, missing hooks, malformed coverage, and malformed revisions', () => {
    expect(parseWorkspaceDrainResult(true)).toBeUndefined()
    expect(parseWorkspaceDrainResult(null)).toBeUndefined()
    expect(parseWorkspaceDrainResult({})).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: true })).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: true, revision: 1 })).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: true, revision: 1, coverage: 'bogus' })).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: true, revision: -1, coverage: 'editor' })).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: true, revision: 1.5, coverage: 'editor' })).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: 'true', revision: 1, coverage: 'editor' })).toBeUndefined()
  })

  it('rejects a non-editor coverage carrying a non-zero revision', () => {
    expect(parseWorkspaceDrainResult({ ok: true, revision: 3, coverage: 'panel' })).toBeUndefined()
    expect(parseWorkspaceDrainResult({ ok: true, revision: 3, coverage: 'none' })).toBeUndefined()
  })

  it('only accepts two successful drains of the same coverage and revision', () => {
    expect(sameDrainRevision(
      { ok: true, revision: 4, coverage: 'editor' },
      { ok: true, revision: 4, coverage: 'editor' },
    )).toBe(true)
    expect(sameDrainRevision(
      { ok: true, revision: 4, coverage: 'editor' },
      { ok: true, revision: 5, coverage: 'editor' },
    )).toBe(false)
    expect(sameDrainRevision(
      { ok: true, revision: 4, coverage: 'editor' },
      { ok: true, revision: 4, coverage: 'panel' },
    )).toBe(false)
    expect(sameDrainRevision(
      { ok: true, revision: 0, coverage: 'none' },
      { ok: true, revision: 0, coverage: 'none' },
    )).toBe(true)
    expect(sameDrainRevision(
      { ok: false, revision: 4, coverage: 'editor' },
      { ok: false, revision: 4, coverage: 'editor' },
    )).toBe(false)
    expect(sameDrainRevision(undefined, { ok: true, revision: 4, coverage: 'editor' })).toBe(false)
  })
})
