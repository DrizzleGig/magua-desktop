import { describe, expect, it } from 'vitest'
import type { Material } from '@magua/novel-core/types'
import {
  CREATIVE_BODY_MAX_CHARS, CREATIVE_SPACE, creativeDraftReport, extractStructure, isCreativeNote, randomPremise,
  structureToBody, TEMPLATE_IDS,
} from '../src/client/creative.ts'

const labels = { character: '人物', place: '地点', conflict: '冲突', hook: '钩子' }

describe('creative helpers', () => {
  it('offers five fixed templates', () => {
    expect(TEMPLATE_IDS).toEqual(['character', 'scene', 'conflict', 'opening', 'twist'])
  })

  it('picks one premise item per bank with the supplied random source', () => {
    const first = randomPremise(() => 0)
    expect(first).toEqual({ genre: '悬疑', place: '雨夜的旧书店', hero: '欠债的验尸人', conflict: '必须在七天内找回一件被偷走的东西', twist: '委托人其实早已死去' })
    const last = randomPremise(() => 0.999)
    expect(last.genre).toBe('校园')
    expect(last.twist).toBe('幕后人一直在帮他')
  })

  it('extracts labelled fields, including following lines and colon variants', () => {
    const body = [
      '人物：阿晚',
      '她带着一把旧伞。',
      '地点: 旧书店',
      '无关的前言',
      '冲突：',
      '必须在雨停前找到那封信',
      '钩子：信上的日期是明天',
    ].join('\n')
    expect(extractStructure(body, labels)).toEqual({
      character: '阿晚\n她带着一把旧伞。',
      place: '旧书店\n无关的前言',
      conflict: '必须在雨停前找到那封信',
      hook: '信上的日期是明天',
    })
  })

  it('returns empty fields when labels are absent', () => {
    expect(extractStructure('只有自由文字', labels)).toEqual({ character: '', place: '', conflict: '', hook: '' })
    expect(structureToBody(extractStructure('', labels), labels)).toBe('')
  })

  it('keeps creative notes in their own library space while legacy global notes stay readable', () => {
    const base: Material = { id: 'm1', title: 't', body: '', bookId: null, createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z', kind: 'note' }
    expect(isCreativeNote({ ...base, bookId: CREATIVE_SPACE })).toBe(true)
    expect(isCreativeNote(base)).toBe(true)
    expect(isCreativeNote({ ...base, bookId: 'book-1' })).toBe(false)
    expect(isCreativeNote({ ...base, bookId: CREATIVE_SPACE, kind: 'canon' })).toBe(false)
  })

  it('serializes only filled fields in fixed order', () => {
    expect(structureToBody({ character: '阿晚', place: '', conflict: '雨停前', hook: '' }, labels)).toBe('人物：阿晚\n冲突：雨停前')
  })
})

describe('creativeDraftReport', () => {
  it('pins the body limit shared with the host validator and enforces it on UTF-16 code units', () => {
    expect(CREATIVE_BODY_MAX_CHARS).toBe(32_000)
    const atLimit = creativeDraftReport('标题', 'a'.repeat(CREATIVE_BODY_MAX_CHARS))
    expect(atLimit).toEqual({ ok: true, bodyChars: 32_000, issues: [], titleWillFallback: false })
    const overLimit = creativeDraftReport('标题', 'a'.repeat(CREATIVE_BODY_MAX_CHARS + 1))
    expect(overLimit).toEqual({ ok: false, bodyChars: 32_001, issues: ['body-too-long'], titleWillFallback: false })
  })

  it('reports an empty or whitespace-only body without adding an unspecified title issue', () => {
    expect(creativeDraftReport('标题', '')).toEqual({ ok: false, bodyChars: 0, issues: ['body-empty'], titleWillFallback: false })
    expect(creativeDraftReport('标题', ' \n\t ')).toEqual({ ok: false, bodyChars: 0, issues: ['body-empty'], titleWillFallback: false })
    expect(creativeDraftReport('标题', '正文')).toEqual({ ok: true, bodyChars: 2, issues: [], titleWillFallback: false })
  })

  it('counts Chinese and emoji bodies by JavaScript string length', () => {
    const chinese = '中'.repeat(CREATIVE_BODY_MAX_CHARS)
    expect(chinese.length).toBe(32_000)
    expect(creativeDraftReport('标题', chinese)).toEqual({ ok: true, bodyChars: 32_000, issues: [], titleWillFallback: false })

    const emoji = '😀'.repeat(16_000)
    expect(emoji.length).toBe(32_000)
    expect(creativeDraftReport('标题', emoji)).toEqual({ ok: true, bodyChars: 32_000, issues: [], titleWillFallback: false })

    const emojiOver = `${emoji}a`
    expect(emojiOver.length).toBe(32_001)
    expect(creativeDraftReport('标题', emojiOver)).toEqual({ ok: false, bodyChars: 32_001, issues: ['body-too-long'], titleWillFallback: false })
  })

  it('ignores surrounding whitespace like the host validator and does not report an oversized whitespace-only body', () => {
    const padded = ` \n${'a'.repeat(CREATIVE_BODY_MAX_CHARS)}\t `
    expect(creativeDraftReport('标题', padded)).toEqual({
      ok: true, bodyChars: 32_000, issues: [], titleWillFallback: false,
    })
    expect(creativeDraftReport('标题', ' '.repeat(CREATIVE_BODY_MAX_CHARS + 1))).toEqual({
      ok: false, bodyChars: 0, issues: ['body-empty'], titleWillFallback: false,
    })
    expect(creativeDraftReport('标题', ` ${'a'.repeat(CREATIVE_BODY_MAX_CHARS + 1)} `)).toEqual({
      ok: false, bodyChars: 32_001, issues: ['body-too-long'], titleWillFallback: false,
    })
  })

  it('flags a blank title for the export fallback without blocking a valid body', () => {
    expect(creativeDraftReport('   \t', '正文')).toEqual({ ok: true, bodyChars: 2, issues: [], titleWillFallback: true })
    expect(creativeDraftReport('标题', '正文')).toEqual({ ok: true, bodyChars: 2, issues: [], titleWillFallback: false })
    expect(creativeDraftReport('', '')).toEqual({ ok: false, bodyChars: 0, issues: ['body-empty'], titleWillFallback: true })
  })
})
