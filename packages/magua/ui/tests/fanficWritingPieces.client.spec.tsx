// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanonEntry, ChapterTrashEntry } from '@magua/novel-core/types'
import { FanficAssistantPanel } from '../src/client/writing/FanficAssistantPanel.tsx'
import { ChapterTrashPanel } from '../src/client/writing/ChapterTrashPanel.tsx'

const character: CanonEntry = {
  id: 'e1',
  bookId: 'b1',
  kind: 'entity',
  name: '陈默',
  detail: '主角',
  aliases: ['阿默'],
  constraints: '不主动伤人',
  createdAt: '',
}

const timeline: CanonEntry = {
  id: 't1',
  bookId: 'b1',
  kind: 'timeline',
  name: '河堤雨夜',
  detail: '第一章',
  createdAt: '',
}

const trash: ChapterTrashEntry = {
  version: 1,
  bookId: 'b1',
  chapterId: 'c1',
  title: '第一章',
  order: 1,
  wordCount: 10,
  revision: 2,
  deletedAt: '2026-01-01T00:00:00.000Z',
}

afterEach(() => { cleanup() })

describe('fan-fiction writing pieces', () => {
  it('renders characters, timeline, and synopsis hits', () => {
    render(
      <FanficAssistantPanel
        t={key => key}
        checkDisabled={false}
        canonChecking={false}
        ooc={[]}
        oocCount={0}
        exempted={[]}
        branches={['main']}
        branchId="main"
        branchLabel="main"
        characters={[character]}
        timeline={[timeline]}
        query="陈默"
        hits={[{ id: 'canon:e1', source: 'canon', title: '陈默', detail: '主角' }]}
        issueKindLabel={kind => `issue:${kind}`}
        onCheckCanon={() => {}}
        onBranchChange={() => {}}
        onDecideException={async () => true}
        onRevokeException={async () => true}
        onQueryChange={() => {}}
      />,
    )
    expect(screen.getAllByText('陈默').length).toBeGreaterThan(0)
    expect(screen.getByText('河堤雨夜')).toBeTruthy()
  })

  it('previews and restores a trashed chapter', () => {
    const onTogglePreview = vi.fn()
    const onRestoreChapter = vi.fn()
    render(
      <ChapterTrashPanel
        t={key => key}
        trash={[trash]}
        trashAgeDays={0}
        trashAgeHint={null}
        trashKeepLimit={10}
        trashPreview={{}}
        busy={null}
        onTogglePreview={onTogglePreview}
        onRestoreChapter={onRestoreChapter}
        onPurgeChapter={() => {}}
        onRestoreAll={() => {}}
        onPurgeAll={() => {}}
      />,
    )
    fireEvent.click(screen.getByText('previewTrash'))
    expect(onTogglePreview).toHaveBeenCalledWith(trash)
    fireEvent.click(screen.getByText('restoreChapter'))
    expect(onRestoreChapter).toHaveBeenCalledWith(trash)
  })
})
