/** P0 baseline over the 24 fixed writing-context cases. */
import { describe, expect, it } from 'vitest'
import { compileWritingContext } from '../src/index.ts'
import { WRITING_CONTEXT_CASES } from './fixtures/writing-context-cases.ts'

describe('writing context P0 baseline', () => {
  it('has 24 fixed cases across all four modes', () => {
    expect(WRITING_CONTEXT_CASES).toHaveLength(24)
    expect(new Set(WRITING_CONTEXT_CASES.map(item => item.input.mode))).toEqual(
      new Set(['long-form', 'fanfic', 'character-chat', 'creative']),
    )
    expect(new Set(WRITING_CONTEXT_CASES.map(item => item.id)).size).toBe(24)
  })

  it.each(WRITING_CONTEXT_CASES)('$id compiles with the expected evidence', (item) => {
    const bundle = compileWritingContext(item.input)
    const kinds = bundle.sections.map(section => section.kind)
    for (const section of item.expect.sections ?? []) expect(kinds).toContain(section)
    for (const gap of item.expect.gaps ?? []) expect(bundle.gaps).toContain(gap)
    if (item.expect.stale === true) {
      expect(bundle.citations.some(citation => citation.freshness === 'stale')).toBe(true)
    }
    if (item.expect.trimmed === true) expect(bundle.budget.trimmed).toBe(true)
    if (item.expect.maxEstimated !== undefined) {
      expect(bundle.budget.estimated).toBeLessThanOrEqual(item.expect.maxEstimated)
    }
    expect(bundle.budget.estimated).toBeLessThanOrEqual(bundle.budget.limit)
    expect(new Set(kinds).size).toBe(kinds.length)
    for (const citation of bundle.citations) expect(citation.sourceId).not.toBe('')
    if (item.input.content.trim() !== '') expect(kinds).toContain('current')
  })

  it('passes every case and records the baseline counts', () => {
    let stale = 0
    let trimmed = 0
    let conflicts = 0
    for (const item of WRITING_CONTEXT_CASES) {
      const bundle = compileWritingContext(item.input)
      if (bundle.citations.some(citation => citation.freshness === 'stale')) stale += 1
      if (bundle.budget.trimmed) trimmed += 1
      if (bundle.gaps.some(gap => gap.startsWith('canon.conflict:'))) conflicts += 1
    }
    expect({ cases: WRITING_CONTEXT_CASES.length, stale, trimmed, conflicts })
      .toEqual({ cases: 24, stale: 4, trimmed: 4, conflicts: 2 })
  })
})
