// @vitest-environment jsdom
/** Applying a candidate prose draft waits for an explicit inline confirmation. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Chapter, Draft } from '@magua/novel-core/types'
import { DraftPanel, type DraftPanelProps } from '../src/client/writing/DraftPanel.tsx'
import { zh } from '../src/client/locales.ts'

const t = ((key: keyof typeof zh): string => zh[key]) as DraftPanelProps['t']

const chapter: Chapter = {
  id: 'c1', bookId: 'b1', title: '第一章', order: 1, revision: 2, wordCount: 2,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', content: '原稿正文',
}

const draft: Draft = {
  id: 'd1', bookId: 'b1', chapterId: 'c1', baseRevision: 2, content: '候选正文', status: 'proposed',
  createdAt: '2026-01-01T00:00:00.000Z',
}

function props(overrides: Partial<DraftPanelProps> = {}): DraftPanelProps {
  return {
    chapter,
    drafts: [draft],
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

describe('DraftPanel apply confirmation', () => {
  it('does not call apply until the candidate is explicitly confirmed', () => {
    const onApplyDraft = vi.fn()
    render(<DraftPanel {...props({ onApplyDraft })} />)

    fireEvent.click(screen.getByRole('button', { name: '应用到正文' }))
    expect(onApplyDraft).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('采纳这份候选稿会替换当前章节正文')

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onApplyDraft).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '应用到正文' }))
    fireEvent.click(screen.getByRole('button', { name: '确认采纳' }))
    expect(onApplyDraft).toHaveBeenCalledTimes(1)
    expect(onApplyDraft).toHaveBeenCalledWith(draft)
  })

  it('keeps a stale candidate disabled before confirmation', () => {
    const stale: Draft = { ...draft, baseRevision: 1 }
    render(<DraftPanel {...props({ drafts: [stale] })} />)
    expect((screen.getByRole('button', { name: '应用到正文' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: '确认采纳' })).toBeNull()
  })
})
