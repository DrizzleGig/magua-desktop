// @vitest-environment jsdom
/** Fan-fiction branch text workbench: create, edit/save, and restore revisions. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FanficBranch, FanficBranchFile, FanficBranchRevision } from '@magua/api-novel/types'
import { FanficBranchVersions, type FanficBranchVersionsProps } from '../src/client/writing/FanficBranchVersions.tsx'
import { zh } from '../src/client/locales.ts'

const T1 = '2026-12-17T01:00:00.000Z'
const T2 = '2026-12-17T02:00:00.000Z'

const t = (key: keyof typeof zh): string => zh[key]

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function makeBranch(id: string, name: string, draftRevision = 1): FanficBranch {
  return {
    schemaVersion: 1, id, bookId: 'b1', name, parentBranchId: null, originSnapshotId: null,
    baseRevision: 0, forkAnchor: null, createdAt: T1, updatedAt: T2, draftRevision,
    chapterCount: 1, wordCount: 5,
  }
}

function makeFile(branch: FanficBranch, content: string): FanficBranchFile {
  return {
    schemaVersion: 1,
    branch,
    chapters: [{
      id: 'c1', bookId: 'b1', title: '第一章', order: 1, revision: branch.draftRevision + 1,
      wordCount: 5, createdAt: T1, updatedAt: T2, content,
    }],
  }
}

function makeTwoChapterFile(branch: FanficBranch, first: string, second: string): FanficBranchFile {
  const file = makeFile(branch, first)
  const chapter = file.chapters[0]!
  return {
    ...file,
    branch: { ...branch, chapterCount: 2, wordCount: chapter.wordCount * 2 },
    chapters: [
      chapter,
      { ...chapter, id: 'c2', title: '第二章', order: 2, content: second },
    ],
  }
}

const forkRevision: FanficBranchRevision = {
  chapterId: 'c1', revision: 1, content: '分支原文。', wordCount: 5, at: T1, source: 'fork',
}
const authorRevision: FanficBranchRevision = {
  chapterId: 'c1', revision: 2, content: '分支原文。', wordCount: 5, at: T2, source: 'author',
}

function makeProps(overrides: Partial<FanficBranchVersionsProps> = {}): FanficBranchVersionsProps {
  return {
    t,
    bookId: 'b1',
    listBranches: vi.fn(async () => [makeBranch('b1', 'if线')]),
    readBranch: vi.fn(async () => makeFile(makeBranch('b1', 'if线'), '分支原文。')),
    createBranch: vi.fn(async (_bookId: string, name: string) => makeBranch('b2', name, 0)),
    renameBranch: vi.fn(async (_bookId: string, _branchId: string, name: string) => makeBranch('b1', name)),
    deleteBranch: vi.fn(async () => true),
    writeChapter: vi.fn(async () => makeFile(makeBranch('b1', 'if线'), '分支改写。').chapters[0]!),
    listRevisions: vi.fn(async () => [forkRevision, authorRevision]),
    restoreRevision: vi.fn(async () => makeFile(makeBranch('b1', 'if线'), '分支原文。').chapters[0]!),
    readMainChapter: vi.fn(async () => makeFile(makeBranch('b1', 'if线'), '主稿原文。').chapters[0]!),
    ...overrides,
  }
}

describe('FanficBranchVersions', () => {
  it('loads the selected branch chapter and saves edited prose to the branch', async () => {
    const props = makeProps()
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText('分支章节正文') as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('分支原文。') })
    expect(props.listBranches).toHaveBeenCalledWith('b1')
    expect(props.readBranch).toHaveBeenCalledWith('b1', 'b1')
    expect(props.listRevisions).toHaveBeenCalledWith('b1', 'b1', 'c1')
    expect(screen.getByRole('button', { name: '保存到分支' }).hasAttribute('disabled')).toBe(true)

    fireEvent.change(editor, { target: { value: '分支改写。' } })
    await waitFor(() => { expect(screen.getByRole('button', { name: '保存到分支' }).hasAttribute('disabled')).toBe(false) })
    fireEvent.click(screen.getByRole('button', { name: '保存到分支' }))
    await waitFor(() => {
      expect(props.writeChapter).toHaveBeenCalledWith('b1', 'b1', 'c1', '分支改写。', 2)
    })
    expect(await screen.findByText('已保存到分支')).toBeTruthy()
  })

  it('creates a branch through the Remote callback and reads its file', async () => {
    const created = makeBranch('b2', '新线', 0)
    const readBranch = vi.fn(async (_bookId: string, branchId: string) => makeFile(
      branchId === 'b2' ? created : makeBranch('b1', 'if线'), '分支原文。',
    ))
    const props = makeProps({
      listBranches: vi.fn(async () => []), createBranch: vi.fn(async () => created), readBranch,
    })
    render(<FanficBranchVersions {...props} />)
    await screen.findByText('还没有分支正文副本。')
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextNameLabel']), { target: { value: ' 新线 ' } })
    fireEvent.click(screen.getByRole('button', { name: '新建正文分支' }))
    await waitFor(() => { expect(props.createBranch).toHaveBeenCalledWith('b1', '新线') })
    await waitFor(() => { expect(readBranch).toHaveBeenCalledWith('b1', 'b2') })
    expect((await screen.findByLabelText('分支章节正文') as HTMLTextAreaElement).value).toBe('分支原文。')
    expect((screen.getByLabelText('选择分支正文') as HTMLSelectElement).value).toBe('b2')
  })

  it('forks from the chosen parent branch at the loaded chapter anchor', async () => {
    const createBranch = vi.fn(async (_bookId: string, name: string, _options?: unknown) => makeBranch('b2', name, 0))
    const props = makeProps({ createBranch })
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText('分支章节正文') as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('分支原文。') })
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextParent']), { target: { value: 'b1' } })
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextAnchorOffset']), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextNameLabel']), { target: { value: '锚点分叉' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.branchTextCreate'] }))
    await waitFor(() => {
      expect(createBranch).toHaveBeenCalledWith('b1', '锚点分叉', {
        parentBranchId: 'b1',
        forkAnchor: { chapterId: 'c1', offset: 2 },
      })
    })
  })

  it('rejects an invalid anchor offset before calling the Remote', async () => {
    const props = makeProps()
    render(<FanficBranchVersions {...props} />)
    await screen.findByLabelText('分支章节正文')
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextAnchorOffset']), { target: { value: '1.5' } })
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextNameLabel']), { target: { value: '坏起点' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.branchTextCreate'] }))
    expect(screen.getByRole('alert').textContent).toBe(zh['fanfic.branchTextAnchorInvalid'])
    expect(props.createBranch).not.toHaveBeenCalled()
  })

  it('opens a forked branch at its fork anchor chapter and offset', async () => {
    const anchored: FanficBranch = {
      ...makeBranch('b1', '锚点线'),
      forkAnchor: { chapterId: 'c2', offset: 3 },
    }
    const file = makeTwoChapterFile(anchored, '第一章原文。', '第二章原文。')
    const props = makeProps({ readBranch: vi.fn(async () => file) })
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('第二章原文。') })
    expect((screen.getByLabelText(zh['fanfic.branchTextChapter']) as HTMLSelectElement).value).toBe('c2')
    await waitFor(() => { expect(editor.selectionStart).toBe(3) })
    expect(editor.selectionEnd).toBe(3)
    expect(document.activeElement).toBe(editor)
  })

  it('highlights branch lines that differ from the main chapter in the comparison view', async () => {
    const branch = makeBranch('b1', 'if线')
    const file = makeFile(branch, '第一行。\n改写的第二行。\n第三行。')
    const mainChapter = { ...makeFile(branch, '主稿').chapters[0]!, content: '第一行。\n原来的第二行。\n第三行。' }
    const props = makeProps({
      readBranch: vi.fn(async () => file),
      readMainChapter: vi.fn(async () => mainChapter),
    })
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('第一行。\n改写的第二行。\n第三行。') })
    await waitFor(() => {
      expect(screen.getByLabelText(zh['fanfic.branchTextMain']).textContent).toContain('原来的第二行。')
    })
    const branchColumn = screen.getByLabelText(zh['fanfic.branchTextBranch'])
    await waitFor(() => { expect(branchColumn.querySelectorAll('mark')).toHaveLength(1) })
    expect(branchColumn.querySelector('mark')?.textContent).toBe('改写的第二行。')
    expect(branchColumn.textContent).toBe('第一行。\n改写的第二行。\n第三行。')
    const mainColumn = screen.getByLabelText(zh['fanfic.branchTextMain'])
    expect(mainColumn.querySelectorAll('mark')).toHaveLength(1)
    expect(mainColumn.querySelector('mark')?.textContent).toBe('原来的第二行。')
    expect(mainColumn.textContent).toBe('第一行。\n原来的第二行。\n第三行。')
    expect(mainColumn.closest('details')?.open).toBe(true)
    expect(mainColumn.parentElement?.querySelector('[data-magua-origin-lock]')).toBeTruthy()
    expect(branchColumn.parentElement?.querySelector('[data-magua-origin-lock]')).toBeNull()
  })

  it('restores an earlier revision with the current base revision', async () => {
    const props = makeProps()
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText('分支章节正文') as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('分支原文。') })
    const buttons = screen.getAllByRole('button', { name: '恢复为当前' })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[0]!)
    await waitFor(() => {
      expect(props.restoreRevision).toHaveBeenCalledWith('b1', 'b1', 'c1', 1, 2)
    })
    expect(await screen.findByText('已恢复为当前，新版本已记录')).toBeTruthy()
  })

  it('keeps unsaved prose across chapter and branch switches until the author discards it', async () => {
    const firstBranch = makeBranch('b1', 'if线')
    const secondBranch = makeBranch('b2', '二线', 0)
    const firstFile = makeTwoChapterFile(firstBranch, '第一章原文。', '第二章原文。')
    const secondFile = makeTwoChapterFile(secondBranch, '他线原文。', '他线第二章。')
    const props = makeProps({
      listBranches: vi.fn(async () => [firstBranch, secondBranch]),
      readBranch: vi.fn(async (_bookId: string, branchId: string) => branchId === 'b2' ? secondFile : firstFile),
      readMainChapter: vi.fn(async (_bookId: string, chapterId: string) => (
        chapterId === 'c2' ? firstFile.chapters[1]! : firstFile.chapters[0]!
      )),
    })
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('第一章原文。') })
    fireEvent.change(editor, { target: { value: '尚未保存的第一章。' } })

    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextChapter']), { target: { value: 'c2' } })
    await waitFor(() => { expect(editor.value).toBe('第二章原文。') })
    fireEvent.change(editor, { target: { value: '尚未保存的第二章。' } })

    const branchSelect = screen.getByLabelText(zh['fanfic.branchTextSelect']) as HTMLSelectElement
    fireEvent.change(branchSelect, { target: { value: 'b2' } })
    await waitFor(() => {
      expect((screen.getByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement).value).toBe('他线原文。')
    })
    fireEvent.change(branchSelect, { target: { value: 'b1' } })
    await waitFor(() => {
      expect((screen.getByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement).value).toBe('尚未保存的第一章。')
    })
    fireEvent.change(screen.getByLabelText(zh['fanfic.branchTextChapter']), { target: { value: 'c2' } })
    await waitFor(() => {
      expect((screen.getByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement).value).toBe('尚未保存的第二章。')
    })

    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.branchTextDiscard'] }))
    await waitFor(() => {
      expect((screen.getByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement).value).toBe('第二章原文。')
    })
    expect(screen.getByText(zh['fanfic.branchTextDiscarded'])).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks before restoring a revision over unsaved branch prose', async () => {
    const props = makeProps()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText(zh['fanfic.branchTextEditor']) as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('分支原文。') })
    fireEvent.change(editor, { target: { value: '尚未保存。' } })
    const restore = screen.getAllByRole('button', { name: zh['fanfic.branchTextRestore'] })[0]!
    fireEvent.click(restore)
    expect(confirm).toHaveBeenCalledWith(zh['fanfic.branchTextDiscardConfirm'])
    expect(props.restoreRevision).not.toHaveBeenCalled()
    expect(editor.value).toBe('尚未保存。')

    confirm.mockReturnValue(true)
    fireEvent.click(restore)
    await waitFor(() => {
      expect(props.restoreRevision).toHaveBeenCalledWith('b1', 'b1', 'c1', 1, 2)
    })
  })

  it('shows the main manuscript beside the current branch text for comparison', async () => {
    const props = makeProps()
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText('分支章节正文') as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('分支原文。') })
    expect(screen.getByText('与主稿对照')).toBeTruthy()
    expect(screen.getByLabelText('主稿').textContent).toBe('主稿原文。')
    expect(screen.getByLabelText('分支当前内容').textContent).toBe('分支原文。')
    expect(props.readMainChapter).toHaveBeenCalledWith('b1', 'c1')

    fireEvent.change(editor, { target: { value: '尚未保存的分支改动。' } })
    await waitFor(() => {
      expect(screen.getByLabelText('分支当前内容').textContent).toBe('尚未保存的分支改动。')
    })
    expect(screen.getByLabelText('主稿').textContent).toBe('主稿原文。')
  })

  it('renames the selected branch and shows the new name in the selector', async () => {
    const props = makeProps()
    render(<FanficBranchVersions {...props} />)
    await screen.findByLabelText('分支章节正文')
    const input = screen.getByLabelText('重命名分支') as HTMLInputElement
    expect(input.value).toBe('if线')
    expect(screen.getByRole('button', { name: '重命名' }).hasAttribute('disabled')).toBe(true)
    fireEvent.change(input, { target: { value: ' 新线 ' } })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '重命名' }).hasAttribute('disabled')).toBe(false)
    })
    fireEvent.click(screen.getByRole('button', { name: '重命名' }))
    await waitFor(() => { expect(props.renameBranch).toHaveBeenCalledWith('b1', 'b1', '新线') })
    expect(await screen.findByText('已重命名')).toBeTruthy()
    expect((screen.getByLabelText('选择分支正文') as HTMLSelectElement).selectedOptions[0]?.textContent)
      .toContain('新线')
  })

  it('requires a second click before deleting the selected branch', async () => {
    const props = makeProps()
    render(<FanficBranchVersions {...props} />)
    await screen.findByLabelText('分支章节正文')
    fireEvent.click(screen.getByRole('button', { name: '删除此分支' }))
    expect(props.deleteBranch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '再次点击确认删除' }))
    await waitFor(() => { expect(props.deleteBranch).toHaveBeenCalledWith('b1', 'b1') })
    expect(await screen.findByText('还没有分支正文副本。')).toBeTruthy()
    await waitFor(() => { expect(screen.queryByLabelText('分支章节正文')).toBeNull() })
  })

  it('notifies after a branch chapter save and after a revision restore', async () => {
    const onChapterChanged = vi.fn()
    const props = makeProps({ onChapterChanged })
    render(<FanficBranchVersions {...props} />)
    const editor = await screen.findByLabelText('分支章节正文') as HTMLTextAreaElement
    await waitFor(() => { expect(editor.value).toBe('分支原文。') })
    fireEvent.change(editor, { target: { value: '分支改写。' } })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存到分支' }).hasAttribute('disabled')).toBe(false)
    })
    fireEvent.click(screen.getByRole('button', { name: '保存到分支' }))
    await waitFor(() => { expect(onChapterChanged).toHaveBeenCalledWith('b1', 'c1') })
    await screen.findByText('已保存到分支')
    onChapterChanged.mockClear()
    fireEvent.click(screen.getAllByRole('button', { name: '恢复为当前' })[0]!)
    await waitFor(() => { expect(props.restoreRevision).toHaveBeenCalled() })
    await waitFor(() => { expect(onChapterChanged).toHaveBeenCalledWith('b1', 'c1') })
  })
})
