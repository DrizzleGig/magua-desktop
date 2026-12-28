// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Chapter, RevisionRecord } from '@magua/novel-core/types'
import { createHash, webcrypto } from 'node:crypto'
import { chapterDelta, checkedChapter, confirmProposal } from '../src/client/writing/chapterReceipt.ts'
import { useChapterSession } from '../src/client/writing/useChapterSession.ts'

const chapter: Chapter = {
  bookId: 'novel', id: 'first', revision: 2, title: '归舟', order: 1, content: '归舟灯', wordCount: 3,
  createdAt: '', updatedAt: '',
}
const row = { bookId: chapter.bookId, chapterId: chapter.id, revision: 1 } as RevisionRecord
const target = { bookId: chapter.bookId, chapterId: chapter.id, id: 'proposed' }
const draft = { ...target, baseRevision: 2, content: '灯火', status: 'proposed', createdAt: '' }
const noop = () => {}
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear() })

function setup(threshold=3,legacy=false,hasChapterDrafts?:()=>Promise<boolean>,
  index?: import('../src/client/writing/useChapterSession.ts').ChapterSessionServices['proposalIndex']) {
  const empty = async () => []
  const snapshot = { drafts: [draft], chapter, originals: [] }
  const services = {
    hasChapterDrafts,
    proposalPages: () => !!index,
    proposalIndex: index,
    readProposalPage: vi.fn(),
    t: (name: string) => name,
    listDrafts: vi.fn<() => Promise<unknown[]>>(empty),
    listWritingTasks: empty, listChapters: empty, listBooks: empty,
    listRevisions: vi.fn(async () => [row]),
    draftReviews: { read: vi.fn(async () => snapshot), watch: () => noop },
    undoInfo: vi.fn(async () => ({ canUndo: true, targetRevision: 1 })),
    redoInfo: vi.fn(async () => ({ canRedo: false })),
    writeChapter: vi.fn(async (_book: string, _id: string, content: string) => ({...chapter, content, revision: 3})),
  }
  const hook = renderHook(({ history, tools }) => useChapterSession(
    services as unknown as Parameters<typeof useChapterSession>[0], 'isolated', noop, noop, noop, noop, legacy ? undefined : {threshold,history,tools},
  ), { initialProps: { history:false, tools:false } })
  const load = async (explicit=false) => act(async () => {
    const session = hook.result.current
    session.switchBook(chapter.bookId)
    session.installChapter(chapter)
    await session.loadChapterParts(chapter,session.selectionToken.current,explicit ? target : undefined)
  })
  return {...hook, ...services, load}
}

it('does not expand a segmented chapter for hidden panels or an empty list', async () => {
  const h = setup()
  await h.load()
  await act(async () => h.result.current.refreshAfterSave(chapter.bookId, chapter.id))
  expect(h.listRevisions).not.toHaveBeenCalled()
  expect(h.undoInfo).not.toHaveBeenCalled()
  expect(h.redoInfo).not.toHaveBeenCalled()
  expect(h.listDrafts).toHaveBeenCalledTimes(1)
  expect(h.draftReviews.read).not.toHaveBeenCalled()
  await act(async () => h.rerender({tools:true,history:false}))
  expect(h.result.current.undo?.canUndo).toBe(true)
  expect(h.listRevisions).not.toHaveBeenCalled()
  await act(async () => h.rerender({tools:false,history:true}))
  expect(h.result.current.undo).toBeNull()
  expect(h.result.current.revisions).toEqual([row])
})

