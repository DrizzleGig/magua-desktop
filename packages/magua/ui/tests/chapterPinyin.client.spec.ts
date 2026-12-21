import { describe, expect, it } from 'vitest'
import {
  chapterPinyinFull,
  chapterPinyinInitials,
  chapterTypeaheadMatches,
  chapterTypeaheadRank,
} from '../src/client/chapterPinyin.ts'

describe('chapter pinyin typeahead', () => {
  it('derives initials and full pinyin for common title characters', () => {
    expect(chapterPinyinInitials('第一章')).toBe('dyz')
    expect(chapterPinyinFull('第一章')).toBe('diyizhang')
    expect(chapterPinyinInitials('断桩')).toBe('dz')
    expect(chapterPinyinFull('斗罗大陆')).toBe('douluodalu')
  })

  it('matches direct text, initials, and full pinyin', () => {
    expect(chapterTypeaheadMatches('第一章', '第一章')).toBe(true)
    expect(chapterTypeaheadMatches('第一章', 'dyz')).toBe(true)
    expect(chapterTypeaheadMatches('第一章', 'diyizhang')).toBe(true)
    expect(chapterTypeaheadMatches('第一章', 'diyi')).toBe(true)
    expect(chapterTypeaheadMatches('第一章', 'xyz')).toBe(false)
    expect(chapterTypeaheadMatches('第一章', '第三章')).toBe(false)
  })

  it('ranks exact pinyin above fuzzy pinyin', () => {
    expect(chapterTypeaheadRank('第一章', 'diyizhang')).toBe(2)
    expect(chapterTypeaheadRank('第一章', 'diyizang')).toBe(1)
    expect(chapterTypeaheadRank('第一章', 'xyz')).toBe(0)
  })

  it('accepts fuzzy initials, nasal endings, n/l, and tone numbers', () => {
    expect(chapterTypeaheadMatches('第一章', 'diyizang')).toBe(true)
    expect(chapterTypeaheadMatches('长夜', 'cangye')).toBe(true)
    expect(chapterTypeaheadMatches('男女', 'lannv')).toBe(true)
    expect(chapterTypeaheadMatches('第一章', 'di4yi1zhang1')).toBe(true)
    expect(chapterTypeaheadRank('第一章', 'di4yi1zhang1')).toBe(2)
    expect(chapterTypeaheadMatches('第一章', 'di4yi1zang1')).toBe(true)
    expect(chapterTypeaheadMatches('第一章', 'wanquanbupipei')).toBe(false)
  })
})
