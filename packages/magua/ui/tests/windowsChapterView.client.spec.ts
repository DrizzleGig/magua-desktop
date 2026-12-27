import { describe, expect, it } from 'vitest'
import { reviewPage, chapterField, chapterView, turnChapter, editChapterView, chapterSlice } from '../src/client/desk/windows-chapter-view.ts'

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

it('reassembles unequal columns without broken emoji, combining marks or line endings', () => {
  const a = '文'.repeat(32767) + '👨‍👩‍👧‍👦' + '风雨'.repeat(20000) + '\r\n' + '页'.repeat(80000)
  const b = '字'.repeat(32767) + 'e\u0301' + '书'.repeat(32766) + '\r\n末'
  const left: string[] = []
  const right: string[] = []
  const { last } = reviewPage(a, b, 0)
  for (let page = 0; page <= last; page++) {
    const view = reviewPage(a, b, page)
    left.push(view.left.visible)
    right.push(view.right.visible)
    expect(view.left.visible.length).toBeLessThanOrEqual(40960)
    expect(view.right.visible).not.toMatch(/^\p{Mark}|^\n|\r$/u)
  }
  expect(left[1]?.startsWith('👨‍👩‍👧‍👦')).toBe(true)
  expect(left.join('') === a).toBe(true)
  expect(right.join('') === b).toBe(true)
  expect(right.at(-1)).toBe('')
})

it('clamps an old page after a shorter remote revision or a missing disk copy', () => {
  const next = reviewPage('修订后的正文', '', 129)
  expect(next.page).toBe(0)
  expect(next.left.visible).toBe('修订后的正文')
  expect(next.right.visible).toBe('')
  expect(reviewPage('', '候选稿', -1).right.visible).toBe('候选稿')
})

it('can reach the last character of both 4.25M character versions', () => {
  const a = '江雪\r\n'.repeat(1062500)
  const b = '草案灯' + a.slice(3)
  const tail = reviewPage(a, b, 129)
  expect(tail.last).toBe(129)
  expect(tail.left.end).toBe(a.length)
  expect(tail.right.end).toBe(b.length)
  expect(tail.right.visible).toBe(b.slice(tail.right.start))
  expect(reviewPage(a, b, 0).right.visible.slice(0,3)).toBe('草案灯')
})