it('discards a late reply after close and filters other chapters on reopen', async () => {
  const h = setup()
  await h.load()
  const gate = Promise.withResolvers<RevisionRecord[]>()
  h.listRevisions.mockReturnValueOnce(gate.promise)
  h.rerender({tools:false,history:true})
  expect(h.result.current.chapterParts.revisions).toBe('loading')
  h.rerender({tools:false,history:false})
  await act(async () => gate.resolve([row]))
  expect(h.result.current.revisions).toEqual([])
  h.listRevisions.mockRejectedValueOnce(new Error('read'))
  await act(async () => h.rerender({tools:false,history:true}))
  expect(h.result.current.chapterParts.revisions).toBe('failed')
  h.rerender({tools:false,history:false})
  h.listRevisions.mockResolvedValueOnce([row,{...row, chapterId:'elsewhere'}])
  await act(async () => h.rerender({tools:false,history:true}))
  expect(h.result.current.revisions).toEqual([row])
  expect(h.result.current.chapterParts.revisions).toBeUndefined()
})

it('uses only the verified review to present a draft and never writes on probe failure', async () => {
  const h = setup()
  h.listDrafts.mockResolvedValueOnce([{...draft, content:'unverified'}])
  await h.load()
  expect(h.result.current.drafts).toEqual([draft])
  h.listDrafts.mockRejectedValueOnce(new Error('read'))
  await h.load()
  expect(h.result.current.chapterParts.drafts).toBe('failed')
  expect(h.result.current.drafts).toEqual([])
  expect(h.writeChapter).not.toHaveBeenCalled()
})

it('a named draft must have its full review even without a prior list', async () => {
  const h = setup()
  await h.load(true)
  expect(h.listDrafts).not.toHaveBeenCalled()
  expect(h.draftReviews.read).toHaveBeenCalledTimes(1)
  expect(h.result.current.drafts).toEqual([draft])
})

// The five-character result also covers switching into segmented mode on save.
it.each([[3,1800,0],[4,1800,1],[6,1800,2]])('debounces committed edits at threshold %i',async (threshold,ms,historyReads) => {
  vi.useFakeTimers()
  const h = setup(threshold)
  await h.load()
  expect(h.listRevisions).toHaveBeenCalledTimes(threshold<=chapter.content.length?0:1)
  act(()=>h.result.current.onEdit('归舟灯火'))
  await act(async()=>vi.advanceTimersByTimeAsync(ms-1).then(noop))
  expect(h.writeChapter).not.toHaveBeenCalled()
  act(()=>h.result.current.onEdit('归舟灯火明'))
  await act(async()=>vi.advanceTimersByTimeAsync(ms-1).then(noop))
  expect(h.writeChapter).not.toHaveBeenCalled()
  await act(async()=>vi.advanceTimersByTimeAsync(1).then(noop))
  expect(h.writeChapter).toHaveBeenCalledExactlyOnceWith('novel','first','归舟灯火明',2)
  expect(h.result.current.chapter?.revision).toBe(3)
  expect(h.listRevisions).toHaveBeenCalledTimes(historyReads)
})

it('preserves eager readers when a platform does not request segmented panels', async () => {
  const h = setup(1,true)
  await h.load()
  expect(h.listRevisions).toHaveBeenCalledTimes(1)
  expect(h.undoInfo).toHaveBeenCalledTimes(1)
  expect(h.draftReviews.read).toHaveBeenCalledTimes(1)
  expect(h.listDrafts).not.toHaveBeenCalled()
})

it('rejects missing, shifted and corrupted save proofs before adopting the submitted prose', async () => {
  vi.stubGlobal('crypto', webcrypto)
  try {
    const text = '风'.repeat(131071) + '🌊\ud800尾'
    const blocks = [text.slice(0, 131072), text.slice(131072)].map(part =>
      createHash('sha256').update(part, 'utf16le').digest('hex'))
    const { content: _, ...meta } = chapter
    const proof = { receipt: 'utf16le-v1' as const, chapter: meta, blocks, size: text.length }
    const check = (reply: Parameters<typeof checkedChapter>[0]) => checkedChapter(reply, 'novel', 'first', 1, text)
    const remote = Promise.withResolvers<typeof proof>()
    const saved = checkedChapter(remote.promise, 'novel', 'first', 1, text, true)
    remote.resolve(proof)
    expect((await saved).content === text).toBe(true)
    await expect(checkedChapter(Promise.reject(new Error('lost')), 'novel', 'first', 1, text, true))
      .rejects.toThrow('lost')
    expect((await check(proof)).content === text).toBe(true)
    expect((await check({ ...chapter, content: text })).content === text).toBe(true)
    for (const bad of [
      { ...chapter, content: text + '错' }, { ...proof, chapter: { ...meta, id: 'other' } },
      { ...proof, chapter: { ...meta, revision: 5 } }, { ...proof, chapter: { ...meta, bookId: 'other' } },
      { ...proof, size: text.length - 1 }, { ...proof, blocks: blocks.slice(1) },
      { ...proof, blocks: blocks.slice().reverse() }, { ...proof, blocks: [blocks[0]!, '0'.repeat(64)] },
    ]) await expect(check(bad)).rejects.toThrow()
  } finally { vi.unstubAllGlobals() }
})

