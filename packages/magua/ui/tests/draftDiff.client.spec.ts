import { describe, expect, it } from 'vitest'
import { diffProse, isDraftStale } from '../src/client/draft-diff.ts'

describe('diffProse', () => {
  it('reports no changes for identical prose', () => {
    const diff = diffProse('第一段。\n第二段。', '第一段。\n第二段。')
    expect(diff.added).toBe(0)
    expect(diff.removed).toBe(0)
    expect(diff.lines.every(line => line.kind === 'same')).toBe(true)
  })

  it('marks a replaced paragraph as one removal and one addition', () => {
    const diff = diffProse('旧段落。\n保留。', '新段落。\n保留。')
    expect(diff.removed).toBe(1)
    expect(diff.added).toBe(1)
    expect(diff.lines.some(line => line.kind === 'removed' && line.text === '旧段落。')).toBe(true)
    expect(diff.lines.some(line => line.kind === 'added' && line.text === '新段落。')).toBe(true)
  })

  it('marks an appended paragraph as an addition', () => {
    const diff = diffProse('第一段。', '第一段。\n续写。')
    expect(diff.removed).toBe(0)
    expect(diff.added).toBe(1)
    expect(diff.lines.at(-1)).toEqual({ kind: 'added', text: '续写。' })
  })

  it('handles empty prose without inventing lines', () => {
    expect(diffProse('', '').lines).toEqual([])
  })
})

describe('isDraftStale', () => {
  it('accepts a draft based on the current revision', () => {
    expect(isDraftStale({ baseRevision: 3 }, { revision: 3 })).toBe(false)
  })

  it('rejects a draft based on an older revision', () => {
    expect(isDraftStale({ baseRevision: 2 }, { revision: 3 })).toBe(true)
  })
})
