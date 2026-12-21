/** Decision-gate view derivation. */
import { describe, expect, it } from 'vitest'
import type { ChapterDecision } from '@magua/novel-core/types'
import { decisionView } from '../src/client/decisions.ts'

function decision(revision: number, kind: ChapterDecision['decision'] = 'approved'): ChapterDecision {
  return {
    id: `${revision}-${kind}`,
    bookId: 'b1',
    chapterId: 'c1',
    revision,
    decision: kind,
    note: '',
    createdAt: `2026-12-04T0${revision}:00:00.000Z`,
  }
}

describe('decisionView', () => {
  it('reports no state before a decision exists', () => {
    expect(decisionView([], 3)).toEqual({ stale: false })
  })

  it('reports the current revision record as not stale', () => {
    const view = decisionView([decision(3, 'rework'), decision(2)], 3)
    expect(view.current?.decision).toBe('rework')
    expect(view.latest?.revision).toBe(3)
    expect(view.stale).toBe(false)
  })

  it('marks an older newest record as stale after a new revision', () => {
    const view = decisionView([decision(3)], 4)
    expect(view.current).toBeUndefined()
    expect(view.latest?.revision).toBe(3)
    expect(view.stale).toBe(true)
  })
})
