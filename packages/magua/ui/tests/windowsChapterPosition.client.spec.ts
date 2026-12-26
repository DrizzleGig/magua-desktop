import { expect, it } from 'vitest'
import { positionFor, savedPosition } from '../src/client/desk/windows-chapter-position.ts'

const chapter = {
  id: 'a', bookId: 'b', title: '私有标题', revision: 2, createdAt: 'a', updatedAt: 'b',
  wordCount: 3, order: 1, content: '正文🌉',
}

it('accepts only an exact saved version and excludes the manuscript and title', () => {
  const record = savedPosition(chapter, 4)
  expect(positionFor(chapter, record)).toBe(4)
  expect(JSON.stringify(record)).not.toContain(chapter.content)
  expect(JSON.stringify(record)).not.toContain(chapter.title)
  for (const v of [{ id:'c' }, { bookId:'d' }, { createdAt:'e' }, { revision:3 }, { updatedAt:'f' }, { content:'改变' }]) {
    expect(positionFor({ ...chapter, ...v }, record)).toBeUndefined()
  }
})

it('rejects damaged or out-of-range offsets while keeping a valid start', () => {
  expect(positionFor(chapter, savedPosition(chapter, 0))).toBe(0)
  const valid = savedPosition(chapter, 0)
  for (const cursor of ['1', 0.5, -1, 5, NaN, Infinity, null, true]) {
    expect(positionFor(chapter, { ...valid, cursor })).toBeUndefined()
  }
})
