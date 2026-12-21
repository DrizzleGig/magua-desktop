import { describe, expect, it, vi } from 'vitest'
import { blindPair, resolveBlindChoice, runDraftRevise, runWritingAttempt } from '../src/writing-run.ts'

describe('runWritingAttempt', () => {
  it('returns trimmed text with the resolved draft route', async () => {
    const result = await runWritingAttempt({
      stage: 'draft',
      mode: 'long-form',
      generate: async () => '  正文  ',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.text).toBe('正文')
      expect(result.route.temperature).toBe(0.8)
    }
  })

  it('distinguishes empty output and provider failure', async () => {
    const empty = await runWritingAttempt({ stage: 'draft', mode: 'long-form', generate: async () => '   ' })
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.error.kind).toBe('empty')

    const failed = await runWritingAttempt({
      stage: 'revise',
      mode: 'fanfic',
      generate: async () => { throw new Error('provider down') },
    })
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.kind).toBe('failed')
      expect(failed.error.message).toBe('provider down')
    }
  })

  it('times out without waiting for a generator that ignores the signal', async () => {
    const result = await runWritingAttempt({
      stage: 'draft',
      mode: 'long-form',
      timeoutMs: 20,
      generate: () => new Promise<string>(() => undefined),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.kind).toBe('timeout')
  })

  it('reports caller aborts separately from provider failures', async () => {
    const controller = new AbortController()
    const attempt = runWritingAttempt({
      stage: 'draft',
      mode: 'long-form',
      signal: controller.signal,
      generate: () => new Promise<string>(() => undefined),
    })
    controller.abort()
    const result = await attempt
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.kind).toBe('aborted')
  })
})

describe('runDraftRevise', () => {
  it('feeds a successful draft into revise and keeps both routes', async () => {
    const revise = vi.fn(async (draft: string) => `修订：${draft}`)
    const result = await runDraftRevise({
      mode: 'long-form',
      draft: async () => '初稿',
      revise,
    })
    expect(revise).toHaveBeenCalledWith('初稿', expect.any(AbortSignal))
    expect(result.draft.ok).toBe(true)
    expect(result.revise?.ok).toBe(true)
    if (result.revise?.ok === true) expect(result.revise.text).toBe('修订：初稿')
    expect(result.revise?.ok === true && result.revise.route.temperature).toBe(0.3)
  })

  it('does not revise after a failed draft', async () => {
    const revise = vi.fn(async () => '修订')
    const result = await runDraftRevise({
      mode: 'long-form',
      draft: async () => { throw new Error('draft down') },
      revise,
    })
    expect(result.draft.ok).toBe(false)
    expect(result.revise).toBeUndefined()
    expect(revise).not.toHaveBeenCalled()
  })
})

describe('blindPair', () => {
  it('randomizes sides without inventing a score and unblinds correctly', () => {
    const baselineLeft = blindPair('old', 'new', () => 0.1)
    expect(baselineLeft.left).toBe('old')
    expect(baselineLeft.reveal()).toBe('baseline-left')
    expect(resolveBlindChoice(baselineLeft, 'left')).toBe('baseline')
    expect(resolveBlindChoice(baselineLeft, 'right')).toBe('candidate')

    const baselineRight = blindPair('old', 'new', () => 0.9)
    expect(baselineRight.left).toBe('new')
    expect(baselineRight.reveal()).toBe('baseline-right')
    expect(resolveBlindChoice(baselineRight, 'right')).toBe('baseline')
  })
})
