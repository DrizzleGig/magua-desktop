import { describe, expect, it } from 'vitest'
import type { BookPersona, CanonEntry, Chapter, ChapterMeta, Material } from '@magua/novel-core'
import { buildToolWritingContext } from '../src/context.ts'

function chapter(id: string, title: string, order: number, content: string): Chapter {
  return {
    id, bookId: 'b1', title, order, revision: 3, content, wordCount: 10,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function meta(id: string, title: string, order: number): ChapterMeta {
  return {
    id, bookId: 'b1', title, order, revision: 1, wordCount: 10,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function material(id: string, title: string, kind: Material['kind'], body: string, updatedAt = '2025-12-01T00:00:00.000Z'): Material {
  return {
    id, title, body, bookId: 'b1', ...(kind === undefined ? {} : { kind }),
    createdAt: updatedAt, updatedAt,
  }
}

const persona: BookPersona = {
  bookId: 'b1', protagonist: '陈默', person: 'third-limited', voice: '', constraints: '主角不能死',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const canon: CanonEntry[] = [
  { id: 'e1', bookId: 'b1', kind: 'entity', name: '陈默', detail: '主角', createdAt: '2026-01-01T00:00:00.000Z' },
]

describe('buildToolWritingContext', () => {
  it('returns compiled sections, citations, budget, and text', () => {
    const payload = buildToolWritingContext({
      mode: 'long-form',
      chapter: chapter('ch1', '第一章', 1, '陈默走进院子。'),
      persona,
      materials: [material('m1', '旧事', 'memory', '陈默小时候')],
      canonEntries: canon,
      chapters: [meta('ch1', '第一章', 1)],
      overrides: { materialIds: [], canonIds: [] },
    })
    expect(payload.mode).toBe('long-form')
    expect(payload.stage).toBe('draft')
    expect(payload.route.temperature).toBeGreaterThan(0)
    expect(payload.sectionKinds).toContain('constraint')
    expect(payload.sectionKinds).toContain('current')
    expect(payload.citations.some(item => item.sourceId === 'e1')).toBe(true)
    expect(payload.budget.limit).toBe(6000)
    expect(payload.gaps).not.toContain('constraint.missing')
    expect(payload.text).toContain('[硬约束]')
    expect(payload.textTruncated).toBe(false)
  })

  it('marks stale summaries', () => {
    const payload = buildToolWritingContext({
      mode: 'fanfic',
      chapter: chapter('ch2', '第二章', 2, '陈默回头。'),
      persona,
      materials: [material('s1', '第一章 摘要', 'memory', '旧摘要', '2025-01-01T00:00:00.000Z')],
      canonEntries: [],
      chapters: [meta('ch1', '第一章', 1), meta('ch2', '第二章', 2)],
      overrides: { materialIds: [], canonIds: [] },
    })
    expect(payload.citations.some(item => item.freshness === 'stale')).toBe(true)
    expect(payload.gaps).toContain('summary.stale:ch1')
    expect(payload.text).toContain('[前情·可能过期]')
  })

  it('includes the author-selected focus excerpt', () => {
    const payload = buildToolWritingContext({
      mode: 'long-form',
      chapter: chapter('ch1', '第一章', 1, '陈默走进院子。'),
      persona,
      materials: [],
      canonEntries: [],
      chapters: [meta('ch1', '第一章', 1)],
      overrides: { materialIds: [], canonIds: [], focusExcerpt: '陈默握紧了断桩。' },
    })
    expect(payload.text).toContain('[本章焦点]')
    expect(payload.text).toContain('作者选段：陈默握紧了断桩。')
  })

  it('clips the rendered prompt at section boundaries and reports it', () => {
    const payload = buildToolWritingContext({
      mode: 'long-form',
      chapter: chapter('ch1', '第一章', 1, '正文'.repeat(8_000)),
      persona,
      materials: [],
      canonEntries: [],
      chapters: [meta('ch1', '第一章', 1)],
      overrides: { materialIds: [], canonIds: [] },
    })
    expect(payload.textTruncated).toBe(true)
    expect(payload.gaps).toContain('prompt.truncated')
    expect(payload.text.length).toBeLessThanOrEqual(12_001)
    expect(payload.text.endsWith('…')).toBe(true)
  })

  it('trims under a small budget', () => {
    const payload = buildToolWritingContext({
      mode: 'fanfic',
      chapter: chapter('ch2', '第二章', 2, '正文'.repeat(3_000)),
      persona,
      materials: [material('s1', '第一章 摘要', 'memory', '旧摘要', '2025-01-01T00:00:00.000Z')],
      canonEntries: [],
      chapters: [meta('ch1', '第一章', 1), meta('ch2', '第二章', 2)],
      overrides: { materialIds: [], canonIds: [] },
      budgetTokens: 120,
    })
    expect(payload.budget.trimmed).toBe(true)
    expect(payload.budget.estimated).toBeLessThanOrEqual(120)
  })
})
