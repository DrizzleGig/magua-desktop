// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Chapter, RevisionRecord } from '@magua/novel-core/types'
import { ChapterEditor } from '../src/client/writing/ChapterEditor.tsx'

const chapter: Chapter = {
  id: 'c1',
  bookId: 'b1',
  title: '第一章',
  order: 1,
  revision: 3,
  content: '正文',
  wordCount: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const revision: RevisionRecord = {
  bookId: 'b1',
  chapterId: 'c1',
  revision: 2,
  contentHash: 'abcdef123456',
  previousContentHash: null,
  at: '2026-01-01T00:00:00.000Z',
  source: 'author',
}

afterEach(() => { cleanup() })

describe('ChapterEditor', () => {
  it('renders the prose and lets the author restore an earlier revision', () => {
    const onRestoreRevision = vi.fn()
    render(
      <ChapterEditor
        chapter={chapter}
        content="当前正文"
        editorRef={{ current: null }}
        editorStyle={{ fontSize: 16, lineHeight: 1.8 }}
        checkIssues={null}
        drafts={[]}
        tasks={[]}
        revisions={[revision]}
        busy={null}
        t={key => key}
        checkRuleLabel={rule => rule}
        revisionSourceLabel={() => 'author'}
        onContentChange={() => {}}
        onCloseCheck={() => {}}
        onApplyDraft={() => {}}
        onDiscardDraft={() => {}}
        onGenerateDraft={() => {}}
        onRestoreRevision={onRestoreRevision}
      />,
    )

    expect((screen.getByPlaceholderText('emptyChapter') as HTMLTextAreaElement).value).toBe('当前正文')
    expect((screen.getByPlaceholderText('emptyChapter') as HTMLTextAreaElement).style.fontSize).toBe('16px')
    expect((screen.getByPlaceholderText('emptyChapter') as HTMLTextAreaElement).style.lineHeight).toBe('1.8')
    fireEvent.click(screen.getByText('restoreRevision'))
    expect(onRestoreRevision).toHaveBeenCalledWith(revision)
  })

  it('applies the editor font size and line height to the prose textarea', () => {
    render(
      <ChapterEditor
        chapter={chapter}
        content="当前正文"
        editorRef={{ current: null }}
        editorStyle={{ fontSize: 19, lineHeight: 2.1, fontFamily: 'serif' }}
        checkIssues={null}
        drafts={[]}
        tasks={[]}
        revisions={[]}
        busy={null}
        t={key => key}
        checkRuleLabel={rule => rule}
        revisionSourceLabel={() => 'author'}
        onContentChange={() => {}}
        onCloseCheck={() => {}}
        onApplyDraft={() => {}}
        onDiscardDraft={() => {}}
        onGenerateDraft={() => {}}
        onRestoreRevision={() => {}}
      />,
    )
    const textarea = screen.getByPlaceholderText('emptyChapter') as HTMLTextAreaElement
    expect(textarea.style.fontSize).toBe('19px')
    expect(textarea.style.lineHeight).toBe('2.1')
    expect(textarea.style.fontFamily).toContain('Georgia')
  })

  it('starts draft and revise generation from the draft panel', () => {
    const onGenerateDraft = vi.fn()
    render(
      <ChapterEditor
        chapter={chapter}
        content="当前正文"
        editorRef={{ current: null }}
        editorStyle={{ fontSize: 16, lineHeight: 1.8 }}
        checkIssues={null}
        drafts={[]}
        tasks={[]}
        revisions={[]}
        busy={null}
        t={key => key}
        checkRuleLabel={rule => rule}
        revisionSourceLabel={() => 'author'}
        onContentChange={() => {}}
        onCloseCheck={() => {}}
        onApplyDraft={() => {}}
        onDiscardDraft={() => {}}
        onGenerateDraft={onGenerateDraft}
        onRestoreRevision={() => {}}
      />,
    )
    fireEvent.change(screen.getByLabelText('draftInstruction'), { target: { value: '收紧节奏' } })
    fireEvent.click(screen.getByText('draftGenerate'))
    expect(onGenerateDraft).toHaveBeenCalledWith('draft', '收紧节奏')
    fireEvent.click(screen.getByText('draftRevise'))
    expect(onGenerateDraft).toHaveBeenLastCalledWith('revise', '收紧节奏')
  })
})
