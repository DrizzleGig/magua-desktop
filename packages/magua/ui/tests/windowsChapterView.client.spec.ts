import { describe, expect, it } from 'vitest'
import { chapterField, chapterView, turnChapter, editChapterView, chapterSlice } from '../src/client/desk/windows-chapter-view.ts'

describe('Desktop long chapter views', () => {
  it('visits every UTF-16 unit in order without losing a paragraph', () => {
    const full = ('灯'.repeat(321) + '\n').repeat(5500) + '终'
    let view = chapterView(full, 0)
    let out = ''
    for (let i = 0; i < 50; i++) {
      out += chapterSlice(full, view)
      if (!view.tail) break
      view = turnChapter(full, view, 1)
    }
    expect(out === full).toBe(true)
    while (view.start) {
      const previous = turnChapter(full, view, -1)
      expect(previous.start).toBeLessThan(view.start)
      expect(previous.tail + view.start).toBe(full.length)
      view = previous
    }
  })

  it('includes a search range, and keeps both hidden ends after editing', () => {
    const original = '江'.repeat(500000) + '河岸' + '水'.repeat(600000)
    const view = chapterView(original, 500000, 2)
    const visible = chapterSlice(original, view)
    expect(view.start).toBeGreaterThan(0)
    expect(view.tail).toBeGreaterThan(0)
    expect(visible.indexOf('河岸') + view.start).toBe(500000)
    const next = editChapterView(original, view, visible, visible.replace('河岸', '长夜的灯'))
    expect(next === original.replace('河岸', '长夜的灯')).toBe(true)
    const right = turnChapter(next, view, 1)
    expect(right.start).toBe(next.length - view.tail)
    expect(() => editChapterView(next, view, visible, '旧输入')).toThrow()
    expect(() => editChapterView('新章', view, '', '旧输入')).toThrow()
  })

  it('never splits a complex character or a CRLF pair', () => {
    for (const mark of ['𠀀', '👩‍🚀', 'e\u0301', '\r\n']) {
      const full = '晨'.repeat(65535) + mark + '星'.repeat(100000)
      const view = chapterView(full, 0)
      expect(chapterSlice(full, view).length).toBe(65535)
      expect(chapterSlice(full, turnChapter(full, view, 1)).startsWith(mark)).toBe(true)
    }
  })

  it('opens a saved end position and reconstructs exactly on a 4.25M chapter', () => {
    const full = '光'.repeat(4250000)
    const view = chapterView(full, full.length)
    const visible = chapterSlice(full, view)
    expect(visible.length).toBeLessThan(75000)
    expect(view.tail).toBe(0)
    expect(editChapterView(full, view, visible, visible + '雨') === full + '雨').toBe(true)
  })
})

it('finds across a cut and round-trips textarea positions in the original chapter', () => {
  const prefix = '山'.repeat(65535)
  const original = prefix + '渡口\r\n归舟😀\r\n灯' + '水'.repeat(1050000)
  const initial = chapterView(original, 0)
  expect(chapterSlice(original, initial).endsWith('渡')).toBe(true)
  const view = chapterView(original, prefix.length, 2)
  const raw = chapterSlice(original, view)
  const field = chapterField(raw)
  const at = original.indexOf('灯') - view.start
  expect(field.value[field.local(at)]).toBe('灯')
  expect(field.source(field.local(at))).toBe(at)
  const next = editChapterView(original, view, raw, field.change(field.value.replace('渡口', '渡口亮了')))
  expect(next === original.replace('渡口', '渡口亮了')).toBe(true)
  const saved = original.indexOf('灯') + 2
  const reopened = chapterView(next, saved)
  const again = chapterField(chapterSlice(next, reopened))
  expect(again.value[again.local(saved - reopened.start)]).toBe('灯')
})
