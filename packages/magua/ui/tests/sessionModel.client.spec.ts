/** Main-panel pages read the current Session's selection from the root Session-list snapshot. */
import { describe, expect, it } from 'vitest'
import { mainSessionModelSelection, type MainSessionListView } from '../src/client/sessionModel.ts'

function sessions(input: {
  main?: boolean
  next?: { provider: string; model: string; reasoningEffort?: string } | null
  withProjection?: boolean
}): MainSessionListView {
  return {
    byId: {
      s1: {
        id: 's1',
        retainedBy: input.main === true ? { mainView: 1 } : {},
      },
      s2: { id: 's2', retainedBy: { mainView: 0 } },
    },
    projectionsBySession: input.withProjection === false
      ? {}
      : {
          s1: {
            values: { modelSelection: { next: input.next ?? null } },
          },
        },
  }
}

describe('mainSessionModelSelection', () => {
  it('returns the next-step selection of the main-view Session', () => {
    const selection = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    expect(mainSessionModelSelection(sessions({ main: true, next: selection }))).toBe(selection)
  })

  it('ignores Sessions that are not retained by the main view', () => {
    expect(mainSessionModelSelection(sessions({ next: { provider: 'p', model: 'm' } }))).toBeUndefined()
  })

  it('returns undefined when the main-view Session has no recorded selection or projection store', () => {
    expect(mainSessionModelSelection(sessions({ main: true, next: null }))).toBeUndefined()
    expect(mainSessionModelSelection(sessions({ main: true, withProjection: false }))).toBeUndefined()
  })
})
