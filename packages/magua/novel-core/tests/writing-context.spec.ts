import { describe, expect, it } from 'vitest'
import { compileWritingContext, renderWritingContext, selectContext } from '../src/index.ts'
import type { BookPersona, CanonEntry, ChapterMeta, Material } from '../src/types.ts'

function material(
  id: string,
  title: string,
  kind: Material['kind'],
  updatedAt: string,
  body = title,
): Material {
  return {
    id,
    title,
    body,
    bookId: 'b1',
    ...(kind === undefined ? {} : { kind }),
    createdAt: updatedAt,
    updatedAt,
  }
}

function persona(constraints: string): BookPersona {
  return {
    bookId: 'b1',
    protagonist: '陈默',
    person: 'third-limited',
    voice: '',
    constraints,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function chapter(id: string, title: string, order: number): ChapterMeta {
  return {
    id,
    bookId: 'b1',
    title,
    order,
    revision: 1,
    wordCount: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function entry(id: string, name: string): CanonEntry {
  return { id, bookId: 'b1', kind: 'entity', name, detail: '主角', aliases: ['阿默'], createdAt: '2026-01-01T00:00:00.000Z' }
}

describe('compileWritingContext', () => {
  it('orders evidence and cites the selected sources', () => {
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '写完第一章',
      title: '第一章',
      content: '陈默走到断桩前。',
      bookId: 'b1',
      chapterId: 'ch2',
      baseRevision: 4,
      persona: persona('主角不能死'),
      materials: [
        material('m1', '师父', 'memory', '2025-12-01T00:00:00.000Z', '陈默的师父失踪了。'),
        material('c1', '断桩', 'canon', '2025-12-02T00:00:00.000Z', '断桩在村口。'),
        material('v1', '冷峻文风', 'voice', '2025-12-03T00:00:00.000Z', '短句，少形容词。'),
        material('s1', '第一章 摘要', 'memory', '2025-12-04T00:00:00.000Z', '陈默离村。'),
      ],
      canonEntries: [entry('e1', '陈默')],
      chapters: [chapter('ch1', '第一章', 1), chapter('ch2', '第二章', 2)],
      now: '2026-01-10T00:00:00.000Z',
    })
    expect(bundle.sections.map(section => section.kind)).toEqual([
      'constraint', 'persona', 'current', 'canon', 'memory', 'summary', 'style',
    ])
    expect(bundle.citations.find(item => item.sourceId === 'm1')?.matchTerms).toContain('陈默')
    expect(bundle.citations.find(item => item.sourceId === 'e1')?.sourceKind).toBe('canon')
    expect(bundle.citations.find(item => item.section === 'summary')?.chapterId).toBe('ch1')
    expect(bundle.gaps).not.toContain('constraint.missing')
    expect(renderWritingContext(bundle)).toContain('[当前正文]')
  })

  it('marks stale summaries and reports the gap', () => {
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '续写',
      title: '第二章',
      content: '陈默回头。',
      bookId: 'b1',
      chapterId: 'ch2',
      persona: persona('主角不能死'),
      materials: [material('s1', '第一章 摘要', 'memory', '2025-01-01T00:00:00.000Z', '旧摘要')],
      canonEntries: [],
      chapters: [chapter('ch1', '第一章', 1), chapter('ch2', '第二章', 2)],
      now: '2026-01-10T00:00:00.000Z',
      staleAfterDays: 90,
    })
    expect(bundle.citations.find(item => item.section === 'summary')?.freshness).toBe('stale')
    expect(bundle.gaps).toContain('summary.stale:ch1')
    expect(bundle.gaps).toContain('canon.empty')
    expect(renderWritingContext(bundle)).toContain('[前情·可能过期]')
  })

  it('includes the author-selected focus excerpt', () => {
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '续写',
      title: '第一章',
      content: '陈默回头。',
      bookId: 'b1',
      persona: persona('主角不能死'),
      materials: [],
      canonEntries: [],
      overrides: { materialIds: [], canonIds: [], focusExcerpt: '陈默握紧了断桩。' },
      now: '2026-01-10T00:00:00.000Z',
    })
    expect(bundle.sections.map(section => section.kind)).toContain('focus')
    expect(renderWritingContext(bundle)).toContain('作者选段：陈默握紧了断桩。')
  })

  it('trims optional sections and truncates current prose under a tight budget', () => {
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '写完',
      title: '第一章',
      content: '正文'.repeat(5_000),
      bookId: 'b1',
      persona: persona('主角不能死'),
      materials: [
        material('m1', '记忆', 'memory', '2025-12-01T00:00:00.000Z', '旧事'),
        material('v1', '文风', 'voice', '2025-12-03T00:00:00.000Z', '短句'),
      ],
      canonEntries: [],
      budgetTokens: 200,
      now: '2026-01-10T00:00:00.000Z',
    })
    expect(bundle.budget.limit).toBe(200)
    expect(bundle.budget.trimmed).toBe(true)
    expect(bundle.budget.dropped).toContain('memory')
    expect(bundle.budget.dropped).toContain('style')
    expect(bundle.gaps).toContain('budget.current-truncated')
    expect(bundle.budget.estimated).toBeLessThanOrEqual(200)
  })

  it('marks a current-only truncation as trimmed', () => {
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '写完',
      title: '第一章',
      content: '正文'.repeat(5_000),
      bookId: 'b1',
      persona: null,
      materials: [],
      canonEntries: [],
      budgetTokens: 50,
      now: '2026-01-10T00:00:00.000Z',
    })
    expect(bundle.budget.dropped).toEqual([])
    expect(bundle.gaps).toContain('budget.current-truncated')
    expect(bundle.budget.trimmed).toBe(true)
    expect(bundle.budget.estimated).toBeLessThanOrEqual(50)
  })

  it('uses precomputed sources instead of selecting again', () => {
    const memory = material('m1', '旧事', 'memory', '2025-12-01T00:00:00.000Z', '陈默小时候')
    const selection = selectContext({
      title: '', content: '', materials: [memory], canonEntries: [], bookId: 'b1',
    })
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '续写',
      title: '第一章',
      content: '陈默站着。',
      bookId: 'b1',
      persona: persona('主角不能死'),
      materials: [],
      canonEntries: [],
      now: '2026-01-10T00:00:00.000Z',
    }, { selection, recentSummaries: [] })
    expect(bundle.sections.map(section => section.kind)).toContain('memory')
    expect(bundle.citations.some(item => item.sourceId === 'm1')).toBe(true)
  })

  it('deduplicates identical material text', () => {
    const shared = '同一段证据'
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '续写',
      title: '第一章',
      content: shared,
      bookId: 'b1',
      persona: persona('约束'),
      materials: [
        material('m1', shared, 'memory', '2025-12-01T00:00:00.000Z', shared),
        material('c1', shared, 'canon', '2025-12-02T00:00:00.000Z', shared),
      ],
      canonEntries: [],
      now: '2026-01-10T00:00:00.000Z',
    })
    expect(bundle.sections.some(section => section.kind === 'memory')).toBe(false)
    expect(bundle.sections.some(section => section.kind === 'canon')).toBe(true)
  })

  it('reports conflicting canon details for the same name', () => {
    const bundle = compileWritingContext({
      mode: 'long-form',
      stage: 'draft',
      goal: '续写',
      title: '第一章',
      content: '陈默站着。',
      bookId: 'b1',
      persona: persona('约束'),
      materials: [],
      canonEntries: [
        entry('e1', '陈默'),
        { ...entry('e2', '陈默'), detail: '反派' },
      ],
      now: '2026-01-10T00:00:00.000Z',
    })
    expect(bundle.gaps).toContain('canon.conflict:陈默')
  })
})
