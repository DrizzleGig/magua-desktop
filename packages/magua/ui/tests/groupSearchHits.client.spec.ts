import { describe, expect, it } from 'vitest'
import { groupSearchHits } from '../src/client/groupSearchHits.ts'
import type { BookSearchHit } from '@magua/api-novel/types'

function hit(chapterId: string, offset: number): BookSearchHit {
  return { chapterId, chapterTitle: `第${chapterId}章`, order: Number(chapterId), offset, snippet: `s${String(offset)}` }
}

describe('groupSearchHits', () => {
  it('keeps one group per chapter in first-hit order', () => {
    const groups = groupSearchHits([hit('2', 10), hit('7', 20), hit('2', 30)])
    expect(groups.map(group => group.chapterId)).toEqual(['2', '7'])
    expect(groups.map(group => group.hits.length)).toEqual([2, 1])
  })

  it('returns no groups for no hits', () => {
    expect(groupSearchHits([])).toEqual([])
  })
})
