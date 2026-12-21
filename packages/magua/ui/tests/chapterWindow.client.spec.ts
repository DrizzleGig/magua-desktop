import { describe, expect, it } from 'vitest'
import {
  CHAPTER_OVERSCAN,
  CHAPTER_ROW_HEIGHT,
  CHAPTER_ROW_HEIGHTS,
  CHAPTER_VOLUME_HEIGHT,
  chapterTitleLines,
  chapterWindow,
  layoutChapters,
} from '../src/client/chapterWindow.ts'

describe('layoutChapters', () => {
  it('estimates one to three title lines and grows the row height', () => {
    expect(chapterTitleLines(undefined)).toBe(2)
    expect(chapterTitleLines('第一章 出发')).toBe(1)
    expect(chapterTitleLines('第一章 斗罗大陆，异界唐三（一）')).toBe(2)
    expect(chapterTitleLines('第一章 这是一个足够长的章节标题用来占据三行显示空间并验证行高估算')).toBe(3)

    const layout = layoutChapters([
      { title: '第一章 出发' },
      { title: '第一章 斗罗大陆，异界唐三（一）' },
      { title: '第一章 这是一个足够长的章节标题用来占据三行显示空间并验证行高估算' },
    ])
    expect(layout.heights).toEqual([...CHAPTER_ROW_HEIGHTS])
    expect(layout.offsets).toEqual([0, CHAPTER_ROW_HEIGHTS[0], CHAPTER_ROW_HEIGHTS[0] + CHAPTER_ROW_HEIGHTS[1]])
    expect(layout.totalHeight).toBe(CHAPTER_ROW_HEIGHTS.reduce((total, height) => total + height, 0))
  })

  it('adds a volume label only where the volume changes', () => {
    const layout = layoutChapters([
      { volume: '第一卷' },
      { volume: '第一卷' },
      { volume: '第二卷' },
      {},
      {},
      { volume: '第三卷' },
    ])
    expect(layout.heights).toEqual([
      CHAPTER_ROW_HEIGHT + CHAPTER_VOLUME_HEIGHT,
      CHAPTER_ROW_HEIGHT,
      CHAPTER_ROW_HEIGHT + CHAPTER_VOLUME_HEIGHT,
      CHAPTER_ROW_HEIGHT,
      CHAPTER_ROW_HEIGHT,
      CHAPTER_ROW_HEIGHT + CHAPTER_VOLUME_HEIGHT,
    ])
    expect(layout.offsets).toEqual([
      0,
      CHAPTER_ROW_HEIGHT + CHAPTER_VOLUME_HEIGHT,
      CHAPTER_ROW_HEIGHT * 2 + CHAPTER_VOLUME_HEIGHT,
      CHAPTER_ROW_HEIGHT * 3 + CHAPTER_VOLUME_HEIGHT * 2,
      CHAPTER_ROW_HEIGHT * 4 + CHAPTER_VOLUME_HEIGHT * 2,
      CHAPTER_ROW_HEIGHT * 5 + CHAPTER_VOLUME_HEIGHT * 2,
    ])
    expect(layout.totalHeight).toBe(CHAPTER_ROW_HEIGHT * 6 + CHAPTER_VOLUME_HEIGHT * 3)
  })

  it('prefers measured content heights and keeps the volume label', () => {
    const measured = new Map([['c1', 51], ['c2', 73]])
    const layout = layoutChapters([
      { id: 'c1', title: '第一章 出发', volume: '第一卷' },
      { id: 'c2', title: '第一章 斗罗大陆，异界唐三（一）' },
      { id: 'c3', title: '第一章 未测量' },
    ], measured)
    expect(layout.heights).toEqual([
      51 + CHAPTER_VOLUME_HEIGHT,
      73,
      CHAPTER_ROW_HEIGHTS[0],
    ])
    expect(layout.totalHeight).toBe(51 + CHAPTER_VOLUME_HEIGHT + 73 + CHAPTER_ROW_HEIGHTS[0])
  })

  it('handles an empty list', () => {
    expect(layoutChapters([])).toEqual({ offsets: [], heights: [], totalHeight: 0 })
  })
})

describe('chapterWindow', () => {
  const chapters = Array.from({ length: 20 }, () => ({}))
  const layout = layoutChapters(chapters)

  it('starts at the first row with overscan', () => {
    expect(chapterWindow(layout, 0, 300)).toEqual({ start: 0, end: 11 })
  })

  it('keeps overscan rows around a middle viewport', () => {
    expect(chapterWindow(layout, 336, 112)).toEqual({ start: 0, end: 14 })
  })

  it('clamps to the end of the list', () => {
    expect(chapterWindow(layout, 900, 300)).toEqual({ start: 8, end: 20 })
  })

  it('returns nothing for an empty layout', () => {
    expect(chapterWindow(layoutChapters([]), 0, 300)).toEqual({ start: 0, end: 0 })
  })

  it('uses the configured overscan', () => {
    expect(chapterWindow(layout, 0, CHAPTER_ROW_HEIGHT, 2)).toEqual({ start: 0, end: 3 })
    expect(CHAPTER_OVERSCAN).toBe(6)
  })
})
