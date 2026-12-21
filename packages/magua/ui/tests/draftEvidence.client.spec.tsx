// @vitest-environment jsdom
/** Candidate provenance is shown only for drafts that carry evidence, without changing apply confirmation. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Chapter, Draft, DraftEvidence } from '@magua/novel-core/types'
import type { WritingTaskRecord } from '@magua/api-novel/types'
import { DraftPanel, type DraftPanelProps } from '../src/client/writing/DraftPanel.tsx'
import { zh } from '../src/client/locales.ts'

const t = ((key: keyof typeof zh, params: Record<string, string | number> = {}): string =>
  Object.entries(params).reduce<string>((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), zh[key])) as DraftPanelProps['t']

const chapter: Chapter = {
  id: 'c1', bookId: 'b1', title: '第一章', order: 1, revision: 2, wordCount: 4,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', content: '原稿正文。',
}

const legacyDraft: Draft = {
  id: 'd1', bookId: 'b1', chapterId: 'c1', baseRevision: 2, content: '旧候选正文。', status: 'proposed',
  createdAt: '2026-01-01T00:00:00.000Z',
}

const evidence: DraftEvidence = {
  stage: 'revise',
  instruction: '保留旧门的悬念',
  instructionTruncated: true,
  model: { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' },
  context: {
    sectionKinds: ['constraint', 'canon', 'summary'],
    sectionCount: 3,
    citationCount: 5,
  },
  citations: [
    { section: 'canon', sourceKind: 'canon', sourceId: 'k1', title: '萧遥' },
    { section: 'summary', sourceKind: 'chapter', sourceId: 'sum-1', chapterId: 'c0', freshness: 'fresh', title: '序章' },
  ],
  citationsTruncated: true,
  gaps: ['current.empty', 'budget.trimmed'],
  gapsTruncated: true,
  textTruncated: true,
}

const evidencedDraft: Draft = {
  ...legacyDraft,
  id: 'd2',
  content: '带证据的新候选正文。',
  evidence,
}

function props(overrides: Partial<DraftPanelProps> = {}): DraftPanelProps {
  return {
    chapter,
    drafts: [evidencedDraft],
    tasks: [],
    busy: null,
    t,
    onApplyDraft: () => {},
    onDiscardDraft: () => {},
    onGenerateDraft: () => {},
    ...overrides,
  }
}

afterEach(cleanup)

describe('DraftPanel source evidence', () => {
  it('shows the model recorded on a generation task', () => {
    const task: WritingTaskRecord = {
      id: 'task-1', bookId: 'b1', chapterId: 'c1', baseRevision: 2, stage: 'review', status: 'ok',
      elapsedMs: 1200, outputChars: 12, temperature: 0.3, maxOutputTokens: 1024, timeoutMs: 30_000,
      instruction: '审校', createdAt: '2026-01-01T00:00:00.000Z',
      model: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    }
    render(<DraftPanel {...props({ tasks: [task] })} />)
    fireEvent.click(screen.getByText(new RegExp(`^${zh.draftTasks}`)))
    expect(screen.getByText('review · ok · 1 秒 · 12 字 · 0.3 / 1024 tokens · deepseek-official/deepseek-v4-pro/high')).toBeTruthy()
  })

  it('does not render an evidence area for candidates without evidence', () => {
    const { container } = render(<DraftPanel {...props({ drafts: [legacyDraft] })} />)

    expect(screen.queryByText('来源证据')).toBeNull()
    expect(container.textContent).toContain('proposed · r2')
    expect(screen.getByText('差异')).toBeTruthy()
    expect(screen.queryByText('模型')).toBeNull()
  })

  it('renders one collapsible evidence area only for the candidate that has evidence', () => {
    render(<DraftPanel {...props({ drafts: [legacyDraft, evidencedDraft] })} />)

    expect(screen.getAllByText('来源证据')).toHaveLength(1)
    const summary = screen.getByText('来源证据')
    const details = summary.closest('details')
    expect(details).not.toBeNull()
    expect(details?.tagName).toBe('DETAILS')
    expect(details?.open).toBe(false)
    fireEvent.click(summary)
    expect(details?.open).toBe(true)
  })

  it('shows stage, actual model route, context accounting, truncation, gaps, and bounded citations', () => {
    const { container } = render(<DraftPanel {...props()} />)
    const text = container.textContent ?? ''

    expect(text).toContain('保留旧门的悬念')
    expect(text).toContain('已按长度上限截断')
    expect(text).toContain('修订')
    expect(text).toContain('openrouter / model-explicit')
    expect(text).toContain('推理等级: high')
    expect(text).toContain('分节: 3')
    expect(text).toContain('constraint, canon, summary')
    expect(text).toContain('引用: 5')
    expect(text).toContain('上下文已截断')
    expect(text).toContain('current.empty')
    expect(text).toContain('budget.trimmed')
    expect(text).toContain('缺口已按上限截断')
    expect(text).toContain('萧遥')
    expect(text).toContain('k1')
    expect(text).toContain('序章')
    expect(text).toContain('sum-1')
    expect(text).toContain('fresh')
    expect(text).toContain('引用已按上限截断')
    expect(text).not.toContain('matchTerms')
  })

  it('keeps explicit confirmation for a candidate with evidence', () => {
    const onApplyDraft = vi.fn()
    render(<DraftPanel {...props({ drafts: [evidencedDraft], onApplyDraft })} />)

    fireEvent.click(screen.getByRole('button', { name: '应用到正文' }))
    expect(onApplyDraft).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('采纳这份候选稿会替换当前章节正文')

    fireEvent.click(screen.getByRole('button', { name: '确认采纳' }))
    expect(onApplyDraft).toHaveBeenCalledTimes(1)
    expect(onApplyDraft).toHaveBeenCalledWith(evidencedDraft)
  })
})
