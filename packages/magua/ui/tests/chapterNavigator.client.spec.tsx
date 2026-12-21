// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChapterMeta } from '@magua/novel-core/types'
import { ChapterNavigator, type ChapterNavigatorProps } from '../src/client/writing/ChapterNavigator.tsx'

const chapters: ChapterMeta[] = [
  { id: 'c1', bookId: 'b1', title: '第一章', order: 1, revision: 1, wordCount: 10, createdAt: '', updatedAt: '' },
  { id: 'c2', bookId: 'b1', title: '第二章', order: 2, revision: 1, wordCount: 20, createdAt: '', updatedAt: '' },
]

function props(overrides: Partial<ChapterNavigatorProps> = {}): ChapterNavigatorProps {
  return {
    t: key => key,
    selectedBookId: 'b1',
    chapters,
    visibleChapters: chapters,
    currentPosition: { index: 0, total: 2 },
    selectedChapterId: 'c1',
    chapterQuery: '',
    chapterVolume: '',
    chapterVolumes: [],
    jumpPosition: '',
    jumpNote: null,
    bodyResults: null,
    bodyGroups: [],
    bodySearching: false,
    bodyMoreBusy: false,
    bodyExportAllBusy: false,
    chapterSearchRef: { current: null },
    jumpInputRef: { current: null },
    chapterViewportRef: { current: null },
    chapterCanvasRef: { current: null },
    chapterLayout: { offsets: [0, 42], heights: [42, 42], totalHeight: 84 },
    renderedChapters: [{ item: chapters[0]!, index: 0 }, { item: chapters[1]!, index: 1 }],
    onChapterQueryChange: () => {},
    onChapterVolumeChange: () => {},
    onSearchBody: () => {},
    onJumpPositionChange: () => {},
    onJumpChapter: () => {},
    onExportBodyResults: () => {},
    onExportBodyResultsMarkdown: () => {},
    onExportAllBodyResultsMarkdown: () => {},
    onOpenSearchHit: () => {},
    onLoadMoreBody: () => {},
    onSelectChapter: () => {},
    onViewportKeyDown: () => {},
    onCompositionStart: () => {},
    onCompositionEnd: () => {},
    onViewportScroll: () => {},
    ...overrides,
  }
}

afterEach(() => { cleanup() })

describe('ChapterNavigator', () => {
  it('selects a rendered chapter and reports filter changes', () => {
    const onSelectChapter = vi.fn()
    const onChapterQueryChange = vi.fn()
    render(<ChapterNavigator {...props({ onSelectChapter, onChapterQueryChange })} />)

    fireEvent.click(screen.getByText('第二章'))
    expect(onSelectChapter).toHaveBeenCalledWith(chapters[1])

    fireEvent.change(screen.getByLabelText('chapterSearchPlaceholder'), { target: { value: '河堤' } })
    expect(onChapterQueryChange).toHaveBeenCalledWith('河堤')
  })

  it('submits a jump position on Enter', () => {
    const onJumpChapter = vi.fn()
    render(<ChapterNavigator {...props({ onJumpChapter })} />)
    const input = screen.getByLabelText('jumpChapterPlaceholder')
    fireEvent.change(input, { target: { value: '12' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onJumpChapter).toHaveBeenCalled()
  })
})
