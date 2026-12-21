/** Word impact of adopting a draft. */
import { describe, expect, it } from 'vitest'
import { draftImpact } from '../src/client/draft-diff.ts'

describe('draftImpact', () => {
  it('reports both word counts and their difference', () => {
    expect(draftImpact('一二三', '一二三四五')).toEqual({ before: 3, after: 5, delta: 2 })
    expect(draftImpact('雨停了。', '雨停了。')).toEqual({ before: 4, after: 4, delta: 0 })
    expect(draftImpact('一二三', '')).toEqual({ before: 3, after: 0, delta: -3 })
  })
})
