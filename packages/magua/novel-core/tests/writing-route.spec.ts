import { describe, expect, it } from 'vitest'
import { resolveWritingRoute } from '../src/index.ts'

describe('resolveWritingRoute', () => {
  it('uses decreasing temperature from draft to review', () => {
    const draft = resolveWritingRoute('draft', 'long-form')
    const revise = resolveWritingRoute('revise', 'fanfic')
    const review = resolveWritingRoute('review', 'creative')
    expect(draft.temperature).toBeGreaterThan(revise.temperature)
    expect(revise.temperature).toBeGreaterThan(review.temperature)
    expect(draft.maxOutputTokens).toBeGreaterThan(review.maxOutputTokens)
    expect(draft.timeoutMs).toBeGreaterThan(review.timeoutMs)
  })

  it('copies the mode and stage without model coupling', () => {
    const policy = resolveWritingRoute('revise', 'character-chat')
    expect(policy.stage).toBe('revise')
    expect(policy.mode).toBe('character-chat')
    expect(policy).not.toHaveProperty('model')
  })
})