it('keeps typing received while a confirmed segmented save is still in flight', async () => {
  vi.useFakeTimers()
  const h = setup()
  await h.load()
  const first = Promise.withResolvers<Chapter>()
  h.writeChapter.mockImplementationOnce(() => first.promise)
  act(() => h.result.current.onEdit('第一稿'))
  await act(async () => { await vi.advanceTimersByTimeAsync(1800) })
  act(() => h.result.current.onEdit('第一稿和续写'))
  await act(async () => { first.resolve({...chapter, revision:3, content:'第一稿', wordCount:3}) })
  expect(h.result.current.chapter?.revision).toBe(3)
  expect(h.result.current.chapter?.content).toBe('第一稿')
  expect(h.result.current.content).toBe('第一稿和续写')
  h.writeChapter.mockResolvedValueOnce({...chapter, revision:4, content:'第一稿和续写', wordCount:6})
  await act(async () => { await vi.advanceTimersByTimeAsync(1800) })
  expect(h.writeChapter).toHaveBeenLastCalledWith('novel','first','第一稿和续写',3)
  expect(h.result.current.chapter?.revision).toBe(4)
  expect(h.result.current.chapter?.wordCount).toBe(6)
})

it('refuses to publish a same-length but different received chapter', async () => {
  vi.useFakeTimers()
  const h = setup()
  await h.load()
  h.writeChapter.mockResolvedValueOnce({...chapter, revision:3, content:'另一稿'})
  act(() => h.result.current.onEdit('本地稿'))
  await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
  expect(h.result.current.chapter?.revision).toBe(2)
  expect(h.result.current.content).toBe('本地稿')
  expect(h.result.current.saveReview?.sent).toBe('本地稿')
  expect(h.writeChapter).toHaveBeenCalledTimes(1)
})

it('encodes distant insertions without transporting the middle and falls back on a wholesale replacement', async () => {
  vi.stubGlobal('crypto', webcrypto)
  try {
    const content = '山'.repeat(1000000) + '水'.repeat(1200000) + '🌊\udc00'
    const base = { ...chapter, content }
    for (const text of ['灯' + content.slice(1,-2) + '雪', content.slice(0, 32) + '新句' + content.slice(32,-2) + '。', content + '尾']) {
      const delta = await chapterDelta(base, text)
      expect(JSON.stringify(delta).length).toBeLessThan(4000)
      let next = content
      for (const change of [...delta!.changes].reverse()) {
        next = next.slice(0, change.start) + change.text + next.slice(change.end)
      }
      expect(next === text).toBe(true)
    }
    const blocks = (await chapterDelta(base, content + '首'))!.blocks
    const { content: _, ...meta } = base
    const confirmed = await checkedChapter({ chapter: { ...meta, revision: 3 }, blocks, size: content.length,
      receipt: 'utf16le-v1' }, base.bookId, base.id, 2, content)
    const cached = await chapterDelta(confirmed, content + '续')
    cached!.blocks[0] = 'changed'
    expect((await chapterDelta(confirmed, content + '末'))!.blocks).toEqual(blocks)
    const repeated = Array.from({ length: 1200 }, (_, i) => String.fromCharCode(0x4e00 + i).repeat(1000)).join('')
    const shifted = repeated.slice(0, 25000) + '🌊' + repeated.slice(25001, 1100000) + '山' + repeated.slice(1100001)
    const delta = await chapterDelta({ ...chapter, content: repeated }, shifted)
    expect(delta?.changes.length).toBe(2)
    let patched = repeated
    for (const change of [...delta!.changes].reverse()) {
      patched = patched.slice(0, change.start) + change.text + patched.slice(change.end)
    }
    expect(patched === shifted).toBe(true)
    expect(await chapterDelta(base, '竹'.repeat(content.length))).toBeUndefined()
    expect(await chapterDelta(chapter, '短章')).toBeUndefined()
  } finally { vi.unstubAllGlobals() }
})

