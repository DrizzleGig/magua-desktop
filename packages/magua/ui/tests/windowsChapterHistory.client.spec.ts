import { describe, expect, it } from 'vitest'
import { WindowsChapterHistory } from '../src/client/desk/windows-chapter-history.ts'
import { chapterView, chapterSlice, turnChapter } from '../src/client/desk/windows-chapter-view.ts'

describe('Windows long manuscript edit history', () => {
  it('keeps exact full text across sections, replacements, CRLF and redo', () => {
    const h = new WindowsChapterHistory()
    const original = '风'.repeat(65500) + '\r\n' + '河岸'.repeat(700000)
    const a = chapterView(original, 0)
    const shown = chapterSlice(original, a)
    const first = h.edit(original, a, shown, '拼音🌉' + shown.slice(2), 4)
    const b = turnChapter(first, a, 1)
    const other = chapterSlice(first, b)
    const second = h.edit(first, b, other, '第二处' + other, 3)
    expect(h.step(second, false)).toEqual({ text: first, caret: b.start })
    expect(h.step(first, false)).toEqual({ text: original, caret: 2 })
    expect(h.step(original, true)).toEqual({ text: first, caret: 4 })
    expect(h.step(first, true)?.text === second).toBe(true)
  })
  it('does not replay through an external replacement or a new edit after undo', () => {
    const h = new WindowsChapterHistory()
    const v = { start: 0, tail: 0 }
    h.edit('原作', v, '原作', '原稿', 2)
    expect(h.step('另稿', false)).toBeUndefined()
    expect(h.step('原稿', false)).toBeUndefined()
    h.edit('原作', v, '原作', '原稿', 2)
    h.step('原稿', false)
    h.edit('原作', v, '原作', '新作', 1)
    expect(h.step('新作', true)).toBeUndefined()
    expect(() => h.edit('新作', v, '旧作', '另作', 1)).toThrow()
  })
  it('keeps repeated text anchored to the actual caret and groups plain typing only', () => {
    const h = new WindowsChapterHistory()
    const v = { start: 0, tail: 0 }
    h.edit('江江', v, '江江', '江江江', 1, 1)
    h.edit('江江江', v, '江江江', '江河江江', 2, 51)
    h.edit('江河江江', v, '江河江江', '江河海江江', 3)
    expect(h.step('江河海江江', false)?.caret).toBe(2)
    expect(h.step('江河江江', false)).toEqual({ text:'江江', caret:0 })
  })
  it('anchors a repeated non-BMP paste and deletion in the middle of a segment', () => {
    const h = new WindowsChapterHistory()
    const v = { start: 2, tail: 2 }
    const small = '前段🌊🌊后段'
    const large = h.edit(small, v, '🌊🌊', '🌊🌊🌊', 4)
    expect(h.step(large, false)).toEqual({ text: small, caret: 4 })
    expect(h.step(small, true)).toEqual({ text: large, caret: 6 })
    h.edit(large, v, '🌊🌊🌊', '🌊🌊', 2)
    expect(h.step(small, false)).toEqual({ text: large, caret: 6 })
  })
  it('bounds history without losing the most recent paste', () => {
    const h = new WindowsChapterHistory()
    const v = { start: 0, tail: 0 }
    for (let i = 0; i < 120; i++) h.edit(String(i), v, String(i), String(i+1), 1)
    for (let i = 120; i > 20; i--) expect(h.step(String(i), false)?.text).toBe(String(i-1))
    expect(h.step('20', false)).toBeUndefined()
    const big = '舟'.repeat(600000)
    h.edit('20', v, '20', big, big.length)
    expect(h.step(big, false)?.text).toBe('20')
  })
})

it('updates the visible word count at section boundaries, through undo and after external changes', () => {
  const h = new WindowsChapterHistory()
  const prefix = '岸'.repeat(1_000_000) + '\uD83C'
  const suffix = '\uDF09尾'
  const view = { start: prefix.length, tail: suffix.length }
  const count = (s: string) => Array.from(s).filter(c => c.trim()).length
  let shown = '\r\n甲'
  let text = prefix + shown + suffix
  const words = (s: string) => 1_000_000 + count(s.slice(1_000_000))
  for (const value of ['', '\uDF09', '\uDF09🌉\t\uD83C', '确认', '确认\r\n中文']) {
    const next = h.edit(text, view, shown, value, value.length, undefined, words(text))
    expect(h.wordCount(next)).toBe(words(next))
    expect(h.wordCount(text)).toBeUndefined()
    expect(h.step(next, false)?.text === text).toBe(true)
    expect(h.wordCount(text)).toBe(words(text))
    expect(h.step(text, true)?.text === next).toBe(true)
    expect(h.wordCount(next)).toBe(words(next))
    text = next
    shown = value
  }
  h.observe(text + '替换')
  expect(h.wordCount(text)).toBeUndefined()
})
it('counts a merged typing group once, with no cached value for a missing baseline', () => {
  const h = new WindowsChapterHistory()
  const v = { start: 0, tail: 0 }
  h.edit('', v, '', '中', 1, 10, 0)
  h.edit('中', v, '中', '中文', 2, 15, 1)
  expect(h.wordCount('中文')).toBe(2)
  expect(h.step('中文', false)?.text).toBe('')
  expect(h.wordCount('')).toBe(0)
  h.edit('', v, '', '外部', 2)
  expect(h.wordCount('外部')).toBeUndefined()
})
