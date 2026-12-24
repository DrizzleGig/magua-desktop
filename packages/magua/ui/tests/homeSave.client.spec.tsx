// @vitest-environment jsdom
/** Editor save ordering: stale responses and chapter switches must not discard prose. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Book, CanonEntry, CanonException, CanonIssue, Chapter, ChapterMeta, Draft, DraftReviewSnapshot, Material, OriginSnapshot, RecordCanonExceptionInput } from '@magua/novel-core/types'
import type { FanficBranch, FanficBranchFile } from '@magua/api-novel/types'
import { recordCanonException as recordCanonExceptionRecord } from '@magua/novel-core'
import { RevisionOperations } from '../src/client/writing/useWritingPersistence.ts'
import { HomePage, type HomePageProps } from '../src/client/HomePage.tsx'
import { FANFIC_BRANCHES_STORAGE_KEY } from '../src/client/fanficBranches.ts'
import { registerPluginPaletteCommand } from '../src/client/paletteRegistry.ts'
import { zh } from '../src/client/locales.ts'
import { DraftReviews } from '../src/client/writing/draftReviews.ts'
import { NovelDraftRow, type NovelDraftRowProps } from '../src/client/NovelDraftRow.tsx'
import { RemoteCallError } from '../src/client/remote-error.ts'

// A desktop product and its embedded engine have independent versions.
vi.hoisted(() => {
  vi.stubGlobal('__MAGUA_VERSION__', '2.0.0-alpha.6')
  vi.stubGlobal('__MAGUA_RUNTIME__', '0.3.0-rc.4')
})
afterAll(() => { vi.unstubAllGlobals() })

beforeEach(() => {
  localStorage.setItem('magua.assistantOpen.none', '1')
  localStorage.removeItem('magua.onboarding.v1')
  localStorage.removeItem('magua.assistantOpen.fanfic')
  localStorage.removeItem(FANFIC_BRANCHES_STORAGE_KEY)
})
afterEach(() => {
  localStorage.removeItem('magua.assistantOpen.none')
  localStorage.removeItem('magua.onboarding.v1')
  localStorage.removeItem('magua.assistantOpen.fanfic')
  localStorage.removeItem(FANFIC_BRANCHES_STORAGE_KEY)
})

const book: Book = {
  id: 'b1', title: '长夜', author: '', description: '', status: 'writing',
  chapterCount: 2, wordCount: 0, chapterIds: ['c1', 'c2'],
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}

function meta(id: string, order: number, volume?: string): ChapterMeta {
  const titles = ['第一章', '第二章', '第三章']
  return {
    id, bookId: book.id, title: titles[order - 1] ?? `第${order}章`, order,
    revision: 1, wordCount: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...(volume === undefined ? {} : { volume }),
  }
}

function chapter(id: string, content: string): Chapter {
  return { ...meta(id, id === 'c1' ? 1 : 2), content }
}

function proposedDraft(): Draft {
  return {
    id: 'd1',
    bookId: 'b1',
    chapterId: 'c1',
    baseRevision: 1,
    content: '候选稿正文。',
    status: 'proposed',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (error: unknown) => void = () => {}
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function props(writeChapter: HomePageProps['writeChapter'], materials: Material[] = []) {
  const chapters = [meta('c1', 1), meta('c2', 2)]
  return {
    t: ((key: keyof typeof zh, params: Record<string, string | number> = {}): string =>
      Object.entries(params).reduce<string>((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), zh[key])) as HomePageProps['t'],
    loadStatus: async () => ({ ready: true, root: 'D:/books' }),
    openLibrary: async () => ({ ready: true, root: 'D:/books' }),
    listBooks: async () => [book],
    createBook: async () => book,
    listChapters: async () => chapters,
    searchBook: async () => ({ query: '', hits: [], total: 0, truncated: false }),
    searchBookAll: async () => ({ query: '', hits: [], total: 0, truncated: false }),
    createChapter: async () => chapter('c2', ''),
    renameChapter: async (_bookId: string, _chapterId: string, title: string) => ({
      ...chapter('c1', ''),
      title,
    }),
    moveChapter: async (_bookId: string, chapterId: string, _offset: number) => chapter(chapterId, ''),
    deleteChapter: async () => true,
    listChapterTrash: async () => [],
    readChapterTrash: async (_bookId: string, chapterId: string) => chapter(chapterId, ''),
    restoreChapter: async (_bookId: string, chapterId: string) => chapter(chapterId, ''),
    restoreChapterTrash: async () => 0,
    purgeChapter: async () => true,
    purgeChapterTrash: async () => 0,
    readChapter: async (bookId: string, chapterId: string) => ({ ...chapter(chapterId, ''), bookId }),
    writeChapter,
    listDrafts: async () => [],
    listRevisions: async () => [],
    undoInfo: async () => ({ canUndo: false, currentRevision: 1 }),
    undoAgentChange: async () => { throw new Error('undo is not expected in this test') },
    undoAuthorChange: async () => { throw new Error('author undo is not expected in this test') },
    undoAgentChanges: async () => { throw new Error('undo is not expected in this test') },
    redoInfo: async () => ({ canRedo: false, currentRevision: 1 }),
    redoAgentChanges: async () => { throw new Error('redo is not expected in this test') },
    restoreRevision: async (_bookId: string, _chapterId: string, revision: number) => ({
      chapter: chapter('c1', ''),
      restoredRevision: revision,
    }),
    summarizeChapter: async () => '摘要',
    saveMemory: async () => ({ id: 'm1', title: '摘要', body: '摘要', bookId: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
    listMaterials: async () => materials,
    recordDecision: async () => ({
      id: 'decision',
      bookId: 'b1',
      chapterId: 'c1',
      revision: 1,
      decision: 'approved' as const,
      note: '',
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
    listDecisions: async () => [],
    rateChapter: async () => ({
      id: 'review',
      bookId: 'b1',
      chapterId: 'c1',
      revision: 1,
      payoff: 3,
      prose: 3,
      hook: 3,
      note: '',
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
    listReviews: async () => [],
    addComment: async () => ({
      id: 'comment',
      bookId: 'b1',
      chapterId: 'c1',
      revision: 1,
      body: '不错',
      createdAt: '2026-12-05T00:00:00.000Z',
    }),
    listComments: async () => [],
    deleteComment: async () => true,
    getContextOverrides: async () => ({ materialIds: [], canonIds: [] }),
    setContextFocusRange: async () => ({ chapterIds: [] }),
    setContextFocusEntries: async (_bookId: string, input: { entries: Array<{ chapterId: string; focus: string }> }) => ({
      chapterIds: input.entries.map(entry => entry.chapterId),
    }),
    setContextOverrides: async (
      _bookId: string,
      _chapterId: string,
      input: { materialIds?: string[]; canonIds?: string[]; includeMaterialIds?: string[]; includeCanonIds?: string[] },
    ) => ({
      materialIds: input.materialIds ?? [],
      canonIds: input.canonIds ?? [],
      includeMaterialIds: input.includeMaterialIds ?? [],
      includeCanonIds: input.includeCanonIds ?? [],
    }),
    getPersona: async () => null,
    savePersona: async (_bookId: string, input: { protagonist: string; person: 'first' | 'third-limited' | 'omniscient'; voice: string; constraints: string }) => ({
      bookId: 'b1',
      protagonist: input.protagonist,
      person: input.person,
      voice: input.voice,
      constraints: input.constraints,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
    addCanon: async (_bookId: string, kind: 'entity' | 'fact' | 'timeline', name: string, detail: string, aliases: string[] = [], constraints = '') => ({
      id: 'canon',
      bookId: 'b1',
      kind,
      name,
      detail,
      aliases,
      ...(constraints === '' ? {} : { constraints }),
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
    listCanon: async () => [],
    getOriginSnapshot: async () => null,
    checkCanon: async () => ({ issues: [], checkedEntries: 0, checkedAt: '' }),
    checkFanficBranchCanon: async () => ({ issues: [], checkedEntries: 0, checkedAt: '' }),
    listCanonExceptions: async () => [],
    recordCanonException: async () => { throw new Error('canon exception recording is not expected in this test') },
    revokeCanonException: async () => [],
    listFanficBranches: async () => [],
    readFanficBranch: async () => { throw new Error('branch text reading is not expected in this test') },
    createFanficBranch: async () => { throw new Error('branch creation is not expected in this test') },
    renameFanficBranch: async () => { throw new Error('branch rename is not expected in this test') },
    deleteFanficBranch: async () => { throw new Error('branch deletion is not expected in this test') },
    writeFanficBranchChapter: async () => { throw new Error('branch text writing is not expected in this test') },
    listFanficBranchRevisions: async () => [],
    restoreFanficBranchRevision: async () => { throw new Error('branch revision restore is not expected in this test') },
    deleteCanon: async () => {},
    updateCanon: async (_bookId: string, entryId: string, kind: 'entity' | 'fact' | 'timeline', name: string, detail: string, aliases: string[] = [], constraints = '') => ({
      id: entryId,
      bookId: 'b1',
      kind,
      name,
      detail,
      aliases,
      ...(constraints === '' ? {} : { constraints }),
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
    applyDraft: async () => ({ chapter: chapter('c1', ''), draft: { id: 'd', bookId: 'b1', chapterId: 'c1', baseRevision: 1, content: '', status: 'applied' as const, createdAt: '2026-01-01T00:00:00.000Z' } }),
    discardDraft: async () => ({ id: 'd', bookId: 'b1', chapterId: 'c1', baseRevision: 1, content: '', status: 'discarded' as const, createdAt: '2026-01-01T00:00:00.000Z' }),
    generateDraft: async () => ({ id: 'd', bookId: 'b1', chapterId: 'c1', baseRevision: 1, content: '', status: 'proposed' as const, createdAt: '2026-01-01T00:00:00.000Z' }),
    listWritingTasks: async () => [],
    currentLocale: () => 'zh',
    switchLocale: () => {},
    useSessions: () => undefined,
  } as HomePageProps
}

async function openFirstChapter(): Promise<HTMLTextAreaElement> {
  fireEvent.click(await screen.findByText('长夜'))
  fireEvent.click(await screen.findByText('第一章'))
  return await screen.findByPlaceholderText('这一章还是空的。写第一句，或者让 Magua 提议一份候选稿。') as HTMLTextAreaElement
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('home editor saves', () => {

  it('supersedes a delayed review and refuses to reuse reads after a library switch', async () => {
    const older = deferred<DraftReviewSnapshot>()
    const leaving = deferred<DraftReviewSnapshot>()
    const snapshot = { bookTitle: book.title, chapter: chapter('c1', ''), drafts: [proposedDraft()], originals: [] }
    const read = vi.fn(async (): Promise<DraftReviewSnapshot> => snapshot)
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(() => Promise.resolve(snapshot))
      .mockImplementationOnce(() => leaving.promise)
    const inbox = new DraftReviews(read)
    const stale = inbox.read('b1', 'c1')
    inbox.changed('b1', 'c1')
    older.resolve({ ...snapshot, drafts: [] })
    expect(await stale).toBe(snapshot)
    const wrongLibrary = inbox.read('b1', 'c1')
    inbox.reset()
    leaving.resolve(snapshot)
    await expect(wrongLibrary).rejects.toThrow()
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('shows the restored head in a card and the writing panel without reviving the draft', async () => {
    const draft: Draft = { ...proposedDraft(), status: 'applied', appliedRevision: 2 }
    const head = { ...chapter('c1', '原稿'), revision: 3 }
    const draftReviews = new DraftReviews(async () => ({
      bookTitle: book.title, chapter: head, drafts: [draft], originals: [{ revision: 1, content: '原稿' }],
      restoration: { source: 'undo', revision: 1 },
    }))
    const base = props(vi.fn())
    const card = {
      phase: 'started',
      block: { kind: 'result', content: [{ type: 'text', text: JSON.stringify({ draft }) }] },
      t: base.t, listBooks: base.listBooks, readChapter: base.readChapter, listDrafts: base.listDrafts,
      draftReviews, openReview: async () => true,
    } as NovelDraftRowProps
    render(<NovelDraftRow {...card} />)
    render(<HomePage {...base} readChapter={async () => head} draftReviews={draftReviews} />)
    await openFirstChapter()
    expect(screen.getAllByText('撤销 · 当前正文来自 r1')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
    expect(screen.queryByRole('button', { name: zh.draftReview })).toBeNull()
  })

  it('keeps two mounted chat sessions and the writing panel on one live decision', async () => {
    const draft = proposedDraft()
    const original = chapter('c1', '')
    const read = vi.fn(async () => ({
      bookTitle: book.title, chapter: original, drafts: [draft], originals: [],
    }))
    const draftReviews = new DraftReviews(read)
    const base = props(vi.fn())
    const card = {
      phase: 'started',
      block: { kind: 'result', content: [{ type: 'text', text: JSON.stringify({ draft: { ...draft, content: 'stale history' } }) }] },
      t: base.t, listBooks: base.listBooks, readChapter: base.readChapter, listDrafts: base.listDrafts,
      draftReviews, openReview: async () => true,
    } as NovelDraftRowProps
    const first = render(<NovelDraftRow {...card} />)
    const second = render(<NovelDraftRow {...card} />)
    await waitFor(() => { expect(screen.getAllByRole('button', { name: zh.draftReview })).toHaveLength(2) })
    expect(read).toHaveBeenCalledOnce()
    expect(screen.queryByText('stale history')).toBeNull()
    render(<HomePage {...base} draftReviews={draftReviews} />)
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    expect(screen.getByRole('button', { name: zh.draftApplyConfirmAction })).toBeTruthy()
    read.mockResolvedValue({ bookTitle: book.title, chapter: original, drafts: [{ ...draft, status: 'discarded' }], originals: [] })
    await act(async () => { draftReviews.changed(book.id, original.id) })
    expect(screen.queryByRole('button', { name: zh.draftApplyConfirmAction })).toBeNull()
    expect(screen.queryByRole('button', { name: zh.draftReview })).toBeNull()
    expect(screen.getAllByText(zh.draftDiscarded)).toHaveLength(3)
    expect(read).toHaveBeenCalledTimes(3)
    first.unmount()
    second.unmount()
    cleanup()
    draftReviews.changed(book.id, original.id)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('distinguishes the reviewed original, current text and stale candidate', async () => {
    const draft = proposedDraft()
    const head = { ...chapter('c1', '当前手改'), revision: 2 }
    const draftReviews = new DraftReviews(async () => ({
      bookTitle: book.title, chapter: head, drafts: [draft], originals: [{ revision: 1, content: '原始版本' }],
    }))
    render(<HomePage {...props(vi.fn())} readChapter={async () => head} draftReviews={draftReviews} />)
    await openFirstChapter()
    const warning = await screen.findByText(zh.draftStale)
    const item = within(warning.closest('li')!)
    expect(item.getByRole('button', { name: zh.apply }).hasAttribute('disabled')).toBe(true)
    expect(item.getByRole('button', { name: zh.discard }).hasAttribute('disabled')).toBe(false)
    for (const text of ['原始版本', '当前手改', draft.content]) expect(item.getByText(text, { selector: 'pre' })).toBeTruthy()
  })

  it('leaves a resolved hand choice immediately actionable on a refused switch', async () => {
    const draft = proposedDraft()
    const gate = deferred<{ draft: Draft; chapter: Chapter }>()
    const applyDraft = vi.fn(() => gate.promise)
    const write = vi.fn(async () => ({ ...chapter('c1', '原稿'), revision: 3 }))
    const read = vi.fn(async () => chapter('c1', '原稿'))
    render(<HomePage {...props(write)} readChapter={read} listDrafts={async () => [draft]} applyDraft={applyDraft} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(applyDraft).toHaveBeenCalledOnce() })
    fireEvent.change(editor, { target: { value: '手稿' } })
    fireEvent.change(editor, { target: { value: '原稿' } })
    await act(async () => { gate.resolve({
      draft: { ...draft, status: 'applied', appliedRevision: 2 },
      chapter: { ...chapter('c1', draft.content), revision: 2 },
    }) })
    const choice = screen.getByRole('button', { name: zh.saveHandVersion })
    expect(choice.hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    expect(choice.hasAttribute('disabled')).toBe(false)
    fireEvent.click(choice)
    await waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith('b1', 'c1', '原稿', 2) })
    expect(read).toHaveBeenCalledOnce()
    expect(applyDraft).toHaveBeenCalledOnce()
  })

  it('reads undo and redo once for a head even if the history list arrives later', async () => {
    const history = deferred<[]>()
    const undoInfo = vi.fn(async () => ({ canUndo: false, currentRevision: 1 }))
    const redoInfo = vi.fn(async () => ({ canRedo: false, currentRevision: 1 }))
    render(<HomePage {...props(vi.fn())} undoInfo={undoInfo} redoInfo={redoInfo} listRevisions={() => history.promise} />)
    await openFirstChapter()
    await waitFor(() => { expect(undoInfo).toHaveBeenCalledOnce() })
    await act(async () => { history.resolve([]) })
    expect(undoInfo).toHaveBeenCalledExactlyOnceWith('b1', 'c1')
    expect(redoInfo).toHaveBeenCalledExactlyOnceWith('b1', 'c1')
  })

  it('passes the current session model selection to generateDraft', async () => {
    const selection = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    const generateDraft = vi.fn(async () => ({
      id: 'd', bookId: 'b1', chapterId: 'c1', baseRevision: 1, content: '', status: 'proposed' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    }))
    const useSessions = (() => selection) as HomePageProps['useSessions']
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      generateDraft={generateDraft}
      useSessions={useSessions}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.draftGenerate }))

    await waitFor(() => {
      expect(generateDraft).toHaveBeenCalledWith('b1', 'c1', 'draft', '', selection)
    })
  })

  it('passes the current session model selection to summarizeChapter', async () => {
    const selection = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    const summarizeChapter = vi.fn(async () => '摘要')
    const useSessions = (() => selection) as HomePageProps['useSessions']
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      summarizeChapter={summarizeChapter}
      useSessions={useSessions}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.summarizeChapter }))

    await waitFor(() => {
      expect(summarizeChapter).toHaveBeenCalledWith('b1', 'c1', selection)
    })
  })

  it('undoes the latest author save', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const authorUndo = vi.fn(async () => ({ chapter: chapter('c1', '第一稿。'), restoredRevision: 1 }))
    const info = vi.fn(async () => ({
      canUndo: false,
      canUndoAuthor: true,
      authorTargetRevision: 1,
      currentRevision: 2,
      source: 'author' as const,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      undoInfo={info}
      undoAuthorChange={authorUndo}
    />)
    await openFirstChapter()

    fireEvent.click(await screen.findByRole('button', { name: '撤销手写' }))
    await waitFor(() => { expect(authorUndo).toHaveBeenCalledWith('b1', 'c1', 1) })
    expect(await screen.findByDisplayValue('第一稿。')).toBeTruthy()
  })

  it('offers author undo as soon as the author save lands', async () => {
    const info = vi.fn()
      .mockResolvedValueOnce({ canUndo: false, currentRevision: 1 })
      .mockResolvedValue({
        canUndo: false,
        canUndoAuthor: true,
        authorTargetRevision: 1,
        currentRevision: 2,
        source: 'author' as const,
      })
    render(<HomePage {...props(async () => chapter('c1', '第一稿。'))} undoInfo={info} />)
    const editor = await openFirstChapter()
    expect(screen.queryByRole('button', { name: '撤销手写' })).toBeNull()

    fireEvent.change(editor, { target: { value: '第一稿。' } })
    fireEvent.click(screen.getByText('保存本章'))

    expect(await screen.findByRole('button', { name: '撤销手写' })).toBeTruthy()
    expect(info.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('offers AI undo right after a candidate draft is applied', async () => {
    const draft = {
      id: 'd1',
      bookId: 'b1',
      chapterId: 'c1',
      baseRevision: 1,
      content: 'AI 稿。',
      status: 'proposed' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const info = vi.fn()
      .mockResolvedValueOnce({ canUndo: false, currentRevision: 1 })
      .mockResolvedValue({
        canUndo: true,
        targetRevision: 1,
        currentRevision: 2,
        source: 'agent' as const,
      })
    const applied = vi.fn(async () => ({
      chapter: { ...chapter('c1', 'AI 稿。'), revision: 2 },
      draft: { ...draft, status: 'applied' as const, appliedRevision: 2 },
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      undoInfo={info}
      listDrafts={async () => [draft]}
      applyDraft={applied}
    />)
    await openFirstChapter()
    expect(screen.queryByRole('button', { name: '撤销这次 AI 改动' })).toBeNull()

    fireEvent.click(await screen.findByRole('button', { name: '应用到正文' }))
    fireEvent.click(screen.getByRole('button', { name: '确认采纳' }))

    await waitFor(() => { expect(applied).toHaveBeenCalledWith('b1', 'd1', 'c1', 1, draft.content) })
    expect(await screen.findByRole('button', { name: '撤销这次 AI 改动' })).toBeTruthy()
  })

  it('labels a step back through the chain instead of an AI change', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const undo = vi.fn(async () => ({ chapter: chapter('c1', '作者第三稿。'), restoredRevision: 3 }))
    const info = vi.fn(async () => ({
      canUndo: true,
      currentRevision: 5,
      targetRevision: 4,
      source: 'undo' as const,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', '作者第三稿。'))}
      undoInfo={info}
      undoAgentChange={undo}
    />)
    await openFirstChapter()

    expect(await screen.findByText('可撤销上一步，恢复到 r4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }))

    await waitFor(() => { expect(undo).toHaveBeenCalledWith('b1', 'c1', 1) })
    expect(await screen.findByDisplayValue('作者第三稿。')).toBeTruthy()
  })

  it('restores an earlier revision from the history list', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const head = { ...chapter('c1', '第二稿。'), revision: 3 }
    const records = [
      {
        bookId: 'b1',
        chapterId: 'c1',
        revision: 2,
        contentHash: 'b'.repeat(64),
        previousContentHash: 'a'.repeat(64),
        at: '2026-01-01T00:00:01.000Z',
        source: 'author' as const,
      },
      {
        bookId: 'b1',
        chapterId: 'c1',
        revision: 3,
        contentHash: 'c'.repeat(64),
        previousContentHash: 'b'.repeat(64),
        at: '2026-01-01T00:00:02.000Z',
        source: 'author' as const,
      },
    ]
    const restore = vi.fn(async (
      _bookId: string,
      _chapterId: string,
      revision: number,
      _baseRevision: number,
    ) => ({
      chapter: { ...head, revision: 4, content: '第一稿。' },
      restoredRevision: revision,
    }))
    render(<HomePage
      {...props(async () => head)}
      readChapter={async () => head}
      listRevisions={async () => records}
      restoreRevision={restore}
    />)
    await openFirstChapter()

    fireEvent.click(await screen.findByText('恢复'))
    await waitFor(() => { expect(restore).toHaveBeenCalledWith('b1', 'c1', 2, 3) })
    expect(await screen.findByDisplayValue('第一稿。')).toBeTruthy()
  })

  it.each(['resolve', 'reject'] as const)('isolates the first A reply on A → B → A (%s)', async outcome => {
    const pending = deferred<Draft[]>()
    const third = deferred<Draft[]>()
    let count = 0
    const listDrafts = vi.fn((_book: string, id: string) => {
      if (id === 'c2') return Promise.resolve([])
      return ++count === 1 ? pending.promise : third.promise
    })
    render(<HomePage {...props(async () => chapter('c1', ''))} listDrafts={listDrafts} />)
    const select = async (id: string, calls: number) => {
      const option = await screen.findByRole('option', { name: new RegExp(id) })
      fireEvent.click(option)
      await waitFor(() => { expect(listDrafts).toHaveBeenCalledTimes(calls) })
    }
    await select('第一章', 1)
    await select('第二章', 2)
    await select('第一章', 3)
    fireEvent.change(screen.getByPlaceholderText(zh.newBookPlaceholder), { target: { value: '新书' } })
    await act(async () => {
      if (outcome === 'resolve') pending.resolve([proposedDraft()])
      else pending.reject(new Error('first selection failed'))
    })
    expect(screen.queryByText('first selection failed')).toBeNull()
    expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
    expect(screen.getByRole('button', { name: zh.createBook }).hasAttribute('disabled')).toBe(true)
    await act(async () => { third.resolve([{ ...proposedDraft(), id: 'latest', content: '新候选' }]) })
    expect(await screen.findByRole('button', { name: zh.apply })).toBeTruthy()
    expect(screen.queryByText('first selection failed')).toBeNull()
  })

  it.each([1, 4])('separates two identically titled books and chapters at r%s', async revision => {
    const pending = deferred<Draft[]>()
    localStorage.setItem('magua.selectedBook', 'b1')
    const listDrafts = vi.fn((id: string) => id === 'b1' ? pending.promise : Promise.resolve([]))
    const write = vi.fn(async () => ({ ...chapter('c1', '仅第二本'), bookId: 'b2', revision: revision + 1 }))
    render(<HomePage
      {...props(write)}
      listBooks={async () => [book, { ...book, id: 'b2' }]}
      listChapters={async bookId => [{ ...meta('c1', 1), bookId, revision: bookId === 'b1' ? 1 : revision }]}
      readChapter={async bookId => ({ ...chapter('c1', bookId), bookId, revision: bookId === 'b1' ? 1 : revision })}
      listDrafts={listDrafts}
    />)
    fireEvent.click(await screen.findByRole('option', { name: /第一章/u }))
    await waitFor(() => { expect(listDrafts).toHaveBeenCalledWith('b1', 'c1') })
    fireEvent.click(screen.getAllByText('长夜')[1]!)
    await waitFor(() => { expect(localStorage.getItem('magua.selectedBook')).toBe('b2') })
    fireEvent.click(await screen.findByRole('option', { name: /第一章/u }))
    const editor = await screen.findByDisplayValue('b2')
    await act(async () => { pending.resolve([proposedDraft()]) })
    expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
    fireEvent.change(editor, { target: { value: '仅第二本' } })
    fireEvent.click(screen.getByText(zh.save))
    await waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith('b2', 'c1', '仅第二本', revision) })
  })

  it('keeps the local save ahead of an older repeated chapter read', async () => {
    const pending = deferred<Chapter>()
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '原稿')).mockReturnValueOnce(pending.promise)
    const write = vi.fn(async (_book: string, id: string, content: string, base: number) =>
      ({ ...chapter(id, content), revision: base + 1 }))
    render(<HomePage {...props(write)} readChapter={read} />)
    const editor = await openFirstChapter()
    fireEvent.click(screen.getByRole('option', { name: /第一章/u }))
    await waitFor(() => { expect(read).toHaveBeenCalledTimes(2) })
    fireEvent.change(editor, { target: { value: '迟到前写的' } })
    await act(async () => { pending.resolve(chapter('c1', '原稿')) })
    expect(write).toHaveBeenCalledExactlyOnceWith('b1', 'c1', '迟到前写的', 1)
    expect(screen.getByDisplayValue('迟到前写的')).toBeTruthy()
    fireEvent.change(editor, { target: { value: '再写' } })
    fireEvent.click(screen.getByText(zh.save))
    await waitFor(() => { expect(write).toHaveBeenLastCalledWith('b1', 'c1', '再写', 2) })
  })

  it.each(['原稿', '下一稿'])('reconciles an author write with a lost receipt before leaving with %s', async text => {
    let head = chapter('c1', '原稿')
    const write = vi.fn(async (_book: string, id: string, content: string, base: number) => {
      if (base !== head.revision) throw new Error('stale')
      head = { ...chapter(id, content), revision: base + 1 }
      if (base === 1) throw new Error('lost receipt')
      return head
    })
    const read = vi.fn(async (_book: string, id: string) => id === 'c1' ? head : chapter(id, '第二章正文'))
    render(<HomePage {...props(write)} readChapter={read} />)
    const editor = await openFirstChapter()
    fireEvent.change(editor, { target: { value: '中间稿' } })
    fireEvent.click(screen.getByText(zh.save))
    await waitFor(() => { expect(read).toHaveBeenCalledTimes(2) })
    fireEvent.change(editor, { target: { value: text } })
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    expect(await screen.findByDisplayValue('第二章正文')).toBeTruthy()
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith('b1', 'c1', text, 2)
    expect(head).toMatchObject({ content: text, revision: 3 })
  })

  it('holds an unresolved receipt even when the text equals the old baseline', async () => {
    const write = vi.fn(async (): Promise<Chapter> => { throw new Error('lost receipt') })
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '原稿')).mockRejectedValue(new Error('offline'))
    render(<HomePage {...props(write)} readChapter={read} />)
    const editor = await openFirstChapter()
    fireEvent.change(editor, { target: { value: '中间稿' } })
    fireEvent.click(screen.getByText(zh.save))
    await screen.findByRole('alert')
    fireEvent.change(editor, { target: { value: '原稿' } })
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await waitFor(() => { expect(read).toHaveBeenCalledTimes(3) })
    expect(read).toHaveBeenLastCalledWith('b1', 'c1', 'settle')
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    expect(leave.defaultPrevented).toBe(true)
    expect(write).toHaveBeenCalledOnce()
    expect(screen.getByDisplayValue('原稿')).toBeTruthy()
  })

  it.each(['success', 'lost', 'lost-list'])('requires an explicit choice for hand edits before an apply receipt (%s)', async outcome => {
    const pending = deferred<{ chapter: Chapter; draft: Draft }>()
    const draft = proposedDraft()
    const applied = { ...draft, status: 'applied' as const, appliedRevision: 2 }
    const disk = { ...chapter('c1', draft.content), revision: 2 }
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '原稿')).mockResolvedValue(disk)
    const write = vi.fn(async () => ({ ...chapter('c1', '手稿'), revision: 3 }))
    const apply = vi.fn(() => pending.promise)
    render(<HomePage {...props(write)} readChapter={read} applyDraft={apply}
      listDrafts={async () => {
        if (outcome === 'lost-list' && apply.mock.calls.length) throw new Error('offline')
        return apply.mock.calls.length ? [applied] : [draft]
      }} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(apply).toHaveBeenCalledOnce() })
    fireEvent.change(editor, { target: { value: '手稿' } })
    await act(async () => {
      if (outcome === 'success') pending.resolve({ chapter: disk, draft: applied })
      else pending.reject(new Error('lost'))
    })
    expect(editor.value).toBe('手稿')
    expect(screen.getByText(zh.saveReviewNeeded)).toBeTruthy()
    expect(screen.queryByText(zh.autosaveFailed)).toBeNull()
    expect(screen.getByRole('alert').textContent).not.toMatch(/重新打开|重开/u)
    if (outcome === 'lost-list') expect(screen.getByText(new RegExp(zh.chapterPartFailed, 'u'))).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await screen.findByRole('alert')
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: zh.saveHandVersion }))
    await waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith('b1', 'c1', '手稿', 2) })
    expect(apply).toHaveBeenCalledOnce()
  })

  it.each(['late', 'lost', 'early'] as const)('keeps the choice after editing back to the old text during apply (%s)', async outcome => {
    const draft = proposedDraft()
    const original = chapter('c1', '原稿')
    const applied = { ...draft, status: 'applied' as const, appliedRevision: 2 }
    const head = { ...original, revision: 2, content: draft.content }
    const pending = deferred<{ chapter: Chapter; draft: Draft }>()
    const apply = vi.fn(() => pending.promise)
    const read = vi.fn(async (_book: string, id: string) =>
      id === 'c2' ? chapter('c2', '第二章正文') : apply.mock.calls.length ? head : original)
    const write = vi.fn(async () => ({ ...original, revision: 3 }))
    render(<HomePage {...props(write)} readChapter={read} applyDraft={apply} listDrafts={async () => [draft]} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(apply).toHaveBeenCalledOnce() })
    fireEvent.change(editor, { target: { value: '手稿' } })
    fireEvent.change(editor, { target: { value: original.content } })
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    expect(leave.defaultPrevented).toBe(true)
    const release = async () => act(async () => {
      if (outcome === 'lost') pending.reject(new Error('lost'))
      else pending.resolve({ chapter: head, draft: applied })
    })
    if (outcome === 'early') await release()
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    expect(await screen.findByText(zh.saveReviewNeeded)).toBeTruthy()
    if (outcome !== 'early') await release()
    expect(screen.getByText(zh.saveReviewNeeded)).toBeTruthy()
    expect(editor.value).toBe(original.content)
    expect(read).not.toHaveBeenCalledWith('b1', 'c2')
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(zh.saveHandVersion))
    await waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith('b1', 'c1', original.content, 2) })
    expect(apply).toHaveBeenCalledOnce()
  })

  it.each(['again', 'away', 'failed', 'restore', 'undo', 'redo'] as const)(
    'keeps an unresolved operation through chapter re-entry (%s)', async route => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      const original = { ...chapter('c1', '原稿'), revision: 3 }
      const draft = { ...proposedDraft(), baseRevision: 3 }
      const head = { ...original, revision: 4, content: draft.content }
      const held = deferred<void>()
      let landed = false
      const request = vi.fn(async () => {
        if (route === 'failed') throw new Error('receipt lost')
        await held.promise
        landed = true
        return { chapter: head, restoredRevision: 2, draft: { ...draft, status: 'applied' as const, appliedRevision: 4 } }
      })
      const read = vi.fn(async (_book: string, id: string, mode?: 'settle') => {
        if (id === 'c2') return chapter('c2', '第二章正文')
        if (mode === 'settle' && route === 'failed' && !landed) throw new Error('disk busy')
        return mode === 'settle' && landed ? head : original
      })
      const write = vi.fn(async () => ({ ...original, revision: 5 }))
      const list = vi.fn(async () => [draft])
      render(<HomePage {...props(write)} readChapter={read} applyDraft={request} listDrafts={list}
        restoreRevision={request} undoAgentChange={request} redoAgentChanges={request}
        undoInfo={async () => ({ canUndo: route === 'undo', targetRevision: 2, currentRevision: 3, source: 'agent' as const })}
        redoInfo={async () => ({ canRedo: route === 'redo', currentRevision: 3, targetRevision: 2 })}
        listRevisions={async () => [{ bookId: 'b1', chapterId: 'c1', revision: 2, contentHash: 'b'.repeat(64),
          previousContentHash: 'a'.repeat(64), at: original.updatedAt, source: 'author' as const }]} />)
      await openFirstChapter()
      if (route === 'restore') fireEvent.click(await screen.findByText(zh.restoreRevision))
      else if (route === 'undo') fireEvent.click(await screen.findByRole('button', { name: zh.undoAgentChange }))
      else if (route === 'redo') fireEvent.click(await screen.findByRole('button', { name: /重做改动/u }))
      else {
        fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
        fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
      }
      await waitFor(() => { expect(request).toHaveBeenCalledOnce() })
      if (route === 'failed') {
        await waitFor(() => { expect(document.body.textContent).toContain(zh.draftUncertain) })
        expect(read).toHaveBeenLastCalledWith('b1', 'c1', 'settle')
        landed = true
      }
      const selectB = () => fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
      if (route === 'away') {
        selectB()
        await screen.findByDisplayValue('第二章正文')
      }
      const calls = list.mock.calls.length
      fireEvent.click(screen.getByRole('option', { name: /第一章/u }))
      await waitFor(() => { expect(list.mock.calls.length).toBeGreaterThan(calls) })
      const editor = await screen.findByDisplayValue(original.content)
      fireEvent.change(editor, { target: { value: '继续编辑' } })
      fireEvent.change(editor, { target: { value: original.content } })
      const leave = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(leave)
      expect(leave.defaultPrevented).toBe(true)
      expect(read).toHaveBeenCalledWith('b1', 'c1', 'settle')
      if (route !== 'failed') {
        await act(async () => { selectB() })
        expect(screen.queryByDisplayValue('第二章正文')).toBeNull()
        expect(write).not.toHaveBeenCalled()
        await act(async () => { held.resolve() })
      }
      selectB()
      await screen.findByText(zh.saveReviewNeeded)
      expect(screen.getByDisplayValue(original.content)).toBeTruthy()
      expect(read.mock.calls.filter(row => row[1] === 'c2')).toHaveLength(route === 'away' ? 1 : 0)
      expect(write).not.toHaveBeenCalled()
      fireEvent.click(screen.getByText(zh.saveHandVersion))
      await waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith('b1', 'c1', original.content, 4) })
      expect(request).toHaveBeenCalledOnce()
    },
  )

  it('rechecks a command after the writing panel remounts and protects typing during that check', async () => {
    const revisionOperations = new RevisionOperations()
    const original = chapter('c1', '原稿')
    const draft = proposedDraft()
    const head = { ...original, revision: 2, content: draft.content }
    const pending = deferred<{ chapter: Chapter; draft: Draft }>()
    const settle = deferred<Chapter>()
    const apply = vi.fn(() => pending.promise)
    const read = vi.fn(async (_book: string, _id: string, mode?: 'settle') => mode ? settle.promise : original)
    const write = vi.fn(async () => ({ ...original, revision: 3 }))
    const mount = () => render(<HomePage {...props(write)} revisionOperations={revisionOperations}
      readChapter={read} applyDraft={apply} listDrafts={async () => [draft]} />)
    const first = mount()
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(apply).toHaveBeenCalledOnce() })
    first.unmount()
    mount()
    const editor = await openFirstChapter()
    await waitFor(() => { expect(read).toHaveBeenLastCalledWith('b1', 'c1', 'settle') })
    fireEvent.change(editor, { target: { value: '新手稿' } })
    await act(async () => { pending.resolve({ chapter: head, draft: { ...draft, status: 'applied', appliedRevision: 2 } }) })
    expect(editor.value).toBe('新手稿')
    await act(async () => { settle.resolve(head) })
    await screen.findByText(zh.saveReviewNeeded)
    expect(editor.value).toBe('新手稿')
    expect(write).not.toHaveBeenCalled()
    expect(apply).toHaveBeenCalledOnce()
    expect(revisionOperations.baseline('D:/books', 'b1', 'c1')).toBeUndefined()
  })

  it('retains a hand reversion across a lost history restore receipt and a chapter switch', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const original = { ...chapter('c1', '原稿'), revision: 3 }
    const restored = { ...original, content: '早期稿', revision: 4 }
    const pending = deferred<{ chapter: Chapter; restoredRevision: number }>()
    const restore = vi.fn(() => pending.promise)
    const write = vi.fn(async () => ({ ...original, revision: 5 }))
    const read = vi.fn(async (_book: string, id: string) =>
      id === 'c2' ? chapter('c2', '第二章正文') : restore.mock.calls.length ? restored : original)
    render(<HomePage {...props(write)} readChapter={read} restoreRevision={restore}
      listRevisions={async () => [{ bookId: 'b1', chapterId: 'c1', revision: 2, contentHash: 'b'.repeat(64),
        previousContentHash: 'a'.repeat(64), at: original.updatedAt, source: 'author' as const }]} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByText(zh.restoreRevision))
    await waitFor(() => { expect(restore).toHaveBeenCalledOnce() })
    fireEvent.change(editor, { target: { value: '中间稿' } })
    fireEvent.change(editor, { target: { value: original.content } })
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    expect(await screen.findByText(zh.saveReviewNeeded)).toBeTruthy()
    await act(async () => { pending.reject(new Error('lost')) })
    expect(editor.value).toBe(original.content)
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(zh.loadSavedVersion))
    expect(await screen.findByDisplayValue(restored.content)).toBeTruthy()
    expect(restore).toHaveBeenCalledOnce()
    expect(write).not.toHaveBeenCalled()
  })

  it.each(['during', 'after', 'invalid'])('guards the first edit when apply verification fails (%s)', async timing => {
    const draft = proposedDraft()
    const old = chapter('c1', '原稿')
    const next = { ...old, revision: 2, content: draft.content }
    const held = deferred<Chapter>()
    const apply = vi.fn(async () => {
      if (timing === 'invalid') return {
        draft: { ...draft, status: 'applied' as const, appliedRevision: 2 },
        chapter: { ...next, id: 'c2' },
      }
      throw new Error('lost receipt')
    })
    const read = vi.fn().mockResolvedValueOnce(old).mockReturnValueOnce(held.promise).mockResolvedValue(next)
    const write = vi.fn(async () => ({ ...old, revision: 3 }))
    render(<HomePage {...props(write)} readChapter={read} applyDraft={apply} listDrafts={async () => [draft]} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(read).toHaveBeenCalledTimes(2) })
    expect(read).toHaveBeenLastCalledWith('b1', 'c1', 'settle')
    if (timing !== 'during') await act(async () => { held.reject(new Error('readback failed')) })
    fireEvent.change(editor, { target: { value: '后写的文字' } })
    fireEvent.change(editor, { target: { value: old.content } })
    const warning = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(warning)
    expect(warning.defaultPrevented).toBe(true)
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await screen.findByText(zh.saveReviewNeeded)
    if (timing === 'during') await act(async () => { held.reject(new Error('late readback failure')) })
    expect(editor.value).toBe(old.content)
    expect(read).toHaveBeenCalledTimes(3)
    expect(read).toHaveBeenLastCalledWith('b1', 'c1', 'settle')
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(zh.saveHandVersion))
    await waitFor(() => { expect(write).toHaveBeenCalledExactlyOnceWith('b1', 'c1', old.content, 2) })
    expect(apply).toHaveBeenCalledOnce()
  })

  it('offers an in-place check when an apply reply and its readback both fail during typing', async () => {
    const pending = deferred<{ chapter: Chapter; draft: Draft }>()
    const draft = proposedDraft()
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '原稿')).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ...chapter('c1', draft.content), revision: 2 })
    const write = vi.fn(async () => chapter('c1', '手稿'))
    const apply = vi.fn(() => pending.promise)
    render(<HomePage {...props(write)} readChapter={read} applyDraft={apply} listDrafts={async () => [draft]} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(apply).toHaveBeenCalledOnce() })
    fireEvent.change(editor, { target: { value: '手稿' } })
    await act(async () => { pending.reject(new Error('lost reply')) })
    expect(screen.getByRole('alert').textContent).toContain(zh.saveUnconfirmed)
    expect(screen.queryByText(zh.autosaveFailed)).toBeNull()
    fireEvent.click(screen.getByText(zh.save))
    expect(await screen.findByText(zh.saveReviewNeeded)).toBeTruthy()
    expect(editor.value).toBe('手稿')
    expect(read).toHaveBeenCalledTimes(3)
    expect(write).not.toHaveBeenCalled()
    expect(apply).toHaveBeenCalledOnce()
  })

  it('requires confirmation to drop edits after a concurrent save and then uses the recovered version', async () => {
    const disk = { ...chapter('c1', '磁盘稿'), revision: 2 }
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '旧稿')).mockResolvedValue(disk)
    const write = vi.fn().mockRejectedValueOnce(new Error('stale')).mockResolvedValue({ ...disk, revision: 3, content: '新手稿' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<HomePage {...props(write)} readChapter={read} />)
    const editor = await openFirstChapter()
    fireEvent.change(editor, { target: { value: '手稿' } })
    fireEvent.click(screen.getByText(zh.save))
    const load = await screen.findByRole('button', { name: zh.loadSavedVersion })
    expect(screen.getByRole('alert').textContent).not.toMatch(/重新打开|重开/u)
    expect(screen.queryByText(zh.autosaveFailed)).toBeNull()
    fireEvent.click(load)
    expect(editor.value).toBe('手稿')
    fireEvent.click(load)
    expect(confirm).toHaveBeenCalledTimes(2)
    await waitFor(() => { expect(editor.value).toBe('磁盘稿') })
    expect(write).toHaveBeenCalledOnce()
    fireEvent.change(editor, { target: { value: '新手稿' } })
    fireEvent.click(screen.getByText(zh.save))
    await waitFor(() => { expect(write).toHaveBeenLastCalledWith('b1', 'c1', '新手稿', 2) })
  })

  it.each(['tasks', 'history', 'drafts'])('distinguishes failed chapter data from an empty list (%s)', async part => {
    let failed = true
    const load = async (name: string) => {
      if (name === part && failed) throw new Error('failed ' + name)
    }
    render(<HomePage {...props(async () => chapter('c1', ''))}
      listDrafts={async () => { await load('drafts'); return [proposedDraft()] }}
      listRevisions={async () => { await load('history'); return [] }}
      listWritingTasks={async () => { await load('tasks'); return [] }}
    />)
    const editor = await openFirstChapter()
    const retry = await screen.findByRole('button', { name: zh.retry })
    expect(screen.queryByText(zh.noDrafts)).toBeNull()
    if (part !== 'drafts') expect(screen.getByRole('button', { name: zh.apply })).toBeTruthy()
    if (part === 'history') expect(screen.queryByText(zh.noRevisions)).toBeNull()
    failed = false
    fireEvent.change(editor, { target: { value: '重试保留手稿' } })
    fireEvent.click(retry)
    await waitFor(() => { expect(screen.queryByRole('button', { name: zh.retry })).toBeNull() })
    expect(screen.getByDisplayValue('重试保留手稿')).toBeTruthy()
    expect(screen.getByRole('button', { name: zh.apply })).toBeTruthy()
  })

  it('retains the last loaded text after an interrupted list and failed next read', async () => {
    const pending = deferred<Draft[]>()
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '原稿')).mockResolvedValueOnce(chapter('c2', '第二章正文'))
      .mockRejectedValueOnce(new Error('A unavailable'))
    const list = vi.fn(async (_book: string, id: string) => id === 'c2' ? pending.promise : [])
    render(<HomePage {...props(async () => chapter('c1', ''))} readChapter={read} listDrafts={list} />)
    await openFirstChapter()
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await waitFor(() => { expect(list).toHaveBeenCalledWith('b1', 'c2') })
    fireEvent.click(screen.getByRole('option', { name: /第一章/u }))
    await screen.findByText(/A unavailable/u)
    await act(async () => { pending.resolve([proposedDraft()]) })
    expect(screen.getByDisplayValue('第二章正文')).toBeTruthy()
    expect(screen.getByRole('option', { name: /第二章/u }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
  })

  it('keeps newer input when an older save response arrives', async () => {
    const saving = deferred<Chapter>()
    const write = vi.fn(() => saving.promise)
    render(<HomePage {...props(write)} />)
    const editor = await openFirstChapter()

    fireEvent.change(editor, { target: { value: '第一版。' } })
    fireEvent.click(screen.getByText('保存本章'))
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
    fireEvent.change(editor, { target: { value: '第二版。' } })

    saving.resolve(chapter('c1', '第一版。'))
    await waitFor(() => { expect((editor as HTMLTextAreaElement).value).toBe('第二版。') })
    expect(screen.getByText('有未保存修改')).toBeTruthy()
  })

  it('saves before switching chapters and aborts the switch on failure', async () => {
    const write = vi.fn(async () => chapter('c1', '第一版。'))
    render(<HomePage {...props(write)} />)
    const editor = await openFirstChapter()

    fireEvent.change(editor, { target: { value: '第一版。' } })
    fireEvent.click(screen.getByText('第二章'))
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })

    write.mockRejectedValueOnce(new Error('磁盘已满'))
    fireEvent.change(editor, { target: { value: '未保存。' } })
    fireEvent.click(screen.getAllByText('第二章')[0] as HTMLElement)
    await screen.findByText(/磁盘已满/)
    expect((editor as HTMLTextAreaElement).value).toBe('未保存。')
    expect(screen.getAllByText('第二章').length).toBeGreaterThan(0)
  })

  it('does not autosave when disabled, but still saves before switching', async () => {
    localStorage.setItem('magua.autosave', '0')
    const write = vi.fn(async () => chapter('c1', '第一版。'))
    render(<HomePage {...props(write)} />)
    const editor = await openFirstChapter()

    fireEvent.change(editor, { target: { value: '第一版。' } })
    await new Promise(resolve => setTimeout(resolve, 2000))
    expect(write).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('第二章'))
    await waitFor(() => { expect(write).toHaveBeenCalledTimes(1) })
  })

  it('shows the chapter summary in the pre-writing brief', async () => {
    const summary: Material = {
      id: 'm1',
      title: '第一章 摘要',
      body: '本章摘要正文',
      bookId: 'b1',
      kind: 'memory',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    render(<HomePage {...props(async () => chapter('c1', ''), [summary])} />)
    await openFirstChapter()
    expect(await screen.findByText('本章摘要正文')).toBeTruthy()
  })

  it('edits and saves a per-chapter focus batch in a dialog', async () => {
    const save = vi.fn(async (
      _bookId: string,
      input: { entries: Array<{ chapterId: string; focus: string }> },
    ) => ({ chapterIds: input.entries.map(entry => entry.chapterId) }))
    const overrides = vi.fn(async () => ({
      materialIds: [],
      canonIds: [],
      includeMaterialIds: [],
      includeCanonIds: [],
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      getContextOverrides={overrides}
      setContextFocusEntries={save}
    />)
    await openFirstChapter()

    fireEvent.click(await screen.findByText('逐章设置'))
    const dialog = await screen.findByRole('dialog')
    expect(document.querySelectorAll('[inert]').length).toBeGreaterThan(0)
    fireEvent.change(within(dialog).getByLabelText('第一章'), { target: { value: '主:唐三' } })
    fireEvent.change(within(dialog).getByLabelText('第二章'), { target: { value: '次:小舞' } })
    fireEvent.click(within(dialog).getByText('保存逐章焦点'))

    await waitFor(() => { expect(save).toHaveBeenCalledTimes(1) })
    expect(save.mock.calls[0]?.[1]).toEqual({
      entries: [
        { chapterId: 'c1', focus: '主:唐三' },
        { chapterId: 'c2', focus: '次:小舞' },
      ],
    })
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(document.querySelectorAll('[inert]').length).toBe(0)
  })

  it('confirms before deleting the selected chapter', async () => {
    const remove = vi.fn(async () => true)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<HomePage {...props(async () => chapter('c1', '正文'))} deleteChapter={remove} />)
    await openFirstChapter()

    fireEvent.click(screen.getByRole('button', { name: '删除章节' }))

    await waitFor(() => { expect(remove).toHaveBeenCalledWith('b1', 'c1', { keepTrash: 10, maxTrashAgeDays: 0 }) })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('删除这一章？'))
  })

  it('passes the configured trash retention when deleting', async () => {
    localStorage.setItem('magua.trashKeep', '3')
    const remove = vi.fn(async () => true)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<HomePage {...props(async () => chapter('c1', '正文'))} deleteChapter={remove} />)
    await openFirstChapter()

    fireEvent.click(screen.getByRole('button', { name: '删除章节' }))

    await waitFor(() => { expect(remove).toHaveBeenCalledWith('b1', 'c1', { keepTrash: 3, maxTrashAgeDays: 0 }) })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('删除这一章？'))
    localStorage.removeItem('magua.trashKeep')
  })
  it('restores a deleted chapter from the trash list', async () => {
    const item = {
      version: 1 as const,
      bookId: 'b1',
      chapterId: 'c2',
      title: '第二章',
      order: 2,
      wordCount: 10,
      revision: 3,
      deletedAt: '2026-01-01T00:00:00.000Z',
    }
    let trashed = [item]
    const listTrash = vi.fn(async () => trashed)
    const restore = vi.fn(async (_bookId: string, chapterId: string) => {
      trashed = []
      return { ...chapter(chapterId, '恢复的正文'), revision: 4 }
    })
    render(<HomePage
      {...props(async () => chapter('c2', '恢复的正文'))}
      listChapterTrash={listTrash}
      readChapterTrash={async () => chapter('c2', '回收站预览正文')}
      restoreChapter={restore}
      readChapter={async (_bookId: string, chapterId: string) => chapter(chapterId, '恢复的正文')}
    />)
    expect(await screen.findByText('最近删除 (1)')).toBeTruthy()
    expect(await screen.findByText('自动保留最近 10 条，更早的会被清理')).toBeTruthy()

    fireEvent.click(await screen.findByText('预览'))
    expect(await screen.findByText('回收站预览正文')).toBeTruthy()
    fireEvent.click(await screen.findByText('收起预览'))
    await waitFor(() => { expect(screen.queryByText('回收站预览正文')).toBeNull() })

    fireEvent.click(await screen.findByText('恢复'))
    await waitFor(() => { expect(restore).toHaveBeenCalledWith('b1', 'c2') })
    expect(await screen.findByDisplayValue('恢复的正文')).toBeTruthy()
  })

  it('shows the trash age limit and each entry expiry', async () => {
    localStorage.setItem('magua.trashMaxAge', '7')
    const item = {
      version: 1 as const,
      bookId: 'b1',
      chapterId: 'c2',
      title: '第二章',
      order: 2,
      wordCount: 10,
      revision: 3,
      deletedAt: '2026-01-01T12:00:00',
    }
    render(<HomePage
      {...props(async () => chapter('c2', '正文'))}
      listChapterTrash={async () => [item]}
    />)

    expect(await screen.findByText('按 7 天过期')).toBeTruthy()
    expect(await screen.findByText('保留至 2026-01-08')).toBeTruthy()
    localStorage.removeItem('magua.trashMaxAge')
  })

  it('hides expiry hints when the age limit is disabled', async () => {
    const item = {
      version: 1 as const,
      bookId: 'b1',
      chapterId: 'c2',
      title: '第二章',
      order: 2,
      wordCount: 10,
      revision: 3,
      deletedAt: '2026-01-01T12:00:00',
    }
    render(<HomePage
      {...props(async () => chapter('c2', '正文'))}
      listChapterTrash={async () => [item]}
    />)

    expect(await screen.findByText('自动保留最近 10 条，更早的会被清理')).toBeTruthy()
    expect(screen.queryByText(/保留至/)).toBeNull()
    expect(screen.queryByText(/天过期/)).toBeNull()
  })

  it('purges a trashed chapter after confirmation', async () => {
    const item = {
      version: 1 as const,
      bookId: 'b1',
      chapterId: 'c2',
      title: '第二章',
      order: 2,
      wordCount: 10,
      revision: 3,
      deletedAt: '2026-01-01T00:00:00.000Z',
    }
    const purge = vi.fn(async () => true)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapterTrash={async () => [item]}
      purgeChapter={purge}
    />)
    expect(await screen.findByText('最近删除 (1)')).toBeTruthy()

    fireEvent.click(await screen.findByText('永久删除'))
    await waitFor(() => { expect(purge).toHaveBeenCalledWith('b1', 'c2') })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('永久删除这一章'))
  })

  it('empties the whole trash after confirmation', async () => {
    const item = {
      version: 1 as const,
      bookId: 'b1',
      chapterId: 'c2',
      title: '第二章',
      order: 2,
      wordCount: 10,
      revision: 3,
      deletedAt: '2026-01-01T00:00:00.000Z',
    }
    let trashed = [item]
    const listTrash = vi.fn(async () => trashed)
    const purgeAll = vi.fn(async () => {
      trashed = []
      return 1
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapterTrash={listTrash}
      purgeChapterTrash={purgeAll}
    />)
    expect(await screen.findByText('最近删除 (1)')).toBeTruthy()

    fireEvent.click(await screen.findByText('清空回收站'))

    await waitFor(() => { expect(purgeAll).toHaveBeenCalledWith('b1') })
    await waitFor(() => { expect(screen.queryByText('最近删除 (1)')).toBeNull() })
    expect(await screen.findByText('最近删除 (0)')).toBeTruthy()
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('永久删除回收站'))
  })

  it('restores every trashed chapter', async () => {
    const item = {
      version: 1 as const,
      bookId: 'b1',
      chapterId: 'c2',
      title: '第二章',
      order: 2,
      wordCount: 10,
      revision: 3,
      deletedAt: '2026-01-01T00:00:00.000Z',
    }
    let trashed = [item]
    const listTrash = vi.fn(async () => trashed)
    const restoreAll = vi.fn(async () => {
      trashed = []
      return 1
    })
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapterTrash={listTrash}
      restoreChapterTrash={restoreAll}
    />)
    expect(await screen.findByText('最近删除 (1)')).toBeTruthy()

    fireEvent.click(await screen.findByText('全部恢复'))

    await waitFor(() => { expect(restoreAll).toHaveBeenCalledWith('b1') })
    expect(await screen.findByText('最近删除 (0)')).toBeTruthy()
  })

  it('moves the selected chapter down with the neighbour', async () => {
    const move = vi.fn(async (_bookId: string, chapterId: string, _offset: number) => chapter(chapterId, ''))
    render(<HomePage {...props(async () => chapter('c1', '正文'))} moveChapter={move} />)
    await openFirstChapter()

    expect((screen.getByRole('button', { name: '上移' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '下移' }))

    await waitFor(() => { expect(move).toHaveBeenCalledWith('b1', 'c1', 1) })
  })

  it('renames once at the first enabled click even after a slow chapter load', async () => {
    const parts = deferred<Draft[]>()
    const renameDone = deferred<Chapter>()
    const rename = vi.fn(() => renameDone.promise)
    const write = vi.fn()
    render(<HomePage {...props(write)} listDrafts={async () => parts.promise} renameChapter={rename} />)
    await openFirstChapter()
    const button = screen.getByRole('button', { name: zh.renameChapter })
    expect(button.hasAttribute('disabled')).toBe(true)
    await act(async () => { parts.resolve([]) })
    expect(button.hasAttribute('disabled')).toBe(false)
    fireEvent.click(button)
    fireEvent.change(screen.getByLabelText(zh.renameChapter), { target: { value: '改后标题' } })
    fireEvent.click(screen.getByRole('button', { name: zh.renameChapterSave }))
    expect(rename).toHaveBeenCalledExactlyOnceWith('b1', 'c1', '改后标题')
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await screen.findByRole('heading', { name: '第二章' })
    await act(async () => { renameDone.resolve({ ...chapter('c1', ''), title: '改后标题' }) })
    expect(screen.getByRole('heading', { name: '第二章' })).toBeTruthy()
    expect(write).not.toHaveBeenCalled()
  })

  it('renames the selected chapter without saving prose', async () => {
    const rename = vi.fn(async (_bookId: string, _chapterId: string, title: string) => ({
      ...chapter('c1', '当前正文'),
      title,
    }))
    render(<HomePage {...props(async () => chapter('c1', '当前正文'))} renameChapter={rename} />)
    await openFirstChapter()

    fireEvent.click(screen.getByRole('button', { name: '改名' }))
    const input = screen.getByLabelText('改名')
    fireEvent.change(input, { target: { value: '新标题' } })
    fireEvent.click(screen.getByRole('button', { name: '保存标题' }))

    await waitFor(() => { expect(rename).toHaveBeenCalledWith('b1', 'c1', '新标题') })
    expect(await screen.findByRole('heading', { name: '新标题' })).toBeTruthy()
  })

  it('runs the first filtered command with Alt+1', async () => {
    render(<HomePage {...props(async () => chapter('c1', '第一稿'))} />)
    await openFirstChapter()

    fireEvent.click(screen.getByRole('button', { name: '命令面板' }))
    const input = await screen.findByPlaceholderText('输入命令或动作…')
    fireEvent.change(input, { target: { value: '保存' } })
    fireEvent.keyDown(input, { key: '1', altKey: true })

    await waitFor(() => { expect(screen.queryByPlaceholderText('输入命令或动作…')).toBeNull() })
  })

  it('loads per-chapter focus from the start of the volume', async () => {
    const chapters = [meta('c1', 1, '第一卷'), meta('c2', 2, '第一卷'), meta('c3', 3, '第一卷')]
    const threeChapterBook: Book = { ...book, chapterIds: ['c1', 'c2', 'c3'], chapterCount: 3 }
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listBooks={async () => [threeChapterBook]}
      listChapters={async () => chapters}
      readChapter={async (_bookId: string, chapterId: string) => chapter(chapterId, '')}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('第三章'))
    fireEvent.click(await screen.findByText('逐章设置'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: '从卷首' }))

    expect(await within(dialog).findByLabelText('第一章')).toBeTruthy()
    expect(within(dialog).getByLabelText('第二章')).toBeTruthy()
    expect(within(dialog).getByLabelText('第三章')).toBeTruthy()
  })

  it('focuses the first focus field and traps Tab inside the per-chapter dialog', async () => {
    render(<HomePage {...props(async () => chapter('c1', ''))} />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('逐章设置'))
    const dialog = await screen.findByRole('dialog')
    const firstInput = await within(dialog).findByLabelText('第一章')
    await waitFor(() => { expect(document.activeElement).toBe(firstInput) })

    const firstButton = within(dialog).getByRole('button', { name: '按章数' })
    const lastInput = within(dialog).getByLabelText('第二章')
    lastInput.focus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(firstButton)

    firstButton.focus()
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastInput)
  })

  it('keeps unsaved focus edits when Escape is declined, then restores the trigger on close', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<HomePage {...props(async () => chapter('c1', ''))} />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('逐章设置'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(await within(dialog).findByLabelText('第一章'), { target: { value: '主:唐三' } })

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(confirm).toHaveBeenCalledWith('有未保存的焦点修改，确定放弃吗？')
    expect(screen.getByRole('dialog')).toBeTruthy()

    confirm.mockReturnValue(true)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '逐章设置' }))
  })

  it('confirms before reloading a different scope with unsaved focus edits', async () => {
    const chapters = [meta('c1', 1, '第一卷'), meta('c2', 2, '第一卷'), meta('c3', 3, '第一卷')]
    const threeChapterBook: Book = { ...book, chapterIds: ['c1', 'c2', 'c3'], chapterCount: 3 }
    const overrides = vi.fn(async () => ({
      materialIds: [],
      canonIds: [],
      includeMaterialIds: [],
      includeCanonIds: [],
    }))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      getContextOverrides={overrides}
      listBooks={async () => [threeChapterBook]}
      listChapters={async () => chapters}
      readChapter={async (_bookId: string, chapterId: string) => chapter(chapterId, '')}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('逐章设置'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(await within(dialog).findByLabelText('第一章'), { target: { value: '主:小舞' } })
    const loadedCalls = overrides.mock.calls.length

    fireEvent.click(within(dialog).getByRole('button', { name: '本卷' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(overrides).toHaveBeenCalledTimes(loadedCalls)

    confirm.mockReturnValue(true)
    fireEvent.click(within(dialog).getByRole('button', { name: '本卷' }))
    await waitFor(() => { expect(overrides).toHaveBeenCalledTimes(loadedCalls + 3) })
    expect(await within(dialog).findByLabelText('第一章')).toBeTruthy()
    expect(within(dialog).getByLabelText('第二章')).toBeTruthy()
  })

  it('exports whole-book canon results as markdown', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:canon')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const check = vi.fn(async () => ({
      issues: [
        {
          kind: 'state-conflict' as const,
          severity: 'warning' as const,
          message: '第二章状态相反',
          evidence: '断桩已经死了',
          chapterId: 'c2',
          chapterTitle: '第二章',
          chapterOrder: 2,
        },
        {
          kind: 'empty-detail' as const,
          severity: 'info' as const,
          message: '无名没有说明',
        },
      ],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
      checkedChapters: 2,
      fullBook: true,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('全书检查'))
    expect(await screen.findByText('第二章状态相反')).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: '导出结果' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const markdown = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    expect(markdown).toContain('# 长夜 · canon 检查结果')
    expect(markdown).toContain('## 第二章')
    expect(markdown).toContain('第二章状态相反')
    expect(markdown).toContain('无名没有说明')
    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/-canon-.*\.md$/u)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:canon')
  })

  it('prefetches the next body-search page near the end', async () => {
    const pageOne = Array.from({ length: 10 }, (_, index) => ({
      chapterId: 'c1',
      chapterTitle: '第一章',
      order: 1,
      offset: index,
      snippet: `命中${index}`,
    }))
    const pageTwo = Array.from({ length: 10 }, (_, index) => ({
      chapterId: 'c1',
      chapterTitle: '第一章',
      order: 1,
      offset: 10 + index,
      snippet: `命中${10 + index}`,
    }))
    const searchBook = vi.fn(async (
      _bookId: string,
      _query: string,
      _limit: number,
      offset: number,
    ) => offset === 0
      ? { query: '唐三', hits: pageOne, total: 20, truncated: true }
      : { query: '唐三', hits: pageTwo, total: 20, truncated: false })
    render(<HomePage {...props(async () => chapter('c1', ''))} searchBook={searchBook} />)
    await openFirstChapter()
    fireEvent.change(screen.getByLabelText('搜索章节名/分集'), { target: { value: '唐三' } })
    fireEvent.click(await screen.findByText('搜正文'))
    fireEvent.click(await screen.findByText('打开首处'))

    await waitFor(() => { expect(searchBook).toHaveBeenCalledWith('b1', '唐三', 50, 10) })
    fireEvent.click(await screen.findByRole('button', { name: '下一处' }))
    expect(await screen.findByText('命中 2/20')).toBeTruthy()
  })

  it('exports single-chapter canon results as markdown', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:single')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const check = vi.fn(async () => ({
      issues: [{
        kind: 'state-conflict' as const,
        severity: 'warning' as const,
        message: '本章断桩已经死了',
        evidence: '断桩已经死了',
      }],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: '检查' }))
    expect(await screen.findByText('本章断桩已经死了')).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: '导出结果' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const markdown = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    expect(markdown).toContain('# 长夜 · 第一章 · canon 检查结果')
    expect(markdown).toContain('## 第一章')
    expect(markdown).toContain('本章断桩已经死了')
    expect(markdown).toContain('证据: 断桩已经死了')
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/^长夜-第一章-canon-.*\.md$/u)
  })

  it('exports single-chapter canon results as versioned json', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:single-json')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const check = vi.fn(async () => ({
      issues: [{
        kind: 'state-conflict' as const,
        severity: 'warning' as const,
        message: '本章断桩已经死了',
        evidence: '断桩已经死了',
      }],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: '检查' }))
    expect(await screen.findByText('本章断桩已经死了')).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: '导出 JSON' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    const payload = JSON.parse(text) as {
      schemaVersion: number
      generator: { name: string; version: string }
      scope: string
      bookId: string
      chapterId: string
      chapterTitle: string
      issueCount: number
      total: number
      issues: Array<{ message: string }>
    }
    expect(payload.schemaVersion).toBe(1)
    expect(payload.generator).toEqual({ name: 'magua', version: '2.0.0-alpha.6' })
    expect(payload.scope).toBe('chapter')
    expect(payload.bookId).toBe('b1')
    expect(payload.chapterId).toBe('c1')
    expect(payload.chapterTitle).toBe('第一章')
    expect(payload.issueCount).toBe(1)
    expect(payload.total).toBe(1)
    expect(payload.issues[0]?.message).toBe('本章断桩已经死了')
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/^长夜-第一章-canon-.*\.json$/u)
  })

  it('supports keyboard chapter navigation and exposes the list size', async () => {
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage {...props(async () => chapter('c1', ''))} readChapter={readChapter} />)
    await openFirstChapter()

    const list = screen.getByRole('listbox')
    expect(list.getAttribute('aria-label')).toBe('章节 2')
    expect(screen.getByRole('option', { name: /第一章/u }).getAttribute('aria-setsize')).toBe('2')

    fireEvent.keyDown(list, { key: 'End' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
    expect(screen.getByRole('option', { name: /第二章/u }).getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(list, { key: 'Home' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c1') })
    expect(screen.getByRole('option', { name: /第一章/u }).getAttribute('aria-selected')).toBe('true')
  })

  it('uses measured chapter row heights for the virtual list', async () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const height = this.dataset.chapterId === undefined ? 0 : 74
      return {
        height,
        width: 240,
        top: 0,
        left: 0,
        right: 240,
        bottom: height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect
    })
    render(<HomePage {...props(async () => chapter('c1', ''))} />)
    await openFirstChapter()

    const option = await screen.findByRole('option', { name: /第一章/u })
    await waitFor(() => { expect(option.parentElement?.style.height).toBe('74px') })
    rect.mockRestore()
  })

  it('keeps keyboard focus after selecting a virtualized chapter', async () => {
    const many = Array.from({ length: 100 }, (_, index) => meta(`c${String(index + 1)}`, index + 1))
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => many}
      readChapter={readChapter}
    />)
    await openFirstChapter()

    const list = screen.getByRole('listbox')
    fireEvent.keyDown(list, { key: 'End' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c100') })
    expect(document.activeElement).toBe(list)

    fireEvent.keyDown(list, { key: 'Home' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c1') })
  })

  it('types a chapter number to jump within the chapter list', async () => {
    const three = [meta('c1', 1), meta('c2', 2), meta('c3', 3)]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => three}
      readChapter={readChapter}
    />)
    await openFirstChapter()

    const list = screen.getByRole('listbox')
    fireEvent.keyDown(list, { key: '三' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c3') })

    fireEvent.keyDown(list, { key: 'Escape' })
    fireEvent.keyDown(list, { key: '二' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
  })

  it('types pinyin initials or full pinyin to jump', async () => {
    const three = [meta('c1', 1), meta('c2', 2), meta('c3', 3)]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => three}
      readChapter={readChapter}
    />)
    await openFirstChapter()

    const list = screen.getByRole('listbox')
    for (const key of ['d', 'i', 'y']) fireEvent.keyDown(list, { key })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c1') })
    expect(document.activeElement).toBe(list)
  })

  it('jumps by fuzzy pinyin and by pinyin with tone numbers', async () => {
    const three = [
      { ...meta('c1', 1), title: '第一章 开始' },
      { ...meta('c2', 2), title: '第二章 章三' },
      { ...meta('c3', 3), title: '第三章 下河' },
    ]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => three}
      readChapter={readChapter}
    />)
    fireEvent.click(await screen.findByText('长夜'))
    fireEvent.click(await screen.findByRole('option', { name: /第一章 开始/u }))
    await screen.findByPlaceholderText('这一章还是空的。写第一句，或者让 Magua 提议一份候选稿。')

    const list = screen.getByRole('listbox')
    for (const key of ['z', 'a', 'n', 'g', 's', 'a', 'n']) fireEvent.keyDown(list, { key })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })

    fireEvent.keyDown(list, { key: 'Escape' })
    for (const key of ['d', 'i', '4', 'y', 'i', '1', 'z', 'h', 'a', 'n', 'g', '1']) {
      fireEvent.keyDown(list, { key })
    }
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c1') })
  })

  it('ignores keys during IME composition and uses the final text', async () => {
    const three = [meta('c1', 1), meta('c2', 2), meta('c3', 3)]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => three}
      readChapter={readChapter}
    />)
    await openFirstChapter()

    const list = screen.getByRole('listbox')
    const callsBefore = readChapter.mock.calls.length
    fireEvent.compositionStart(list)
    fireEvent.keyDown(list, { key: '第' })
    expect(readChapter.mock.calls.length).toBe(callsBefore)

    fireEvent.compositionEnd(list, { data: '第二章' })
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
  })

  it('applies focus from the current chapter to the book end', async () => {
    const three = [meta('c1', 1), meta('c2', 2), meta('c3', 3)]
    const range = vi.fn(async () => ({ chapterIds: ['c1', 'c2', 'c3'] }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => three}
      setContextFocusRange={range}
    />)
    await openFirstChapter()

    fireEvent.change(screen.getByPlaceholderText('多个用逗号分隔；主/次用 主:唐三，次:小舞'), {
      target: { value: '主:陈默' },
    })
    fireEvent.click(screen.getByRole('button', { name: '到书末' }))
    await waitFor(() => {
      expect(range).toHaveBeenCalledWith('b1', 'c1', { focus: '主:陈默', throughChapterId: 'c3' })
    })
  })

  it('jumps to the first chapter of a volume', async () => {
    const three = [
      { ...meta('c1', 1), title: '第一章', volume: '第一卷 风起' },
      { ...meta('c2', 2), title: '第二章', volume: '第一卷 风起' },
      { ...meta('c3', 3), title: '第三章', volume: '第二卷 云涌' },
    ]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => three}
      readChapter={readChapter}
    />)
    await openFirstChapter()

    fireEvent.change(screen.getByLabelText('章节或卷（如 12、十二、第三卷）'), { target: { value: '第二卷' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c3') })
  })

  it('jumps by an author chapter number written in Chinese numerals', async () => {
    const two = [meta('c1', 1), { ...meta('c2', 2), title: '第一百章 中段' }]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => two}
      readChapter={readChapter}
    />)
    await openFirstChapter()

    fireEvent.change(screen.getByLabelText('章节或卷（如 12、十二、第三卷）'), { target: { value: '第一百章' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
  })

  it('falls back to book order when no title carries the chapter number', async () => {
    const two = [{ ...meta('c1', 1), title: '引子' }, { ...meta('c2', 2), title: '第一章 开始' }]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => two}
      readChapter={readChapter}
    />)
    fireEvent.click(await screen.findByText('长夜'))
    fireEvent.click(await screen.findByText('引子'))
    await screen.findByPlaceholderText('这一章还是空的。写第一句，或者让 Magua 提议一份候选稿。')

    fireEvent.change(screen.getByLabelText('章节或卷（如 12、十二、第三卷）'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
    expect(await screen.findByText('按书目顺序定位（该章标题未写章号）')).toBeTruthy()
  })

  it('reports a missing chapter when the number is beyond the book', async () => {
    const two = [{ ...meta('c1', 1), title: '引子' }, { ...meta('c2', 2), title: '第一章 开始' }]
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listChapters={async () => two}
      readChapter={readChapter}
    />)
    fireEvent.click(await screen.findByText('长夜'))
    fireEvent.click(await screen.findByText('引子'))
    await screen.findByPlaceholderText('这一章还是空的。写第一句，或者让 Magua 提议一份候选稿。')

    fireEvent.change(screen.getByLabelText('章节或卷（如 12、十二、第三卷）'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('没有找到这个章节号或卷号')
    expect(readChapter).toHaveBeenCalledTimes(1)
  })

  it('explains why the whole-book canon check is unavailable', async () => {
    render(<HomePage {...props(async () => chapter('c1', ''))} />)
    await openFirstChapter()

    expect(screen.getByText('无 canon 条目，无法全书检查')).toBeTruthy()
    expect((screen.getByRole('button', { name: '全书检查' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('runs plugin commands from the palette with a plugin badge', async () => {
    const run = vi.fn()
    const dispose = registerPluginPaletteCommand({
      id: 'test-open-settings',
      label: () => '打开测试设置',
      keywords: ['settings', 'ceshi'],
      run,
    })
    try {
      render(<HomePage {...props(async () => chapter('c1', ''))} />)
      await openFirstChapter()

      fireEvent.click(screen.getByRole('button', { name: '命令面板' }))
      const input = await screen.findByPlaceholderText('输入命令或动作…')
      fireEvent.change(input, { target: { value: '打开测试' } })

      const item = await screen.findByRole('button', { name: /打开测试设置/u })
      expect(screen.getAllByText('插件').length).toBeGreaterThan(0)
      fireEvent.click(item)
      await waitFor(() => { expect(run).toHaveBeenCalledTimes(1) })
    } finally {
      dispose()
    }
  })

  it('passes the configured trash age limit when deleting a chapter', async () => {
    localStorage.setItem('magua.trashMaxAge', '7')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const remove = vi.fn(async () => true)
    render(<HomePage {...props(async () => chapter('c1', '正文'))} deleteChapter={remove} />)
    await openFirstChapter()

    fireEvent.click(screen.getByRole('button', { name: '删除章节' }))

    await waitFor(() => { expect(remove).toHaveBeenCalledWith('b1', 'c1', { keepTrash: 10, maxTrashAgeDays: 7 }) })
    expect(confirm).toHaveBeenCalled()
  })

  it('saves the selected paragraph as a focus excerpt', async () => {
    const save = vi.fn(async (_bookId: string, _chapterId: string, input: { focusExcerpt?: string }) => ({
      materialIds: [],
      canonIds: [],
      includeMaterialIds: [],
      includeCanonIds: [],
      ...(input.focusExcerpt === undefined || input.focusExcerpt === '' ? {} : { focusExcerpt: input.focusExcerpt }),
    }))
    render(<HomePage
      {...props(async () => chapter('c1', '甲乙丙丁戊'))}
      setContextOverrides={save as never}
    />)
    const editor = await openFirstChapter()
    fireEvent.change(editor, { target: { value: '甲乙丙丁戊' } })
    editor.setSelectionRange(1, 3)

    fireEvent.click(screen.getByRole('button', { name: '用选中段作为摘录' }))

    await waitFor(() => { expect(save).toHaveBeenCalledWith('b1', 'c1', { focusExcerpt: '乙丙' }) })
    expect(await screen.findByText('乙丙')).toBeTruthy()
  })

  it('asks for a selection before saving a focus excerpt', async () => {
    const save = vi.fn()
    render(<HomePage
      {...props(async () => chapter('c1', '甲乙丙丁戊'))}
      setContextOverrides={save as never}
    />)
    await openFirstChapter()

    fireEvent.click(screen.getByRole('button', { name: '用选中段作为摘录' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('先在正文里选中一段文字')
    expect(save).not.toHaveBeenCalled()
  })

  it('exports whole-book canon results as json', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:canon-json')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const check = vi.fn(async () => ({
      issues: [
        {
          kind: 'state-conflict' as const,
          severity: 'warning' as const,
          message: '第二章状态相反',
          evidence: '断桩已经死了',
          chapterId: 'c2',
          chapterTitle: '第二章',
          chapterOrder: 2,
        },
        {
          kind: 'empty-detail' as const,
          severity: 'info' as const,
          message: '无名没有说明',
        },
      ],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
      checkedChapters: 2,
      fullBook: true,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('全书检查'))
    expect(await screen.findByText('第二章状态相反')).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: '导出 JSON' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    const payload = JSON.parse(text) as {
      schemaVersion: number
      generator: { name: string; version: string }
      generatedAt: string
      scope: string
      fullBook: boolean
      checkedChapters: number
      issueCount: number
      total: number
      chapterId?: string
      filters: { severity: string; kind: string }
      issues: Array<{ message: string; chapterTitle?: string }>
    }
    expect(payload.schemaVersion).toBe(1)
    expect(payload.generator).toEqual({ name: 'magua', version: '2.0.0-alpha.6' })
    expect(payload.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
    expect(payload.scope).toBe('book')
    expect('chapterId' in payload).toBe(false)
    expect(payload.fullBook).toBe(true)
    expect(payload.checkedChapters).toBe(2)
    expect(payload.issueCount).toBe(2)
    expect(payload.total).toBe(2)
    expect(payload.filters).toEqual({ severity: 'all', kind: 'all' })
    expect(payload.issues[0]?.message).toBe('第二章状态相反')
    expect(payload.issues[0]?.chapterTitle).toBe('第二章')
    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/-canon-.*\.json$/u)
  })

  it('keeps whole-book canon check history and restores an older result', async () => {
    localStorage.removeItem('magua.canon.history')
    const first = {
      issues: [
        {
          kind: 'state-conflict' as const,
          severity: 'warning' as const,
          message: '旧问题一',
          chapterId: 'c2',
          chapterTitle: '第二章',
          chapterOrder: 2,
        },
        { kind: 'empty-detail' as const, severity: 'info' as const, message: '旧问题二' },
      ],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:01.000Z',
      checkedChapters: 2,
      fullBook: true,
    }
    const second = {
      issues: [{
        kind: 'state-conflict' as const,
        severity: 'warning' as const,
        message: '新问题',
        chapterId: 'c1',
        chapterTitle: '第一章',
        chapterOrder: 1,
      }],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:02.000Z',
      checkedChapters: 2,
      fullBook: true,
    }
    const check = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('全书检查'))
    expect(await screen.findByText('旧问题一')).toBeTruthy()
    expect(await screen.findByRole('button', { name: /历史 1/u })).toBeTruthy()

    fireEvent.click(screen.getByText('全书检查'))
    expect(await screen.findByText('新问题')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: /历史 2/u }))
    fireEvent.click(await screen.findByRole('button', { name: /问题 2/u }))

    expect(await screen.findByText('旧问题一')).toBeTruthy()
    expect(screen.getByText(/历史结果/u)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '返回最新' }))
    expect(await screen.findByText('新问题')).toBeTruthy()
    expect(screen.queryByText(/历史结果/u)).toBeNull()
  })

  it('exports loaded body search hits as json', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:search-json')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const searchBook = vi.fn(async (
      _bookId: string,
      _query: string,
      _limit: number,
      _offset: number,
    ) => ({
      query: '唐三',
      hits: [
        { chapterId: 'c1', chapterTitle: '第一章', order: 1, offset: 0, snippet: '唐三甲' },
        { chapterId: 'c1', chapterTitle: '第一章', order: 1, offset: 2, snippet: '唐三乙' },
      ],
      total: 2,
      truncated: false,
    }))
    render(<HomePage {...props(async () => chapter('c1', ''))} searchBook={searchBook} />)
    await openFirstChapter()
    fireEvent.change(screen.getByLabelText('搜索章节名/分集'), { target: { value: '唐三' } })
    fireEvent.click(await screen.findByText('搜正文'))
    await screen.findByText('打开首处')

    fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    const payload = JSON.parse(text) as {
      bookTitle: string
      query: string
      total: number
      loaded: number
      truncated: boolean
      hits: Array<{ snippet: string; offset: number }>
    }
    expect(payload.bookTitle).toBe('长夜')
    expect(payload.query).toBe('唐三')
    expect(payload.total).toBe(2)
    expect(payload.loaded).toBe(2)
    expect(payload.truncated).toBe(false)
    expect(payload.hits[0]?.snippet).toBe('唐三甲')
    expect(payload.hits[1]?.offset).toBe(2)
    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/^长夜-search-唐三-.*\.json$/u)
  })

  it('exports loaded body search hits as markdown', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:search-markdown')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const searchBook = vi.fn(async (
      _bookId: string,
      _query: string,
      _limit: number,
      _offset: number,
    ) => ({
      query: '唐三',
      hits: [
        { chapterId: 'c1', chapterTitle: '第一章', order: 1, offset: 0, snippet: '唐三甲' },
        { chapterId: 'c1', chapterTitle: '第一章', order: 1, offset: 2, snippet: '唐三乙' },
      ],
      total: 2,
      truncated: false,
    }))
    render(<HomePage {...props(async () => chapter('c1', ''))} searchBook={searchBook} />)
    await openFirstChapter()
    fireEvent.change(screen.getByLabelText('搜索章节名/分集'), { target: { value: '唐三' } })
    fireEvent.click(await screen.findByText('搜正文'))
    await screen.findByText('打开首处')

    fireEvent.click(screen.getByRole('button', { name: '导出 Markdown' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    expect(text).toContain('# 长夜 · 正文搜索命中')
    expect(text).toContain('- 搜索词: 唐三')
    expect(text).toContain('- 命中总数: 2 处')
    expect(text).toContain('- 已导出: 2 处')
    expect(text).toContain('## 第一章')
    expect(text).toContain('- 唐三甲')
    expect(text).toContain('- 唐三乙')
    expect(text).not.toContain('还有更多匹配')
    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/^长夜-search-唐三-.*\.md$/u)
  })

  it('exports every body search hit with one full scan', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:search-all')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const allHits = Array.from({ length: 250 }, (_item, index) => ({
      chapterId: 'c1',
      chapterTitle: '第一章',
      order: 1,
      offset: index,
      snippet: `唐三${String(index + 1)}`,
    }))
    const searchBook = vi.fn(async (
      _bookId: string,
      _query: string,
      limit: number,
      offset: number,
    ) => {
      const hits = allHits.slice(offset, offset + limit)
      return { query: '唐三', hits, total: allHits.length, truncated: offset + hits.length < allHits.length }
    })
    const searchBookAll = vi.fn(async (_bookId: string, _query: string) => ({
      query: '唐三',
      hits: allHits,
      total: allHits.length,
      truncated: false,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      searchBook={searchBook}
      searchBookAll={searchBookAll}
    />)
    await openFirstChapter()
    fireEvent.change(screen.getByLabelText('搜索章节名/分集'), { target: { value: '唐三' } })
    fireEvent.click(await screen.findByText('搜正文'))
    await screen.findByText('打开首处')

    fireEvent.click(screen.getByRole('button', { name: '导出全部 Markdown' }))
    await waitFor(() => { expect(createObjectURL).toHaveBeenCalledTimes(1) })
    expect(searchBookAll).toHaveBeenCalledWith('b1', '唐三')
    expect(searchBook).not.toHaveBeenCalledWith('b1', '唐三', 200, expect.anything())
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(reader.error) }
      reader.readAsText(blob)
    })
    expect(text).toContain('- 命中总数: 250 处')
    expect(text).toContain('- 已导出: 250 处')
    expect(text).toContain('- 唐三250')
    expect(text).not.toContain('还有更多匹配')
    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/^长夜-search-唐三-all-.*\.md$/u)
  })

  it('runs a whole-book canon check and shows chapter titles', async () => {
    const check = vi.fn(async () => ({
      issues: [{
        kind: 'state-conflict' as const,
        severity: 'warning' as const,
        message: 'canon「断桩」写活着，本章写死了',
        chapterId: 'c2',
        chapterTitle: '第二章',
        chapterOrder: 2,
      }],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
      checkedChapters: 2,
      fullBook: true,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()

    fireEvent.click(await screen.findByText('全书检查'))
    await waitFor(() => { expect(check).toHaveBeenCalledWith('b1') })
    expect(await screen.findByText('全书结果（全部章节）')).toBeTruthy()
    const message = await screen.findByText('canon「断桩」写活着，本章写死了')
    expect(message).toBeTruthy()
    expect(screen.getAllByText('第二章').length).toBeGreaterThan(0)
  })

  it('groups whole-book canon results by chapter and filters them', async () => {
    const check = vi.fn(async () => ({
      issues: [
        {
          kind: 'state-conflict' as const,
          severity: 'warning' as const,
          message: '第二章状态相反',
          chapterId: 'c2',
          chapterTitle: '第二章',
          chapterOrder: 2,
        },
        {
          kind: 'number-conflict' as const,
          severity: 'info' as const,
          message: '第三章数字不同',
          chapterId: 'c3',
          chapterTitle: '第三章',
          chapterOrder: 3,
        },
      ],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
      checkedChapters: 2,
      fullBook: true,
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()

    fireEvent.click(await screen.findByText('全书检查'))
    expect(await screen.findByText('第二章状态相反')).toBeTruthy()
    expect(await screen.findByText('第三章数字不同')).toBeTruthy()
    expect(await screen.findByText('检查章节 2 · 问题 2')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('严重度'), { target: { value: 'warning' } })
    expect(screen.queryByText('第三章数字不同')).toBeNull()
    expect(screen.getByText('第二章状态相反')).toBeTruthy()

    const groupHeader = screen.getAllByRole('button', { name: /第二章/ })
      .find(element => element.hasAttribute('aria-expanded'))
    expect(groupHeader).toBeDefined()
    fireEvent.click(groupHeader!)
    expect(screen.queryByText('第二章状态相反')).toBeNull()
  })

  it('opens the chapter behind a whole-book group without collapsing it', async () => {
    const check = vi.fn(async () => ({
      issues: [{
        kind: 'state-conflict' as const,
        severity: 'warning' as const,
        message: '第二章状态相反',
        chapterId: 'c2',
        chapterTitle: '第二章',
        chapterOrder: 2,
      }],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
      checkedChapters: 2,
      fullBook: true,
    }))
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, ''))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      readChapter={readChapter}
      checkCanon={check}
      listCanon={async () => [{
        id: 'e1',
        bookId: 'b1',
        kind: 'fact',
        name: '断桩',
        detail: '断桩还活着',
        createdAt: '2026-01-01T00:00:00.000Z',
      }]}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByText('全书检查'))
    expect(await screen.findByText('第二章状态相反')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '打开 第二章' }))
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
    expect(screen.queryByText('全书结果（全部章节）')).toBeTruthy()
    expect(screen.getByText('第二章状态相反')).toBeTruthy()
  })

  it('reloads the editor typography when the settings surface announces a change', async () => {
    localStorage.setItem('magua.editorFontSize', '14')
    localStorage.setItem('magua.editorLineHeight', '1.6')
    try {
      render(<HomePage {...props(async () => chapter('c1', '正文'))} />)
      const editor = await openFirstChapter()
      expect(editor.style.fontSize).toBe('14px')
      expect(editor.style.lineHeight).toBe('1.6')

      localStorage.setItem('magua.editorFontSize', '19')
      localStorage.setItem('magua.editorLineHeight', '2.1')
      fireEvent(window, new CustomEvent('magua:editor-style'))
      await waitFor(() => { expect(editor.style.fontSize).toBe('19px') })
      expect(editor.style.lineHeight).toBe('2.1')
    } finally {
      localStorage.removeItem('magua.editorFontSize')
      localStorage.removeItem('magua.editorLineHeight')
    }
  })

  it('focuses the requested chat draft when the chapter renders before its rows', async () => {
    const rows = deferred<Draft[]>()
    const history = deferred<[]>()
    const draft = proposedDraft()
    render(<HomePage {...props(async () => chapter('c1', ''))}
      takeReview={() => ({ id: draft.id, bookId: draft.bookId, chapterId: draft.chapterId })}
      listDrafts={() => rows.promise}
      listRevisions={() => history.promise}
    />)
    await screen.findByPlaceholderText(zh.emptyChapter)
    expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
    await act(async () => { rows.resolve([{ ...draft, id: 'different' }, draft]) })
    const target = document.querySelector('li[data-review="true"]')
    expect(target).toBeTruthy()
    expect(document.activeElement).not.toBe(target)
    await act(async () => { history.resolve([]) })
    expect(document.activeElement).toBe(target)
    expect(target?.querySelector('button')?.disabled).toBe(false)
  })

  it('opens the exact chat draft in a second same-titled book and keeps cancellation reversible', async () => {
    const target = { id: 'target', bookId: 'b2', chapterId: 'c2' }
    const live = { ...proposedDraft(), ...target, content: '雪'.repeat(601) + '唯一尾标' }
    const other = { ...live, id: 'another', content: '其他稿' }
    const backToChat = vi.fn()
    const discardDraft = vi.fn(async () => ({ ...live, status: 'discarded' as const }))
    const write = vi.fn(async () => chapter('c1', ''))
    const applyDraft = vi.fn()
    render(<HomePage
      {...props(write)}
      takeReview={() => target}
      backToChat={backToChat}
      listBooks={async () => [book, { ...book, id: 'b2' }]}
      listChapters={async () => [{ ...meta('c2', 2), bookId: 'b2' }]}
      listDrafts={async () => [other, live]}
      applyDraft={applyDraft}
      discardDraft={discardDraft}
    />)
    const tail = await screen.findByText(/唯一尾标/u, { selector: 'pre' })
    const row = tail.closest('li')!
    expect(row.getAttribute('data-review')).toBe('true')
    expect(document.activeElement).toBe(row)
    const actions = within(row)
    fireEvent.click(actions.getByText(zh.fullText))
    expect(actions.getByText(zh.draftEmpty)).toBeTruthy()
    fireEvent.click(actions.getByRole('button', { name: zh.apply }))
    const confirm = actions.getByRole('button', { name: zh.draftApplyConfirmAction })
    expect(document.activeElement).toBe(confirm)
    fireEvent.keyDown(confirm, { key: 'Escape' })
    expect(document.activeElement).toBe(actions.getByRole('button', { name: zh.apply }))
    expect(applyDraft).not.toHaveBeenCalled()
    fireEvent.click(actions.getByRole('button', { name: zh.discard }))
    expect(discardDraft).not.toHaveBeenCalled()
    fireEvent.click(actions.getByRole('button', { name: zh.draftDiscardConfirm }))
    expect(await actions.findByText(zh.draftDiscarded)).toBeTruthy()
    expect(discardDraft).toHaveBeenCalledWith('b2', 'target', 'c2', 1, live.content)
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: zh.draftBack }))
    expect(backToChat).toHaveBeenCalledOnce()
  })

  it('invalidates confirmation on edit and on chapter change', async () => {
    const candidate = proposedDraft()
    const applyDraft = vi.fn()
    const write = vi.fn(async () => ({ ...chapter('c1', '手写'), revision: 2 }))
    render(<HomePage {...props(write)} listDrafts={async () => [candidate]} applyDraft={applyDraft} />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.change(editor, { target: { value: '手写' } })
    expect(screen.queryByRole('button', { name: zh.draftApplyConfirmAction })).toBeNull()
    expect(screen.getByText(zh.draftSaveFirst)).toBeTruthy()
    fireEvent.click(screen.getByText(zh.save))
    expect(await screen.findByText(zh.draftStale)).toBeTruthy()
    expect((screen.getByRole('button', { name: zh.apply }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: zh.discard }))
    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await waitFor(() => { expect(screen.queryByText(zh.draftDiscardConfirm)).toBeNull() })
    expect(applyDraft).not.toHaveBeenCalled()
    expect(write).toHaveBeenCalledTimes(1)
  })

  it.each(['switch', 'edit', 'unmount'])('invalidates the confirmed target across the flush boundary on %s', async change => {
    const applyDraft = vi.fn()
    const view = render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listDrafts={async (_book, id) => id === 'c1' ? [proposedDraft()] : []}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    const confirm = screen.getByRole('button', { name: zh.draftApplyConfirmAction })
    await act(async () => {
      fireEvent.click(confirm)
      if (change === 'unmount') view.unmount()
      else if (change === 'edit') fireEvent.change(editor, { target: { value: '仍在编辑' } })
      else fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    })
    expect(applyDraft).not.toHaveBeenCalled()
    if (change === 'edit') expect(screen.getByDisplayValue('仍在编辑')).toBeTruthy()
    if (change === 'switch') expect(localStorage.getItem('magua.selectedChapter')).toBe('c2')
  })

  it('reconciles a lost apply receipt once and does not replay a fast double confirmation', async () => {
    const draft = proposedDraft()
    let committed = false
    const applyDraft = vi.fn(async () => {
      committed = true
      throw new Error('transport disconnected')
    })
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listDrafts={async () => committed ? [{ ...draft, status: 'applied', appliedRevision: 2 }] : [draft]}
      readChapter={async () => committed ? { ...chapter('c1', draft.content), revision: 2 } : chapter('c1', '')}
      applyDraft={applyDraft}
    />)
    await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    const confirm = screen.getByRole('button', { name: zh.draftApplyConfirmAction })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(await screen.findByDisplayValue(draft.content)).toBeTruthy()
    expect(await screen.findByText(zh.draftApplied)).toBeTruthy()
    expect(applyDraft).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
  })

  it('keeps later edits when the conflict reload returns', async () => {
    const latest = deferred<Chapter>()
    const read = vi.fn().mockResolvedValueOnce(chapter('c1', '原稿')).mockReturnValue(latest.promise)
    const applyDraft = vi.fn(async (): Promise<never> => { throw new RemoteCallError('novel/conflict', 'stale') })
    render(<HomePage
      {...props(async () => chapter('c1', '新手稿'))}
      listDrafts={async () => [proposedDraft()]}
      readChapter={read}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()
    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(read).toHaveBeenCalledTimes(2) })
    fireEvent.change(editor, { target: { value: '新手稿' } })
    await act(async () => { latest.resolve({ ...chapter('c1', '其他正文'), revision: 2 }) })
    expect(editor.value).toBe('新手稿')
    expect(screen.getByRole('alert').textContent).toContain(zh.chapterTargetChanged)
    expect(applyDraft).toHaveBeenCalledOnce()
  })

  it('re-reads the latest chapter after a stale draft conflict without applying the candidate', async () => {
    const candidate = proposedDraft()
    let latestRevision = 1
    const latestChapter: Chapter = { ...chapter('c1', '最新章节正文。'), revision: 2 }
    const writeChapter = vi.fn(async () => chapter('c1', ''))
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => {
      if (chapterId === 'c1' && latestRevision === 2) return latestChapter
      return chapter(chapterId, chapterId === 'c1' ? '原稿正文。' : '第二章正文。')
    })
    const listChapters = vi.fn(async () => [
      { ...meta('c1', 1), revision: latestRevision },
      meta('c2', 2),
    ])
    const listDrafts = vi.fn(async (_bookId: string, chapterId: string) =>
      chapterId === 'c1' ? [candidate] : [])
    const listRevisions = vi.fn(async () => [])
    const undoInfo = vi.fn(async () => ({ canUndo: false, currentRevision: latestRevision }))
    const redoInfo = vi.fn(async () => ({ canRedo: false, currentRevision: latestRevision }))
    const loadStatus = vi.fn(async () => ({ ready: true, root: 'D:/books' }))
    const listBooks = vi.fn(async () => [book])
    const applyDraft = vi.fn(async (): Promise<{ chapter: Chapter; draft: Draft }> => {
      latestRevision = 2
      throw new RemoteCallError(
        'novel/conflict',
        'Draft d1 targets revision 1; chapter is at 2',
        { currentRevision: 2 },
      )
    })
    render(<HomePage
      {...props(writeChapter)}
      loadStatus={loadStatus}
      listBooks={listBooks}
      listChapters={listChapters}
      listDrafts={listDrafts}
      listRevisions={listRevisions}
      undoInfo={undoInfo}
      redoInfo={redoInfo}
      readChapter={readChapter}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()
    const before = {
      chapters: listChapters.mock.calls.length,
      drafts: listDrafts.mock.calls.length,
      revisions: listRevisions.mock.calls.length,
      undoInfo: undoInfo.mock.calls.length,
      redoInfo: redoInfo.mock.calls.length,
      loadStatus: loadStatus.mock.calls.length,
      listBooks: listBooks.mock.calls.length,
    }

    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(zh.draftConflictRefreshed)
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).not.toContain('Draft d1 targets revision 1')
    await waitFor(() => {
      expect((editor as HTMLTextAreaElement).value).toBe('最新章节正文。')
    })

    expect(applyDraft).toHaveBeenCalledTimes(1)
    expect(applyDraft).toHaveBeenCalledWith('b1', 'd1', 'c1', 1, candidate.content)
    expect(writeChapter).not.toHaveBeenCalled()
    expect(readChapter.mock.calls.filter(([, chapterId]) => chapterId === 'c1')).toHaveLength(2)
    expect(listChapters.mock.calls.length).toBeGreaterThan(before.chapters)
    expect(listDrafts.mock.calls.length).toBeGreaterThan(before.drafts)
    expect(listRevisions.mock.calls.length).toBeGreaterThan(before.revisions)
    expect(undoInfo.mock.calls.length).toBeGreaterThan(before.undoInfo)
    expect(redoInfo.mock.calls.length).toBeGreaterThan(before.redoInfo)
    expect(loadStatus.mock.calls.length).toBeGreaterThan(before.loadStatus)
    expect(listBooks.mock.calls.length).toBeGreaterThan(before.listBooks)
    expect(listChapters).toHaveBeenLastCalledWith('b1')
    expect(listDrafts).toHaveBeenLastCalledWith('b1', 'c1')
    expect(listRevisions).toHaveBeenLastCalledWith('b1', 'c1')
    expect(undoInfo).toHaveBeenLastCalledWith('b1', 'c1')
    expect(redoInfo).toHaveBeenLastCalledWith('b1', 'c1')

    expect(screen.getByText(/proposed · r1/u)).toBeTruthy()
    expect(screen.getByText(zh.draftStale)).toBeTruthy()
    expect((screen.getByRole('button', { name: zh.apply }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: zh.discard }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('reports a safe error and keeps the original prose when refreshing the latest chapter fails', async () => {
    const candidate = proposedDraft()
    const original = chapter('c1', '原稿正文。')
    let conflictSeen = false
    const writeChapter = vi.fn(async () => chapter('c1', ''))
    const readChapter = vi.fn(async () => {
      if (conflictSeen) throw new Error('EACCES private chapter path')
      return original
    })
    const applyDraft = vi.fn(async (): Promise<{ chapter: Chapter; draft: Draft }> => {
      conflictSeen = true
      throw new RemoteCallError('novel/conflict', 'Draft d1 is stale', { currentRevision: 2 })
    })
    render(<HomePage
      {...props(writeChapter)}
      readChapter={readChapter}
      listDrafts={async () => [candidate]}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()

    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(zh.draftConflictRefreshFailed)
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).not.toContain(zh.draftConflictRefreshed)
    expect(alert.textContent).not.toContain('EACCES private chapter path')
    expect(alert.textContent).not.toContain('Draft d1 is stale')
    expect(applyDraft).toHaveBeenCalledTimes(1)
    expect(readChapter).toHaveBeenCalledTimes(2)
    expect(writeChapter).not.toHaveBeenCalled()
    expect((editor as HTMLTextAreaElement).value).toBe('原稿正文。')
    expect(screen.getByText(/proposed · r1/u)).toBeTruthy()
    const blocked = screen.getByRole('button', { name: zh.apply }) as HTMLButtonElement
    expect(blocked.disabled).toBe(true)
    fireEvent.click(blocked)
    expect(screen.queryByRole('button', { name: zh.draftApplyConfirmAction })).toBeNull()
    expect(applyDraft).toHaveBeenCalledTimes(1)

    conflictSeen = false
    fireEvent.click(screen.getByRole('option', { name: /第一章/u }))
    await waitFor(() => { expect(readChapter).toHaveBeenCalledTimes(3) })
    await waitFor(() => {
      expect((screen.getByRole('button', { name: zh.apply }) as HTMLButtonElement).disabled).toBe(false)
    })
  })

  it('does not claim a completed refresh when reloading the candidate list fails', async () => {
    const candidate = proposedDraft()
    const original = chapter('c1', '原稿正文。')
    const latestChapter: Chapter = { ...chapter('c1', '最新章节正文。'), revision: 2 }
    let conflictSeen = false
    const writeChapter = vi.fn(async () => chapter('c1', ''))
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => {
      if (chapterId !== 'c1') return chapter(chapterId, '第二章正文。')
      return conflictSeen ? latestChapter : original
    })
    const listDrafts = vi.fn(async (_bookId: string, chapterId: string) => {
      if (conflictSeen && chapterId === 'c1') throw new Error('draft store unavailable')
      return chapterId === 'c1' ? [candidate] : []
    })
    const applyDraft = vi.fn(async (): Promise<{ chapter: Chapter; draft: Draft }> => {
      conflictSeen = true
      throw new RemoteCallError('novel/conflict', 'Draft d1 is stale', { currentRevision: 2 })
    })
    render(<HomePage
      {...props(writeChapter)}
      readChapter={readChapter}
      listDrafts={listDrafts}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()

    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(zh.draftConflictRefreshFailed)
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).not.toContain(zh.draftConflictRefreshed)
    expect(alert.textContent).not.toContain('draft store unavailable')
    expect(writeChapter).not.toHaveBeenCalled()
    expect(applyDraft).toHaveBeenCalledTimes(1)
    expect(listDrafts.mock.calls.filter(([, chapterId]) => chapterId === 'c1')).toHaveLength(2)
    expect((editor as HTMLTextAreaElement).value).toBe('最新章节正文。')
  })

  it('ignores a stale draft conflict after the selected chapter changes', async () => {
    const candidate = proposedDraft()
    const pending = deferred<{ chapter: Chapter; draft: Draft }>()
    const applyDraft = vi.fn(() => pending.promise)
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) =>
      chapter(chapterId, chapterId === 'c1' ? '第一章原稿。' : '第二章正文。'))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      readChapter={readChapter}
      listDrafts={async (_bookId: string, chapterId: string) => chapterId === 'c1' ? [candidate] : []}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()

    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))
    await waitFor(() => { expect(applyDraft).toHaveBeenCalledWith('b1', 'd1', 'c1', 1, candidate.content) })

    fireEvent.click(screen.getByRole('option', { name: /第二章/u }))
    await waitFor(() => { expect(readChapter).toHaveBeenLastCalledWith('b1', 'c2') })
    expect(await screen.findByDisplayValue('第二章正文。')).toBeTruthy()
    const firstChapterReads = readChapter.mock.calls.filter(([, chapterId]) => chapterId === 'c1').length

    pending.reject(new RemoteCallError('novel/conflict', 'Draft d1 is stale', { currentRevision: 5 }))
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(readChapter.mock.calls.filter(([, chapterId]) => chapterId === 'c1')).toHaveLength(firstChapterReads)
    expect((editor as HTMLTextAreaElement).value).toBe('第二章正文。')
    expect(screen.queryByText(zh.draftConflictRefreshed)).toBeNull()
    expect(screen.queryByText(zh.draftConflictRefreshFailed)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the server message for non-conflict draft failures without refreshing', async () => {
    const candidate = proposedDraft()
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => chapter(chapterId, '原稿正文。'))
    const writeChapter = vi.fn(async () => chapter('c1', ''))
    const applyDraft = vi.fn(async (): Promise<{ chapter: Chapter; draft: Draft }> => {
      throw new RemoteCallError('novel/rejected', '候选稿已被丢弃，不能采纳', { code: 'DRAFT_NOT_PROPOSED' })
    })
    render(<HomePage
      {...props(writeChapter)}
      readChapter={readChapter}
      listDrafts={async () => [candidate]}
      applyDraft={applyDraft}
    />)
    const editor = await openFirstChapter()
    const readsBefore = readChapter.mock.calls.length

    fireEvent.click(await screen.findByRole('button', { name: zh.apply }))
    fireEvent.click(screen.getByRole('button', { name: zh.draftApplyConfirmAction }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('候选稿已被丢弃，不能采纳')
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).not.toContain(zh.draftConflictRefreshed)
    expect(alert.textContent).not.toContain(zh.draftConflictRefreshFailed)
    expect(readChapter).toHaveBeenCalledTimes(readsBefore)
    expect(writeChapter).not.toHaveBeenCalled()
    expect((editor as HTMLTextAreaElement).value).toBe('原稿正文。')
    expect(screen.getByText(/proposed · r1/u)).toBeTruthy()
  })

  it('allows and revokes a main-branch canon exception with retry-safe reasons', async () => {
    localStorage.setItem('magua.onboarding.v1', JSON.stringify({
      version: 1,
      hasApiKey: true,
      hasCompletedOnboarding: true,
      activeMode: 'fanfic',
    }))
    localStorage.setItem('magua.assistantOpen.fanfic', '1')
    const entity: CanonEntry = {
      id: 'e1',
      bookId: 'b1',
      kind: 'entity',
      name: '陈默',
      detail: '主角',
      constraints: '不主动伤人',
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const issue: CanonIssue = {
      kind: 'state-conflict',
      severity: 'warning',
      entryId: 'e1',
      entryName: '陈默',
      message: '陈默违背了不伤人的约束',
      evidence: '陈默挥刀伤及同伴。',
      chapterId: 'c1',
      chapterTitle: '第一章',
      chapterOrder: 1,
    }
    const check = vi.fn(async () => ({
      issues: [issue],
      checkedEntries: 1,
      checkedAt: '2026-12-06T00:00:00.000Z',
    }))
    let stored: CanonException[] = []
    const recordException = vi.fn(async (_bookId: string, input: RecordCanonExceptionInput) => {
      const result = recordCanonExceptionRecord(stored, input)
      stored = result.exceptions
      return result
    })
    recordException.mockRejectedValueOnce(new Error('保存例外失败'))
    const revokeException = vi.fn(async (_bookId: string, id: string) => {
      stored = stored.filter(item => item.id !== id)
      return stored
    })
    const listExceptions = vi.fn(async () => stored)
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => [entity]}
      checkCanon={check}
      listCanonExceptions={listExceptions}
      recordCanonException={recordException}
      revokeCanonException={revokeException}
    />)
    await openFirstChapter()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    expect(screen.getByText('第一章 · 问题 1')).toBeTruthy()
    const summary = screen.getAllByText(issue.message).find(element => element.tagName === 'SUMMARY')
    expect(summary).toBeDefined()
    fireEvent.click(summary!)
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    const reasonInput = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    const confirm = screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    const reason = '这个分支里陈默已经离开宗门'
    fireEvent.change(reasonInput, { target: { value: reason } })
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)

    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(1) })
    expect(await screen.findByText(/保存例外失败/u)).toBeTruthy()
    expect((screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement).value).toBe(reason)
    expect(screen.getByText('1 条预警')).toBeTruthy()
    expect((screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }) as HTMLButtonElement).disabled).toBe(false)
    expect(recordException.mock.calls[0]?.[1]).toMatchObject({
      issue,
      branchId: 'main',
      decision: 'allow',
      reason,
      chapterRevision: 1,
    })
    expect(recordException.mock.calls[0]?.[1].at).toMatch(/^\d{4}-\d{2}-\d{2}T/u)

    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }))
    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(2) })
    expect(await screen.findByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.queryByText('1 条预警')).toBeNull()
    expect(screen.getByText(zh.canonCheckClean)).toBeTruthy()
    expect(screen.getByText('第一章 · 问题 0')).toBeTruthy()
    expect(screen.getByText(zh['fanfic.exceptionListTitle'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：${reason}`)).toBeTruthy()
    expect(screen.getByText(new RegExp(`· ${zh['fanfic.exceptionBranchMain']}`))).toBeTruthy()
    const exceptionId = stored[0]?.id
    expect(exceptionId).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionRevoke'] }))
    await waitFor(() => { expect(revokeException).toHaveBeenCalledWith('b1', exceptionId) })
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    expect(await screen.findByText('第一章 · 问题 1')).toBeTruthy()
    await waitFor(() => { expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull() })
    expect(screen.queryByText(zh['fanfic.oocNone'])).toBeNull()
    expect(screen.queryByText(zh.canonCheckClean)).toBeNull()
  })

  it('requests the selected book origin snapshot and ignores a late response from the previous book', async () => {
    localStorage.setItem('magua.onboarding.v1', JSON.stringify({
      version: 1,
      hasApiKey: true,
      hasCompletedOnboarding: true,
      activeMode: 'fanfic',
    }))
    localStorage.setItem('magua.assistantOpen.fanfic', '1')
    localStorage.setItem('magua.selectedBook', 'b1')
    const secondBook: Book = { ...book, id: 'b2', title: '新书', chapterIds: [] }
    const late = deferred<OriginSnapshot | null>()
    const oldSnapshot: OriginSnapshot = {
      version: 1,
      sourceName: '迟到的旧书原文.txt',
      sourceHash: 'e'.repeat(64),
      capturedAt: '2026-12-16T10:00:00.000Z',
      chars: 4,
      textHash: 'f'.repeat(64),
      text: '旧书正文',
    }
    const newSnapshot: OriginSnapshot = {
      version: 1,
      sourceName: '新书原文.txt',
      sourceHash: 'c'.repeat(64),
      capturedAt: '2026-12-16T11:00:00.000Z',
      chars: 4,
      textHash: 'd'.repeat(64),
      text: '新书正文',
    }
    const getOriginSnapshot = vi.fn(async (bookId: string) => (
      bookId === 'b1' ? late.promise : newSnapshot
    ))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listBooks={async () => [book, secondBook]}
      getOriginSnapshot={getOriginSnapshot}
    />)
    await waitFor(() => { expect(getOriginSnapshot).toHaveBeenCalledWith('b1') })
    expect(await screen.findByText(zh['fanfic.sourceStatusLoading'])).toBeTruthy()

    fireEvent.click(await screen.findByText('新书'))
    await waitFor(() => { expect(getOriginSnapshot).toHaveBeenCalledWith('b2') })
    expect(await screen.findByText(newSnapshot.sourceName)).toBeTruthy()
    expect(screen.getByText(newSnapshot.sourceHash)).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.sourceStatusLoading'])).toBeNull()

    late.resolve(oldSnapshot)
    await waitFor(() => { expect(screen.queryByText(oldSnapshot.sourceName)).toBeNull() })
    expect(screen.getByText(newSnapshot.sourceName)).toBeTruthy()
    expect(screen.getByText(newSnapshot.sourceHash)).toBeTruthy()
    expect(screen.queryByText(oldSnapshot.sourceHash)).toBeNull()
    expect(screen.queryByText(oldSnapshot.text)).toBeNull()
  })

  it('ignores a stale canon-exception list from a previously selected book', async () => {
    localStorage.setItem('magua.onboarding.v1', JSON.stringify({
      version: 1,
      hasApiKey: true,
      hasCompletedOnboarding: true,
      activeMode: 'fanfic',
    }))
    localStorage.setItem('magua.assistantOpen.fanfic', '1')
    localStorage.setItem('magua.selectedBook', 'old')
    const oldBook: Book = { ...book, id: 'old', title: '旧书', chapterIds: ['c1'], chapterCount: 1 }
    const newBook: Book = { ...book, id: 'new', title: '新书', chapterIds: ['c1'], chapterCount: 1 }
    const entity: CanonEntry = {
      id: 'e1',
      bookId: 'old',
      kind: 'entity',
      name: '陈默',
      detail: '主角',
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const issue: CanonIssue = {
      kind: 'state-conflict',
      severity: 'warning',
      entryId: 'e1',
      entryName: '陈默',
      message: '陈默违背了不伤人的约束',
      evidence: '陈默挥刀伤及同伴。',
      chapterId: 'c1',
      chapterTitle: '第一章',
      chapterOrder: 1,
    }
    const firstLoad = deferred<CanonException[]>()
    const secondLoad = deferred<CanonException[]>()
    const listExceptions = vi.fn((bookId: string) => (
      bookId === 'old' ? firstLoad.promise : secondLoad.promise
    ))
    const readChapter = vi.fn(async (_bookId: string, chapterId: string) => ({
      id: chapterId,
      bookId: 'new',
      title: '第一章',
      order: 1,
      revision: 1,
      wordCount: 0,
      content: '正文',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listBooks={async () => [oldBook, newBook]}
      listChapters={async (bookId: string) => [{
        id: 'c1',
        bookId,
        title: '第一章',
        order: 1,
        revision: 1,
        wordCount: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }]}
      readChapter={readChapter}
      listCanon={async () => [entity]}
      checkCanon={async () => ({
        issues: [issue],
        checkedEntries: 1,
        checkedAt: '2026-12-06T00:00:00.000Z',
      })}
      listCanonExceptions={listExceptions}
    />)
    await screen.findByRole('button', { name: /旧书/u })
    await waitFor(() => { expect(listExceptions).toHaveBeenCalledWith('old') })
    fireEvent.click(screen.getByRole('button', { name: /新书/u }))
    await waitFor(() => { expect(listExceptions).toHaveBeenCalledWith('new') })
    secondLoad.resolve([])
    const chapterOption = await screen.findByRole('option', { name: /第一章/u })
    fireEvent.click(chapterOption)
    await waitFor(() => { expect(readChapter).toHaveBeenCalledWith('new', 'c1') })
    fireEvent.click(await screen.findByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()

    const staleExceptions = recordCanonExceptionRecord([], {
      issue,
      branchId: 'main',
      decision: 'allow',
      reason: '旧书的例外不应应用到新书',
      at: '2026-12-06T00:00:01.000Z',
      chapterRevision: 1,
    }).exceptions
    firstLoad.resolve(staleExceptions)
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(screen.getByText('1 条预警')).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull()
  })
})

describe('home fanfic branch scope', () => {
  const entity: CanonEntry = {
    id: 'e1',
    bookId: 'b1',
    kind: 'entity',
    name: '陈默',
    detail: '主角',
    constraints: '不主动伤人',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const issue: CanonIssue = {
    kind: 'state-conflict',
    severity: 'warning',
    entryId: 'e1',
    entryName: '陈默',
    message: '陈默违背了不伤人的约束',
    evidence: '陈默挥刀伤及同伴。',
    chapterId: 'c1',
    chapterTitle: '第一章',
    chapterOrder: 1,
  }
  const checkedAt = '2026-12-06T00:00:00.000Z'

  function enableFanficWorkspace(): void {
    localStorage.setItem('magua.onboarding.v1', JSON.stringify({
      version: 1,
      hasApiKey: true,
      hasCompletedOnboarding: true,
      activeMode: 'fanfic',
    }))
    localStorage.setItem('magua.assistantOpen.fanfic', '1')
  }

  function branchSelect(): HTMLSelectElement {
    return screen.getByRole('combobox', { name: zh['fanfic.branchSelect'] }) as HTMLSelectElement
  }

  it('checks at the first enabled click and rejects a late warning from a different branch', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    localStorage.setItem(FANFIC_BRANCHES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1, books: { b1: ['main', 'if线'] },
    }))
    const parts = deferred<Draft[]>()
    const pending = deferred<Awaited<ReturnType<HomePageProps['checkCanon']>>>()
    const current = { issues: [{ ...issue, message: '新分支预警' }], checkedEntries: 1, checkedAt }
    const check = vi.fn<HomePageProps['checkCanon']>(async () => current).mockImplementationOnce(() => pending.promise)
    render(<HomePage {...props(vi.fn())} listDrafts={() => parts.promise} listCanon={async () => [entity]} checkCanon={check} />)
    await openFirstChapter()
    const checkButton = screen.getByRole('button', { name: zh['fanfic.oocCheck'] })
    expect(checkButton.hasAttribute('disabled')).toBe(false)
    fireEvent.click(checkButton)
    expect(check).toHaveBeenCalledExactlyOnceWith('b1', 'c1')
    fireEvent.change(branchSelect(), { target: { value: 'if线' } })
    await act(async () => { parts.resolve([]) })
    await act(async () => { pending.resolve({ issues: [issue], checkedEntries: 1, checkedAt }) })
    expect(screen.queryAllByText(issue.message)).toHaveLength(0)
    expect(check).toHaveBeenCalledTimes(2)
    expect(screen.getAllByText('新分支预警').length).toBeGreaterThan(0)
  })

  it('scopes exceptions to the selected branch and records the active branch id', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    localStorage.setItem(FANFIC_BRANCHES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      books: { b1: ['main', 'if线'] },
    }))
    let stored: CanonException[] = []
    const recordException = vi.fn(async (_bookId: string, input: RecordCanonExceptionInput) => {
      const result = recordCanonExceptionRecord(stored, input)
      stored = result.exceptions
      return result
    })
    const revokeException = vi.fn(async (_bookId: string, id: string) => {
      stored = stored.filter(item => item.id !== id)
      return stored
    })
    const listExceptions = vi.fn(async () => stored)
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => [entity]}
      checkCanon={async () => ({ issues: [issue], checkedEntries: 1, checkedAt })}
      listCanonExceptions={listExceptions}
      recordCanonException={recordException}
      revokeCanonException={revokeException}
    />)
    await openFirstChapter()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    expect(branchSelect().value).toBe('main')

    const summary = screen.getAllByText(issue.message).find(element => element.tagName === 'SUMMARY')
    expect(summary).toBeDefined()
    fireEvent.click(summary!)
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    const mainReasonInput = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    fireEvent.change(mainReasonInput, { target: { value: '主线理由' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }))
    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(1) })
    expect(recordException.mock.calls[0]?.[1]).toMatchObject({
      issue,
      branchId: 'main',
      decision: 'allow',
      reason: '主线理由',
      chapterRevision: 1,
    })
    expect(await screen.findByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.getByText(zh['fanfic.exceptionListTitle'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：主线理由`)).toBeTruthy()

    fireEvent.change(branchSelect(), { target: { value: 'if线' } })
    await waitFor(() => { expect(branchSelect().value).toBe('if线') })
    expect([...branchSelect().options].map(option => option.value)).toEqual(['main', 'if线'])
    // The main-branch exception must not exempt the same finding on the new branch.
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.oocNone'])).toBeNull()
    expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull()
    expect(screen.queryByText(`${zh['fanfic.exceptionReason']}：主线理由`)).toBeNull()
    expect(screen.queryByText(new RegExp(`· ${zh['fanfic.exceptionBranchMain']}`, 'u'))).toBeNull()

    const branchSummary = screen.getAllByText(issue.message).find(element => element.tagName === 'SUMMARY')
    fireEvent.click(branchSummary!)
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    const branchReasonInput = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    fireEvent.change(branchReasonInput, { target: { value: '分支理由' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }))
    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(2) })
    expect(recordException.mock.calls[1]?.[1]).toMatchObject({
      issue,
      branchId: 'if线',
      decision: 'allow',
      reason: '分支理由',
      chapterRevision: 1,
    })
    await waitFor(() => { expect(screen.queryByText('1 条预警')).toBeNull() })
    expect(screen.getByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：分支理由`)).toBeTruthy()
    expect(screen.queryByText(`${zh['fanfic.exceptionReason']}：主线理由`)).toBeNull()
    expect(screen.getByText(/· if线/u)).toBeTruthy()

    fireEvent.change(branchSelect(), { target: { value: 'main' } })
    await waitFor(() => { expect(branchSelect().value).toBe('main') })
    expect(screen.getByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.queryByText('1 条预警')).toBeNull()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：主线理由`)).toBeTruthy()
    expect(screen.queryByText(`${zh['fanfic.exceptionReason']}：分支理由`)).toBeNull()
    expect(screen.getByText(new RegExp(`· ${zh['fanfic.exceptionBranchMain']}`, 'u'))).toBeTruthy()

    const mainExceptionId = stored.find(item => item.branchId === 'main')?.id
    expect(mainExceptionId).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionRevoke'] }))
    await waitFor(() => { expect(revokeException).toHaveBeenCalledTimes(1) })
    expect(revokeException.mock.calls[0]?.[1]).toBe(mainExceptionId)
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    await waitFor(() => { expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull() })
  })

  it('keeps a pre-existing legacy branch scope selectable across remount without a second creation path', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    localStorage.setItem(FANFIC_BRANCHES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      books: { b1: ['main', '旧线'] },
    }))
    const first = render(<HomePage {...props(async () => chapter('c1', ''))} />)
    await openFirstChapter()
    expect(branchSelect().value).toBe('main')
    expect([...branchSelect().options].map(option => option.value)).toEqual(['main', '旧线'])
    expect(screen.queryByLabelText(zh['fanfic.branchNameLabel'])).toBeNull()
    expect(screen.queryByRole('button', { name: zh['fanfic.branchCreate'] })).toBeNull()
    fireEvent.change(branchSelect(), { target: { value: '旧线' } })
    await waitFor(() => { expect(branchSelect().value).toBe('旧线') })
    first.unmount()

    render(<HomePage {...props(async () => chapter('c1', ''))} />)
    await openFirstChapter()
    const reloaded = await screen.findByRole('combobox', { name: zh['fanfic.branchSelect'] }) as HTMLSelectElement
    await waitFor(() => {
      expect([...reloaded.options].map(option => option.value)).toEqual(['main', '旧线'])
    })
    expect(reloaded.value).toBe('main')
    fireEvent.change(reloaded, { target: { value: '旧线' } })
    expect(reloaded.value).toBe('旧线')
  })

  it('keeps each book on its own branches and resets to main when switching books', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    localStorage.setItem(FANFIC_BRANCHES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      books: { b1: ['main', 'if线'], b2: ['main', 'side'] },
    }))
    const secondBook: Book = { ...book, id: 'b2', title: '新书', chapterIds: [], chapterCount: 0 }
    const listChapters = vi.fn(async (bookId: string) => (
      bookId === 'b1' ? [meta('c1', 1), meta('c2', 2)] : [{ ...meta('d1', 1), bookId: 'b2' }]
    ))
    render(<HomePage
      {...props(async () => chapter('c1', ''))}
      listBooks={async () => [book, secondBook]}
      listChapters={listChapters}
    />)
    await openFirstChapter()
    const select = await screen.findByRole('combobox', { name: zh['fanfic.branchSelect'] }) as HTMLSelectElement
    await waitFor(() => {
      expect([...select.options].map(option => option.value)).toEqual(['main', 'if线'])
    })
    fireEvent.change(select, { target: { value: 'if线' } })
    expect(select.value).toBe('if线')

    fireEvent.click(screen.getByRole('button', { name: /新书/u }))
    await waitFor(() => { expect(listChapters).toHaveBeenCalledWith('b2') })
    const b2Chapter = await waitFor(() => {
      const option = document.getElementById('chapter-option-d1')
      expect(option).toBeTruthy()
      return option!
    })
    fireEvent.click(b2Chapter)
    await waitFor(() => { expect(branchSelect().value).toBe('main') })
    expect([...branchSelect().options].map(option => option.value)).toEqual(['main', 'side'])

    fireEvent.click(screen.getByRole('button', { name: /长夜/u }))
    await waitFor(() => { expect(listChapters).toHaveBeenCalledWith('b1') })
    const b1Chapter = await waitFor(() => {
      const option = document.getElementById('chapter-option-c1')
      expect(option).toBeTruthy()
      return option!
    })
    fireEvent.click(b1Chapter)
    await screen.findByRole('combobox', { name: zh['fanfic.branchSelect'] })
    await waitFor(() => {
      expect([...branchSelect().options].map(option => option.value)).toEqual(['main', 'if线'])
    })
    expect(branchSelect().value).toBe('main')
  })

  it('does not treat a main-branch save that resolves after a branch switch as the current branch', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    localStorage.setItem(FANFIC_BRANCHES_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      books: { b1: ['main', 'if线'] },
    }))
    const pending = deferred<{ exceptions: CanonException[]; exception: CanonException }>()
    const recordException = vi.fn((_bookId: string, _input: RecordCanonExceptionInput) => pending.promise)
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => [entity]}
      checkCanon={async () => ({ issues: [issue], checkedEntries: 1, checkedAt })}
      listCanonExceptions={async () => []}
      recordCanonException={recordException}
    />)
    await openFirstChapter()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    await waitFor(() => {
      expect([...branchSelect().options].map(option => option.value)).toEqual(['main', 'if线'])
    })

    const summary = screen.getAllByText(issue.message).find(element => element.tagName === 'SUMMARY')
    fireEvent.click(summary!)
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    const reasonInput = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    fireEvent.change(reasonInput, { target: { value: '迟到的允许' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }))
    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(1) })
    const request = recordException.mock.calls[0]?.[1] as RecordCanonExceptionInput
    expect(request.branchId).toBe('main')

    fireEvent.change(branchSelect(), { target: { value: 'if线' } })
    await waitFor(() => { expect(branchSelect().value).toBe('if线') })
    pending.resolve(recordCanonExceptionRecord([], request))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(branchSelect().value).toBe('if线')
    expect(screen.getByText('1 条预警')).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull()
    expect(screen.queryByText(`${zh['fanfic.exceptionReason']}：迟到的允许`)).toBeNull()

    fireEvent.change(branchSelect(), { target: { value: 'main' } })
    await waitFor(() => { expect(branchSelect().value).toBe('main') })
    expect(screen.getByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：迟到的允许`)).toBeTruthy()
    expect(screen.getByText(new RegExp(`· ${zh['fanfic.exceptionBranchMain']}`, 'u'))).toBeTruthy()
  })

  it('offers a branch that only appears on a stored exception record', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    const sideRecord = recordCanonExceptionRecord([], {
      issue,
      branchId: 'side',
      decision: 'allow',
      reason: '只用记录里的分支',
      at: checkedAt,
      chapterRevision: 1,
    }).exceptions
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => [entity]}
      checkCanon={async () => ({ issues: [issue], checkedEntries: 1, checkedAt })}
      listCanonExceptions={async () => sideRecord}
    />)
    await openFirstChapter()
    await waitFor(() => {
      expect([...branchSelect().options].map(option => option.value)).toEqual(['main', 'side'])
    })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()

    fireEvent.change(branchSelect(), { target: { value: 'side' } })
    await waitFor(() => { expect(branchSelect().value).toBe('side') })
    expect(await screen.findByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：只用记录里的分支`)).toBeTruthy()
    expect(screen.getByText(/· side/u)).toBeTruthy()

    fireEvent.change(branchSelect(), { target: { value: 'main' } })
    await waitFor(() => { expect(branchSelect().value).toBe('main') })
    expect(screen.getByText('1 条预警')).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull()
  })

  it('adds real FanficBranch ids to the selector and runs branch canon checks', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    const realBranch: FanficBranch = {
      schemaVersion: 1, id: 'branch-real-1', bookId: 'b1', name: '真实分支',
      parentBranchId: null, originSnapshotId: null, baseRevision: 0, forkAnchor: null,
      createdAt: checkedAt, updatedAt: checkedAt, draftRevision: 1, chapterCount: 1, wordCount: 4,
    }
    const realFile: FanficBranchFile = {
      schemaVersion: 1,
      branch: realBranch,
      chapters: [{ ...chapter('c1', '分支正文'), revision: 4, wordCount: 4 }],
    }
    const checkBranch = vi.fn(async () => ({ issues: [issue], checkedEntries: 1, checkedAt }))
    const checkMain = vi.fn(async () => ({ issues: [issue], checkedEntries: 1, checkedAt }))
    const listRealBranches = vi.fn(async () => [realBranch])
    const readRealBranch = vi.fn(async () => realFile)
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => [entity]}
      checkCanon={checkMain}
      checkFanficBranchCanon={checkBranch}
      listFanficBranches={listRealBranches}
      readFanficBranch={readRealBranch}
    />)
    await openFirstChapter()
    await waitFor(() => {
      expect([...branchSelect().options].map(option => option.value)).toEqual(['main', realBranch.id])
    }, { timeout: 3000 })
    expect(branchSelect().options[1]?.textContent).toBe('真实分支')

    fireEvent.change(branchSelect(), { target: { value: realBranch.id } })
    await waitFor(() => { expect(branchSelect().value).toBe(realBranch.id) }, { timeout: 3000 })
    await waitFor(() => { expect(readRealBranch).toHaveBeenCalledWith('b1', realBranch.id) }, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    await waitFor(() => {
      expect(checkBranch).toHaveBeenCalledWith('b1', realBranch.id, 'c1')
    }, { timeout: 3000 })
    expect(checkMain).not.toHaveBeenCalled()
    expect(await screen.findByText('1 条预警', undefined, { timeout: 3000 })).toBeTruthy()

    // A check result belongs to the branch it scanned: switching branches re-runs the check.
    fireEvent.change(branchSelect(), { target: { value: 'main' } })
    await waitFor(() => { expect(branchSelect().value).toBe('main') }, { timeout: 3000 })
    await waitFor(() => { expect(checkMain).toHaveBeenCalledWith('b1', 'c1') }, { timeout: 3000 })
    fireEvent.change(branchSelect(), { target: { value: realBranch.id } })
    await waitFor(() => { expect(branchSelect().value).toBe(realBranch.id) }, { timeout: 3000 })
    await waitFor(() => { expect(checkBranch).toHaveBeenCalledTimes(2) }, { timeout: 3000 })
  })

  it('records an intentional deviation from the inline warning editor', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    let stored: CanonException[] = []
    const recordException = vi.fn(async (_bookId: string, input: RecordCanonExceptionInput) => {
      const result = recordCanonExceptionRecord(stored, input)
      stored = result.exceptions
      return result
    })
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => [entity]}
      checkCanon={async () => ({ issues: [issue], checkedEntries: 1, checkedAt })}
      listCanonExceptions={async () => stored}
      recordCanonException={recordException}
      revokeCanonException={async () => stored}
    />)
    await openFirstChapter()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    const summary = screen.getAllByText(issue.message).find(element => element.tagName === 'SUMMARY')
    expect(summary).toBeDefined()
    fireEvent.click(summary!)
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionDeviation'] }))
    const reason = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    fireEvent.change(reason, { target: { value: '这条线故意让她违背约束' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionDeviationConfirm'] }))
    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(1) })
    expect(recordException.mock.calls[0]?.[1]).toMatchObject({
      issue, branchId: 'main', decision: 'deviation', reason: '这条线故意让她违背约束', chapterRevision: 1,
    })
    expect(await screen.findByText(zh['fanfic.oocNone'])).toBeTruthy()
    expect(screen.getByText(new RegExp(zh['fanfic.exceptionDecisionDeviation'], 'u'))).toBeTruthy()
  })

  it('re-checks after a canon source is deleted and lists the old decision for re-review', async () => {
    enableFanficWorkspace()
    localStorage.setItem('magua.selectedBook', 'b1')
    let entries: CanonEntry[] = [entity]
    let stored: CanonException[] = []
    const recordException = vi.fn(async (_bookId: string, input: RecordCanonExceptionInput) => {
      const result = recordCanonExceptionRecord(stored, input)
      stored = result.exceptions
      return result
    })
    const deleteCanon = vi.fn(async () => { entries = [] })
    const checkCanon = vi.fn()
      .mockResolvedValueOnce({ issues: [issue], checkedEntries: 1, checkedAt })
      .mockResolvedValue({ issues: [], checkedEntries: 0, checkedAt })
    render(<HomePage
      {...props(async () => chapter('c1', '正文'))}
      listCanon={async () => entries}
      checkCanon={checkCanon}
      deleteCanon={deleteCanon}
      listCanonExceptions={async () => stored}
      recordCanonException={recordException}
      revokeCanonException={async () => stored}
    />)
    await openFirstChapter()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.oocCheck'] }))
    expect(await screen.findByText('1 条预警', undefined, { timeout: 5000 })).toBeTruthy()
    const summary = screen.getAllByText(issue.message).find(element => element.tagName === 'SUMMARY')
    fireEvent.click(summary!)
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    fireEvent.change(screen.getByLabelText(zh['fanfic.exceptionReason']), { target: { value: '旧决定的理由' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }))
    await waitFor(() => { expect(recordException).toHaveBeenCalledTimes(1) })
    expect(await screen.findByText(zh['fanfic.oocNone'])).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: zh['canonTitle'] }))
    fireEvent.click(screen.getByRole('button', { name: zh['canonDelete'] }))
    await waitFor(() => { expect(deleteCanon).toHaveBeenCalled() })
    await waitFor(() => { expect(checkCanon).toHaveBeenCalledTimes(2) })
    expect(await screen.findByText(`${zh['fanfic.exceptionUnmatchedTitle']} (1)`)).toBeTruthy()
    expect(screen.getByText(zh['fanfic.exceptionUnmatchedHint'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：旧决定的理由`)).toBeTruthy()
  })
})
