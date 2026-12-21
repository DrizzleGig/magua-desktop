import { describe, expect, it } from 'vitest'
import { changedRightLineIndexes, diffTextLines, removedLeftLineIndexes } from '../src/client/writing/lineDiff.ts'

describe('fanfic branch line diff', () => {
  it('marks changed and added branch lines and keeps unchanged lines out of the highlight', () => {
    const main = '第一行。\n原来的第二行。\n第三行。\n只有主稿的一行。'
    const branch = '第一行。\n改写的第二行。\n第三行。\n只有分支的新行。'
    const rows = diffTextLines(main, branch)
    expect(rows.filter(row => row.kind === 'same').map(row => row.text)).toEqual(['第一行。', '第三行。'])
    expect(rows.filter(row => row.kind === 'removed').map(row => row.leftLine)).toEqual([2, 4])
    expect(rows.filter(row => row.kind === 'added').map(row => row.rightLine)).toEqual([2, 4])
    expect(changedRightLineIndexes(main, branch)).toEqual([1, 3])
    expect(removedLeftLineIndexes(main, branch)).toEqual([1, 3])
  })

  it('reports no changed branch lines for identical text', () => {
    expect(changedRightLineIndexes('同\n文', '同\n文')).toEqual([])
    expect(removedLeftLineIndexes('同\n文', '同\n文')).toEqual([])
    expect(diffTextLines('同\n文', '同\n文').every(row => row.kind === 'same')).toBe(true)
  })

  it('treats a trailing newline as an empty final line', () => {
    expect(changedRightLineIndexes('a\nb', 'a\nb\n')).toEqual([2])
  })

  it('bounds huge comparisons and still reports the changed middle', () => {
    const lines = Array.from({ length: 3000 }, (_, index) => `第${String(index)}行`)
    const base = lines.join('\n')
    const next = [...lines.slice(0, 1500), '改写的一行', ...lines.slice(1501)].join('\n')
    expect(changedRightLineIndexes(base, next)).toEqual([1500])
    expect(removedLeftLineIndexes(base, next)).toEqual([1500])
    expect(changedRightLineIndexes(base, base)).toEqual([])
  })
})