it('only fetches the full review when a compact probe finds a proposal', async () => {
  const probe = vi.fn(async () => false)
  const h = setup(3, false, probe)
  await h.load()
  expect(probe).toHaveBeenCalledWith('novel', 'first')
  expect(h.listDrafts).not.toHaveBeenCalled()
  expect(h.draftReviews.read).not.toHaveBeenCalled()
  probe.mockResolvedValue(true)
  await h.load()
  expect(h.listDrafts).not.toHaveBeenCalled()
  expect(h.draftReviews.read).toHaveBeenCalledTimes(1)
})

it('binds compact decisions to the exact reviewed text and the new revision', async () => {
  vi.stubGlobal('crypto', webcrypto)
  try {
    const text = '星'.repeat(131071) + '🌊\udc00' + '风'.repeat(920000)
    const accept = (fault: string) => confirmProposal('novel', 'proposed', 'first', 2, text, 'apply', async proof => ({
      ...proof, receipt: 'utf16le-v1',
      blocks: fault === 'digest' ? proof.blocks.slice().reverse() : proof.blocks,
      draft: { ...draft, status: 'applied', appliedRevision: 3 },
      chapter: { ...chapter, revision: fault === 'revision' ? 4 : 3 },
    }))
    expect((await accept('')).chapter?.content === text).toBe(true)
    await expect(accept('digest')).rejects.toThrow()
    await expect(accept('revision')).rejects.toThrow()
    const result = await confirmProposal('novel','proposed','first',2,text,'discard', async proof => ({
      ...proof, receipt: 'utf16le-v1', draft: { ...draft, status:'discarded' },
    }))
    expect(result.chapter).toBeUndefined()
    expect(result.draft.content === text).toBe(true)
  } finally { vi.unstubAllGlobals() }
})

it('shows headers alone, waits for a complete review and refuses a substituted proposal', async () => {
  vi.stubGlobal('crypto', webcrypto)
  try {
    const tag = createHash('sha256').update(draft.content, 'utf16le').digest('hex')
    const { content, ...metadata } = draft
    const descriptor = { ...metadata, revision: chapter.revision, tag, size: content.length }
    const h = setup(3, false, undefined, async () => [descriptor])
    await h.load()
    expect(h.result.current.previews).toEqual([descriptor])
    expect(h.result.current.drafts).toEqual([])
    expect(h.draftReviews.read).not.toHaveBeenCalled()
    expect(h.listDrafts).not.toHaveBeenCalled()
    h.draftReviews.read.mockResolvedValueOnce({ drafts: [{...draft, content:'别稿'}], chapter, originals: [] })
    await act(async () => h.result.current.openProposal(descriptor))
    await vi.waitFor(() => expect(h.result.current.chapterParts.drafts).toBe('failed'))
    expect(h.result.current.drafts).toEqual([])
    await act(async () => h.result.current.openProposal(descriptor))
    await vi.waitFor(() => expect(h.result.current.drafts).toEqual([draft]))
    expect(h.result.current.previews).toEqual([])
  } finally { vi.unstubAllGlobals() }
})
