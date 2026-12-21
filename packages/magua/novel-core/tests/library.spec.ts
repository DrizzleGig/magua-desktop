import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { countWords, hashContent, NovelConflictError, NovelError, NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-novel-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('NovelLibrary', () => {

  it('keeps a single durable decision across concurrent sessions, undo, redo and restart', async () => {
    const library = await makeLibrary()
    const peer = await NovelLibrary.open(library.root)
    const { id } = await library.createBook({ title: '双会话' })
    const chapter = await library.createChapter(id, { title: '第一章' })
    const draft = await library.proposeDraft(id, chapter.id, { content: '采纳正文', baseRevision: 1 })
    const input = [id, draft.id, chapter.id, draft.baseRevision, draft.content] as const
    const attempts = await Promise.allSettled([library.applyDraft(...input), peer.applyDraft(...input), peer.discardDraft(...input)])
    expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    const restored = await NovelLibrary.open(library.root)
    const applied = await restored.readDraftReviews(id, chapter.id)
    expect(applied.drafts).toEqual([{ ...draft, status: 'applied', appliedRevision: 2 }])
    expect(applied.originals).toEqual([{ revision: 1, content: '' }])
    await restored.undoAgentChange(id, chapter.id, 2)
    const next = await NovelLibrary.open(library.root)
    const undone = await next.readDraftReviews(id, chapter.id)
    expect(undone.restoration).toEqual({ source: 'undo', revision: 1 })
    expect(undone.chapter).toMatchObject({ content: '', revision: 3 })
    expect(undone.drafts).toEqual(applied.drafts)
    await expect(next.applyDraft(...input)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
    await expect(next.discardDraft(...input)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
    await expect(next.undoAgentChange(id, chapter.id, 2)).rejects.toThrow(NovelConflictError)
    await next.redoAgentChanges(id, chapter.id, 3)
    const last = await NovelLibrary.open(library.root)
    expect(await last.readDraftReviews(id, chapter.id)).toMatchObject({
      chapter: { content: draft.content, revision: 4 }, restoration: { source: 'redo', revision: 2 },
      drafts: applied.drafts,
    })
    await expect(last.redoAgentChanges(id, chapter.id, 3)).rejects.toThrow(NovelConflictError)
    expect((await last.listRevisions(id, chapter.id)).map(item => item.source)).toEqual(['agent', 'undo', 'redo'])
  })

  it('does not discard a revived proposal when its accepted revision is already in history', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '保留两边' })
    const chapter = await library.createChapter(id, { title: '正文' })
    const draft = await library.proposeDraft(id, chapter.id, { content: '一稿', baseRevision: 1 })
    const input = [id, draft.id, chapter.id, 1, draft.content] as const
    await library.applyDraft(...input)
    const file = join(library.root, 'books', id, 'drafts', draft.id + '.json')
    const prior = JSON.stringify(draft)
    await writeFile(file, prior)
    const reopened = await NovelLibrary.open(library.root)
    await expect(reopened.discardDraft(...input)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(reopened.readDraftReviews(id, chapter.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await readFile(file, 'utf8')).toBe(prior)
    expect(await reopened.listRevisions(id, chapter.id)).toHaveLength(1)
  })

  it('retains an unambiguous discard without writing any revision after restart', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '丢弃' })
    const chapter = await library.createChapter(id, { title: '序' })
    const draft = await library.proposeDraft(id, chapter.id, { content: '旧备选', baseRevision: 1 })
    const input = [id, draft.id, chapter.id, 1, draft.content] as const
    await library.discardDraft(...input)
    const next = await NovelLibrary.open(library.root)
    await expect(next.discardDraft(...input)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
    await expect(next.applyDraft(...input)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
    expect((await next.readDraftReviews(id, chapter.id)).drafts).toEqual([{ ...draft, status: 'discarded' }])
    expect(await next.readChapter(id, chapter.id)).toEqual(chapter)
    expect(await next.listRevisions(id, chapter.id)).toEqual([])
  })

  it('reads the draft baseline separately from a later author version, including empty prose', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '雁来' })
    const chapter = await library.createChapter(book.id, { title: '序' })
    const a = await library.proposeDraft(book.id, chapter.id, { content: '初稿', baseRevision: 1 })
    await library.proposeDraft(book.id, chapter.id, { content: '另一稿', baseRevision: 1 })
    await library.writeChapter(book.id, chapter.id, { content: '作者稿', baseRevision: 1, source: 'author' })
    const state = await library.readDraftReviews(book.id, chapter.id)
    expect(state.chapter).toMatchObject({ revision: 2, content: '作者稿' })
    expect(state.bookTitle).toBe('雁来')
    expect(state.drafts).toHaveLength(2)
    expect(state.originals).toEqual([{ revision: 1, content: '' }])
    await expect(library.applyDraft(book.id, a.id, chapter.id, 1, a.content)).rejects.toThrow(NovelConflictError)
    await expect(library.readDraftReviews(book.id, 'absent')).rejects.toThrow()
  })

  it('never presents altered author snapshots as the reviewed original', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '只读比对' })
    const chapter = await library.createChapter(id, { title: '正文' })
    const draft = await library.proposeDraft(id, chapter.id, { content: '候选', baseRevision: 1 })
    await library.writeChapter(id, chapter.id, { content: '已保存', baseRevision: 1, source: 'author' })
    const file = join(library.root, 'books', id, 'snapshots', chapter.id, 'author-2.json')
    const tampered = JSON.stringify({
      version: 1, bookId: id, chapterId: chapter.id, revision: 2, at: chapter.updatedAt,
      content: '不属于此版本', contentHash: hashContent('不属于此版本'),
    })
    await writeFile(file, tampered)
    const state = await library.readDraftReviews(id, chapter.id)
    expect(state.originals).toEqual([])
    expect(state.drafts).toEqual([draft])
    expect(state.chapter.content).toBe('已保存')
    expect(await readFile(file, 'utf8')).toBe(tampered)
  })

  it('refuses duplicate candidate identities without normalizing either file', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '重复副本' })
    const chapter = await library.createChapter(id, { title: '正文' })
    const draft = await library.proposeDraft(id, chapter.id, { content: '原候选', baseRevision: 1 })
    const file = join(library.root, 'books', id, 'drafts', 'copy.json')
    const duplicate = JSON.stringify({ ...draft, content: '另一份' })
    await writeFile(file, duplicate)
    await expect(library.readDraftReviews(id, chapter.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await readFile(file, 'utf8')).toBe(duplicate)
    expect(await library.listDrafts(id, chapter.id)).toHaveLength(2)
    expect(await library.listRevisions(id, chapter.id)).toEqual([])
  })

  it('keeps a pending journal untouched during passive draft review', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '未完成' })
    const chapter = await library.createChapter(book.id, { title: '序' })
    const file = join(library.root, 'books', book.id, '.commit.json')
    await writeFile(file, 'null')
    await expect(library.readDraftReviews(book.id, chapter.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await readFile(file, 'utf8')).toBe('null')
    expect((await library.readChapter(book.id, chapter.id)).revision).toBe(1)
  })

  it('creates a book and ordered chapters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜', author: '作者' })
    expect(book.title).toBe('长夜')
    expect(book.chapterCount).toBe(0)

    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    expect(first.order).toBe(1)
    expect(second.order).toBe(2)

    const books = await library.listBooks()
    expect(books).toHaveLength(1)
    expect(books[0]?.chapterCount).toBe(2)
    expect((await library.listChapters(book.id)).map(chapter => chapter.title)).toEqual(['第一章', '第二章'])
  })

  it('rejects a stale write and keeps the committed prose', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })

    const committed = await library.writeChapter(book.id, chapter.id, {
      content: '第一版。',
      baseRevision: chapter.revision,
      source: 'author',
    })
    expect(committed.revision).toBe(2)
    expect(committed.wordCount).toBe(4)

    const failure = library.writeChapter(book.id, chapter.id, {
      content: '过期版本。',
      baseRevision: 1,
      source: 'author',
    })
    await expect(failure).rejects.toBeInstanceOf(NovelConflictError)
    await expect(failure).rejects.toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: 2 })
    expect((await library.readChapter(book.id, chapter.id)).content).toBe('第一版。')
  })

  it('applies a candidate draft only at its base revision', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })

    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: '候选正文。',
      baseRevision: chapter.revision,
    })
    const applied = await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    expect(applied.chapter.revision).toBe(2)
    expect(applied.chapter.content).toBe('候选正文。')
    expect(applied.draft.status).toBe('applied')
    expect(applied.draft.appliedRevision).toBe(2)

    const stale = await library.proposeDraft(book.id, chapter.id, {
      content: '过期候选。',
      baseRevision: 1,
    }).catch(error => error)
    expect(stale).toBeInstanceOf(NovelConflictError)
    expect((stale as NovelConflictError).currentRevision).toBe(2)
  })

  it('detects a draft that became stale before application', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })

    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: '候选正文。',
      baseRevision: 1,
    })
    await library.writeChapter(book.id, chapter.id, {
      content: '作者先改了。',
      baseRevision: 1,
      source: 'author',
    })

    const failure = library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    await expect(failure).rejects.toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: 2 })
    const unchanged = await library.readChapter(book.id, chapter.id)
    expect(unchanged.content).toBe('作者先改了。')
    expect(unchanged.revision).toBe(2)
    expect(await library.listDrafts(book.id, chapter.id)).toEqual([
      expect.objectContaining({
        id: draft.id,
        status: 'proposed',
        baseRevision: 1,
        content: '候选正文。',
      }),
    ])
  })

  it('undoes the latest agent change and restores the pre-AI prose', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '作者原文。',
      baseRevision: 1,
      source: 'author',
    })
    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: 'AI 改写。',
      baseRevision: 2,
    })
    const applied = await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    expect(applied.chapter.revision).toBe(3)

    const info = await library.undoInfo(book.id, chapter.id)
    expect(info).toMatchObject({
      canUndo: true,
      currentRevision: 3,
      targetRevision: 2,
      source: 'agent',
    })
    const undone = await library.undoAgentChange(book.id, chapter.id, 3)
    expect(undone.chapter.revision).toBe(4)
    expect(undone.chapter.content).toBe('作者原文。')
    expect(undone.restoredRevision).toBe(2)
    const revisions = await library.listRevisions(book.id, chapter.id)
    expect(revisions.find(record => record.revision === 4)).toMatchObject({
      source: 'undo',
      undoneRevision: 3,
      restoredRevision: 2,
      undoneDraftId: draft.id,
    })
    expect((await library.undoInfo(book.id, chapter.id)).canUndo).toBe(false)

    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({
      canRedo: true,
      currentRevision: 4,
      targetRevision: 3,
      source: 'undo',
    })
    const redone = await library.redoAgentChanges(book.id, chapter.id, 4)
    expect(redone.chapter.revision).toBe(5)
    expect(redone.chapter.content).toBe('AI 改写。')
    expect(redone.restoredRevision).toBe(3)
    const redoneRevisions = await library.listRevisions(book.id, chapter.id)
    expect(redoneRevisions.find(record => record.revision === 5)).toMatchObject({ source: 'redo' })
    expect((await library.redoInfo(book.id, chapter.id)).canRedo).toBe(false)
  })

  it('undoes and redoes consecutive agent revisions one step at a time', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '作者原文。', baseRevision: 1, source: 'author' })
    for (const content of ['AI 一。', 'AI 二。', 'AI 三。']) {
      const baseRevision = (await library.readChapter(book.id, chapter.id)).revision
      const draft = await library.proposeDraft(book.id, chapter.id, { content, baseRevision })
      await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    }

    const first = await library.undoAgentChange(book.id, chapter.id, 5)
    expect(first.chapter.revision).toBe(6)
    expect(first.chapter.content).toBe('AI 二。')
    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: true,
      canBatch: false,
      targetRevision: 3,
    })

    const second = await library.undoAgentChange(book.id, chapter.id, 6)
    expect(second.chapter.content).toBe('AI 一。')
    const third = await library.undoAgentChange(book.id, chapter.id, 7)
    expect(third.chapter.content).toBe('作者原文。')
    expect((await library.undoInfo(book.id, chapter.id)).canUndo).toBe(false)

    const redoA = await library.redoAgentChanges(book.id, chapter.id, 8)
    expect(redoA.chapter.content).toBe('AI 一。')
    expect(redoA.restoredRevision).toBe(3)
    const redoB = await library.redoAgentChanges(book.id, chapter.id, 9)
    expect(redoB.chapter.content).toBe('AI 二。')
    const redoC = await library.redoAgentChanges(book.id, chapter.id, 10)
    expect(redoC.chapter.content).toBe('AI 三。')
    expect((await library.redoInfo(book.id, chapter.id)).canRedo).toBe(false)

    const back = await library.undoAgentChange(book.id, chapter.id, 11)
    expect(back.chapter.content).toBe('AI 二。')
    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({ canRedo: true, targetRevision: 5 })
    const forward = await library.redoAgentChanges(book.id, chapter.id, 12)
    expect(forward.chapter.content).toBe('AI 三。')
  })

  it('redoes a batch undo one revision at a time', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '作者原文。', baseRevision: 1, source: 'author' })
    for (const content of ['AI 一。', 'AI 二。', 'AI 三。']) {
      const baseRevision = (await library.readChapter(book.id, chapter.id)).revision
      const draft = await library.proposeDraft(book.id, chapter.id, { content, baseRevision })
      await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    }

    const undone = await library.undoAgentChanges(book.id, chapter.id, 5, 3)
    expect(undone.chapter.content).toBe('作者原文。')
    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({
      canRedo: true,
      targetRevision: 3,
    })

    const first = await library.redoAgentChanges(book.id, chapter.id, 6)
    expect(first.chapter.content).toBe('AI 一。')
    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({ targetRevision: 4 })
    const second = await library.redoAgentChanges(book.id, chapter.id, 7)
    expect(second.chapter.content).toBe('AI 二。')
    const third = await library.redoAgentChanges(book.id, chapter.id, 8)
    expect(third.chapter.content).toBe('AI 三。')
    expect((await library.redoInfo(book.id, chapter.id)).canRedo).toBe(false)
  })

  it('refuses to redo after a later author edit', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '作者原文。', baseRevision: 1, source: 'author' })
    const draft = await library.proposeDraft(book.id, chapter.id, { content: 'AI 改写。', baseRevision: 2 })
    await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    await library.undoAgentChange(book.id, chapter.id, 3)
    await library.writeChapter(book.id, chapter.id, { content: '作者又改。', baseRevision: 4, source: 'author' })
    expect((await library.redoInfo(book.id, chapter.id)).canRedo).toBe(false)
    await expect(library.redoAgentChanges(book.id, chapter.id, 5)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('undoes a consecutive agent run back to the pre-AI prose', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '作者原文。',
      baseRevision: 1,
      source: 'author',
    })
    const draftA = await library.proposeDraft(book.id, chapter.id, { content: 'AI 一。', baseRevision: 2 })
    await library.applyDraft(book.id, draftA.id, chapter.id, draftA.baseRevision, draftA.content)
    const draftB = await library.proposeDraft(book.id, chapter.id, { content: 'AI 二。', baseRevision: 3 })
    await library.applyDraft(book.id, draftB.id, chapter.id, draftB.baseRevision, draftB.content)
    const draftC = await library.proposeDraft(book.id, chapter.id, { content: 'AI 三。', baseRevision: 4 })
    await library.applyDraft(book.id, draftC.id, chapter.id, draftC.baseRevision, draftC.content)

    const info = await library.undoInfo(book.id, chapter.id)
    expect(info).toMatchObject({
      canUndo: true,
      canBatch: true,
      currentRevision: 5,
      targetRevision: 4,
      batchTargetRevision: 2,
      batchCount: 3,
    })
    const undone = await library.undoAgentChanges(book.id, chapter.id, 5, 3)
    expect(undone.chapter.revision).toBe(6)
    expect(undone.chapter.content).toBe('作者原文。')
    expect(undone.restoredRevision).toBe(2)
    const record = (await library.listRevisions(book.id, chapter.id)).find(item => item.revision === 6)
    expect(record).toMatchObject({
      source: 'undo',
      undoneRevision: 5,
      restoredRevision: 2,
      undoneCount: 3,
      undoneDraftId: draftC.id,
      undoneDraftIds: [draftC.id, draftB.id, draftA.id],
    })
  })

  it('rejects a batch that crosses an author revision', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: 'A。', baseRevision: 1, source: 'author' })
    const draft = await library.proposeDraft(book.id, chapter.id, { content: 'B。', baseRevision: 2 })
    await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    await library.writeChapter(book.id, chapter.id, { content: 'C。', baseRevision: 3, source: 'author' })
    const draft2 = await library.proposeDraft(book.id, chapter.id, { content: 'D。', baseRevision: 4 })
    await library.applyDraft(book.id, draft2.id, chapter.id, draft2.baseRevision, draft2.content)

    const info = await library.undoInfo(book.id, chapter.id)
    expect(info.batchCount).toBe(1)
    expect(info.canBatch).toBe(false)
    await expect(library.undoAgentChanges(book.id, chapter.id, 5, 2)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
  })

  it('rejects a batch when the target snapshot is missing', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: 'A。', baseRevision: 1, source: 'author' })
    for (const content of ['B。', 'C。']) {
      const baseRevision = (await library.readChapter(book.id, chapter.id)).revision
      const draft = await library.proposeDraft(book.id, chapter.id, { content, baseRevision })
      await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    }
    await rm(join(library.root, 'books', book.id, 'snapshots', chapter.id, '2.json'))
    const info = await library.undoInfo(book.id, chapter.id)
    expect(info.canBatch).toBe(false)
    await expect(library.undoAgentChanges(book.id, chapter.id, 4, 2)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
  })

  it('rejects undo when the chapter moved past the viewed revision', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '作者原文。',
      baseRevision: 1,
      source: 'author',
    })
    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: 'AI 改写。',
      baseRevision: 2,
    })
    await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    await expect(library.undoAgentChange(book.id, chapter.id, 2)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
      currentRevision: 3,
    })
  })

  it('keeps agent undo off an author revision and reports a missing snapshot', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '作者原文。',
      baseRevision: 1,
      source: 'author',
    })
    const authorInfo = await library.undoInfo(book.id, chapter.id)
    expect(authorInfo.canUndo).toBe(false)
    expect(authorInfo.canUndoAuthor).toBe(true)
    expect(authorInfo.authorTargetRevision).toBe(1)

    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: 'AI 改写。',
      baseRevision: 2,
    })
    await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    await rm(join(library.root, 'books', book.id, 'snapshots', chapter.id, '2.json'))
    const missing = await library.undoInfo(book.id, chapter.id)
    expect(missing.canUndo).toBe(false)
    expect(missing.reason).toContain('快照')
    await expect(library.undoAgentChange(book.id, chapter.id, 3)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
  })

  it('undoes and redoes the latest author save', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, chapter.id, { content: '第二稿。', baseRevision: 2, source: 'author' })

    const info = await library.undoInfo(book.id, chapter.id)
    expect(info).toMatchObject({
      canUndo: false,
      canUndoAuthor: true,
      authorTargetRevision: 2,
      currentRevision: 3,
      source: 'author',
    })
    const undone = await library.undoAuthorChange(book.id, chapter.id, 3)
    expect(undone.chapter.revision).toBe(4)
    expect(undone.chapter.content).toBe('第一稿。')
    expect(undone.restoredRevision).toBe(2)
    expect((await library.listRevisions(book.id, chapter.id)).find(record => record.revision === 4)).toMatchObject({
      source: 'undo',
      undoneRevision: 3,
      restoredRevision: 2,
    })

    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({
      canRedo: true,
      targetRevision: 3,
      source: 'undo',
    })
    const redone = await library.redoAgentChanges(book.id, chapter.id, 4)
    expect(redone.chapter.revision).toBe(5)
    expect(redone.chapter.content).toBe('第二稿。')
    expect(redone.restoredRevision).toBe(3)
    const undoneAgain = await library.undoAuthorChange(book.id, chapter.id, 5)
    expect(undoneAgain.chapter.content).toBe('第一稿。')
    expect(undoneAgain.restoredRevision).toBe(2)
  })

  it('undoes and redoes a mixed author and AI chain one step at a time', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '作者第一稿。', baseRevision: 1, source: 'author' })
    const first = await library.proposeDraft(book.id, chapter.id, { content: 'AI 第二稿。', baseRevision: 2 })
    await library.applyDraft(book.id, first.id, chapter.id, first.baseRevision, first.content)
    await library.writeChapter(book.id, chapter.id, { content: '作者第三稿。', baseRevision: 3, source: 'author' })
    const second = await library.proposeDraft(book.id, chapter.id, { content: 'AI 第四稿。', baseRevision: 4 })
    await library.applyDraft(book.id, second.id, chapter.id, second.baseRevision, second.content)

    // The author save at r4 ends the agent run, so only one AI step is offered.
    const atAgentHead = await library.undoInfo(book.id, chapter.id)
    expect(atAgentHead).toMatchObject({
      canUndo: true,
      batchCount: 1,
      targetRevision: 4,
      source: 'agent',
    })
    expect(atAgentHead.canBatch).not.toBe(true)

    const firstUndo = await library.undoAgentChange(book.id, chapter.id, 5)
    expect(firstUndo.chapter.revision).toBe(6)
    expect(firstUndo.restoredRevision).toBe(4)
    expect(firstUndo.chapter.content).toBe('作者第三稿。')

    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: false,
      canUndoAuthor: true,
      authorTargetRevision: 3,
      source: 'author',
    })
    const secondUndo = await library.undoAuthorChange(book.id, chapter.id, 6)
    expect(secondUndo.chapter.content).toBe('AI 第二稿。')
    expect(secondUndo.restoredRevision).toBe(3)

    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: true,
      targetRevision: 2,
      source: 'undo',
    })
    const thirdUndo = await library.undoAgentChange(book.id, chapter.id, 7)
    expect(thirdUndo.chapter.content).toBe('作者第一稿。')
    expect(thirdUndo.restoredRevision).toBe(2)

    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndoAuthor: true,
      authorTargetRevision: 1,
    })
    const fourthUndo = await library.undoAuthorChange(book.id, chapter.id, 8)
    expect(fourthUndo.chapter.content).toBe('')
    expect(fourthUndo.restoredRevision).toBe(1)
    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: false,
      reason: '没有更早的版本可撤销',
    })
    expect((await library.listRevisions(book.id, chapter.id)).find(record => record.revision === 9)?.redoRevisions)
      .toEqual([2, 3, 4, 5])

    const redoContents: string[] = []
    for (let revision = 9; ; revision += 1) {
      const info = await library.redoInfo(book.id, chapter.id)
      if (info.canRedo !== true) break
      const redone = await library.redoAgentChanges(book.id, chapter.id, revision)
      redoContents.push(redone.chapter.content)
    }
    expect(redoContents).toEqual(['作者第一稿。', 'AI 第二稿。', '作者第三稿。', 'AI 第四稿。'])
    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({ canRedo: false })
  })

  it('stops a batch undo at the latest author save', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '作者第一稿。', baseRevision: 1, source: 'author' })
    const first = await library.proposeDraft(book.id, chapter.id, { content: 'AI 第二稿。', baseRevision: 2 })
    await library.applyDraft(book.id, first.id, chapter.id, first.baseRevision, first.content)
    const second = await library.proposeDraft(book.id, chapter.id, { content: 'AI 第三稿。', baseRevision: 3 })
    await library.applyDraft(book.id, second.id, chapter.id, second.baseRevision, second.content)

    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: true,
      canBatch: true,
      batchCount: 2,
      batchTargetRevision: 2,
    })
    const batched = await library.undoAgentChanges(book.id, chapter.id, 4, 2)
    expect(batched.chapter.content).toBe('作者第一稿。')
    expect(batched.restoredRevision).toBe(2)
    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: false,
      canUndoAuthor: true,
      authorTargetRevision: 1,
    })
  })

  it('undoes and redoes consecutive author saves one step at a time', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, chapter.id, { content: '第二稿。', baseRevision: 2, source: 'author' })
    await library.writeChapter(book.id, chapter.id, { content: '第三稿。', baseRevision: 3, source: 'author' })

    const first = await library.undoAuthorChange(book.id, chapter.id, 4)
    expect(first.chapter.content).toBe('第二稿。')
    expect(first.restoredRevision).toBe(3)
    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: false,
      canUndoAuthor: true,
      authorTargetRevision: 2,
      source: 'author',
    })

    const second = await library.undoAuthorChange(book.id, chapter.id, 5)
    expect(second.chapter.content).toBe('第一稿。')
    expect(second.restoredRevision).toBe(2)
    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndoAuthor: true,
      authorTargetRevision: 1,
    })

    const third = await library.undoAuthorChange(book.id, chapter.id, 6)
    expect(third.chapter.content).toBe('')
    expect(third.restoredRevision).toBe(1)
    expect((await library.undoInfo(book.id, chapter.id)).canUndoAuthor).not.toBe(true)
    expect((await library.listRevisions(book.id, chapter.id)).find(record => record.revision === 7)?.redoRevisions)
      .toEqual([2, 3, 4])

    const redoFirst = await library.redoAgentChanges(book.id, chapter.id, 7)
    expect(redoFirst.chapter.content).toBe('第一稿。')
    expect(redoFirst.restoredRevision).toBe(2)
    const redoSecond = await library.redoAgentChanges(book.id, chapter.id, 8)
    expect(redoSecond.chapter.content).toBe('第二稿。')
    const redoThird = await library.redoAgentChanges(book.id, chapter.id, 9)
    expect(redoThird.chapter.content).toBe('第三稿。')
    expect((await library.redoInfo(book.id, chapter.id)).canRedo).not.toBe(true)
    expect(await library.undoInfo(book.id, chapter.id)).toMatchObject({
      canUndo: false,
      canUndoAuthor: true,
      authorTargetRevision: 3,
      source: 'author',
    })
  })

  it('deletes a chapter and its revisions and sidecar records', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.createChapter(book.id, { title: '第三章' })
    await library.writeChapter(book.id, second.id, { content: '第二稿。', baseRevision: 1, source: 'author' })
    await library.addComment(book.id, second.id, { body: '这一章可以' })
    await library.rateChapter(book.id, second.id, { payoff: 4, prose: 5, hook: 3 })
    await library.recordDecision(book.id, second.id, { decision: 'approved' })
    await library.setContextOverrides(book.id, second.id, {
      materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [], focus: '陈默',
    })
    expect((await library.getBook(book.id)).wordCount).toBe(4)

    expect(await library.deleteChapter(book.id, second.id)).toBe(true)
    const remaining = await library.getBook(book.id)
    expect(remaining.chapterCount).toBe(2)
    expect(remaining.wordCount).toBe(0)
    expect((await library.listChapters(book.id)).map(chapter => chapter.title)).toEqual(['第一章', '第三章'])
    await expect(library.readChapter(book.id, second.id)).rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
    expect(await library.listComments(book.id)).toEqual([])
    expect(await library.listReviews(book.id)).toEqual([])
    expect(await library.listDecisions(book.id)).toEqual([])
    await expect(library.getContextOverrides(book.id, second.id)).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
    })
    await expect(library.deleteChapter(book.id, second.id)).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
    })
    expect((await library.listChapters(book.id))[0]?.id).toBe(first.id)
  })

  it('moves a chapter up or down without touching prose or revisions', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.createChapter(book.id, { title: '第三章' })
    await library.writeChapter(book.id, second.id, { content: '第二稿。', baseRevision: 1, source: 'author' })

    const moved = await library.moveChapter(book.id, second.id, -1)
    expect(moved.order).toBe(1)
    expect((await library.listChapters(book.id)).map(chapter => chapter.title))
      .toEqual(['第二章', '第一章', '第三章'])
    expect((await library.readChapter(book.id, second.id)).content).toBe('第二稿。')
    expect((await library.listChapters(book.id)).find(chapter => chapter.id === second.id)?.revision).toBe(2)

    await library.moveChapter(book.id, second.id, 1)
    expect((await library.listChapters(book.id)).map(chapter => chapter.title))
      .toEqual(['第一章', '第二章', '第三章'])
    await library.moveChapter(book.id, first.id, -1)
    expect((await library.listChapters(book.id))[0]?.title).toBe('第一章')
    await expect(library.moveChapter(book.id, second.id, 2)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
  })

  it('refreshes cached chapter order when mutations share one clock millisecond', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:00:00.000Z'))
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.createChapter(book.id, { title: '第三章' })
    await library.writeChapter(book.id, second.id, { content: '第二稿。', baseRevision: 1, source: 'author' })
    const moved = await library.moveChapter(book.id, second.id, -1)
    expect(moved.order).toBe(1)
    const chapters = await library.listChapters(book.id)
    expect(chapters.map(chapter => chapter.title)).toEqual(['第二章', '第一章', '第三章'])
    expect(chapters.find(chapter => chapter.id === second.id)).toMatchObject({ revision: 2, wordCount: 4 })
    expect(chapters.find(chapter => chapter.id === first.id)?.order).toBe(2)
  })

  it('renames a chapter without touching prose or revisions', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    const before = await library.listRevisions(book.id, chapter.id)

    const renamed = await library.renameChapter(book.id, chapter.id, '  新标题  ')
    expect(renamed.title).toBe('新标题')
    expect(renamed.content).toBe('第一稿。')
    expect(renamed.revision).toBe(2)
    expect((await library.listChapters(book.id))[0]?.title).toBe('新标题')
    expect(await library.listRevisions(book.id, chapter.id)).toEqual(before)
    await expect(library.renameChapter(book.id, chapter.id, '   ')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
  })

  it('discards a proposed draft without touching prose', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const draft = await library.proposeDraft(book.id, chapter.id, { content: '候选', baseRevision: 1 })

    const discarded = await library.discardDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    expect(discarded.status).toBe('discarded')
    expect((await library.readChapter(book.id, chapter.id)).content).toBe('')
    await expect(library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)).rejects.toBeInstanceOf(NovelError)
  })

  it('persists across reopen and appends revision records', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-novel-'))
    roots.push(root)
    const library = await NovelLibrary.open(root)
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一版。', baseRevision: 1, source: 'author' })

    const reopened = await NovelLibrary.open(root)
    expect((await reopened.listBooks())[0]?.title).toBe('长夜')
    expect((await reopened.readChapter(book.id, chapter.id)).content).toBe('第一版。')

    const revisions = await reopened.listRevisions(book.id, chapter.id)
    expect(revisions).toHaveLength(1)
    expect(revisions[0]).toMatchObject({ revision: 2, source: 'author' })
    expect(revisions[0]?.contentHash).toHaveLength(64)
  })

  it('counts CJK prose per character and ignores whitespace', () => {
    expect(countWords('你好，世界\nhello world')).toBe(15)
    expect(countWords('   ')).toBe(0)
  })

  it('stores creative notes by kind', async () => {
    const library = await makeLibrary()
    const note = await library.createMaterial({ title: '素材' })
    expect(note.kind).toBe('note')
    const voice = await library.createMaterial({ title: '冷调短句', kind: 'voice' })
    const memory = await library.createMaterial({ title: '人物：林晚', kind: 'memory' })
    expect((await library.listMaterials()).map(item => item.kind)).toEqual(['memory', 'voice', 'note'])
    expect((await library.updateMaterial(voice.id, { kind: 'canon' })).kind).toBe('canon')
    expect(memory.kind).toBe('memory')
    expect((await library.updateMaterial(memory.id, { pinned: true })).pinned).toBe(true)
    const archived = await library.updateMaterial(memory.id, { archived: true })
    expect(archived.archived).toBe(true)
    expect(archived.pinned).toBe(true)
  })

  it('rejects ids that could escape the book directory before file operations', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await expect(library.deleteBook('..')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.deleteBook('../another-book')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.readChapter(book.id, '../../book')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect((await library.listBooks()).map(item => item.id)).toEqual([book.id])
  })

  it.each(['create', 'rename', 'move', 'delete', 'delete-other', 'restore', 'book', 'archive'] as const)(
    'settles the whole book before %s, including writes from a second library', async operation => {
      const library = await makeLibrary()
      const { id } = await library.createBook({ title: '长夜' })
      const a = await library.createChapter(id, { title: 'A' })
      const b = await library.createChapter(id, { title: 'B' })
      const other = await NovelLibrary.open(library.root)
      const dir = join(library.root, 'books', id)
      const journal = join(dir, '.commit.json')
      const blocked = join(dir, 'revisions')
      if (operation === 'restore') await library.deleteChapter(id, b.id)
      const change = async () => {
        switch (operation) {
          case 'create': return other.createChapter(id, { title: 'C' })
          case 'rename': return other.renameChapter(id, a.id, '新章名')
          case 'move': return other.moveChapter(id, a.id, 1)
          case 'delete': return other.deleteChapter(id, a.id)
          case 'delete-other': return other.deleteChapter(id, b.id)
          case 'restore': return other.restoreChapter(id, b.id)
          case 'book': return other.renameBook(id, '新书名')
          case 'archive': return other.setBookArchived(id, true)
        }
      }
      await rm(blocked, { recursive: true, force: true })
      await writeFile(blocked, 'blocked')
      const input = { content: '甲稿', baseRevision: 1, source: 'author' as const }
      await expect(library.writeChapter(id, a.id, input)).rejects.toBeTruthy()
      const pending = await readFile(journal)
      const book = await readFile(join(dir, 'book.json'))
      await expect(change()).rejects.toBeTruthy()
      expect(await readFile(journal)).toEqual(pending)
      expect(await readFile(join(dir, 'book.json'))).toEqual(book)
      await rm(blocked)
      await change()
      await expect(readFile(journal)).rejects.toMatchObject({ code: 'ENOENT' })
      const confirmed = await other.listChapters(id)
      const last = confirmed.find(row => row.title === 'C') ?? confirmed.find(row => row.id === b.id) ?? confirmed[0]!
      await library.writeChapter(id, last.id, { ...input, baseRevision: last.revision, content: '后写的稿' })
      const reopened = await NovelLibrary.open(library.root)
      const rows = await reopened.listChapters(id)
      expect(rows.map(row => [row.id, row.title, row.order])).toEqual(confirmed.map(row => [row.id, row.title, row.order]))
      expect(rows.map(row => row.title)).toEqual({
        create: ['A', 'B', 'C'], rename: ['新章名', 'B'], move: ['B', 'A'], delete: ['B'],
        'delete-other': ['A'], restore: ['A', 'B'], book: ['A', 'B'], archive: ['A', 'B'],
      }[operation])
      const summary = (await reopened.listBooks())[0]!
      expect(summary.title).toBe(operation === 'book' ? '新书名' : '长夜')
      expect(Boolean(summary.archived)).toBe(operation === 'archive')
      expect(summary.chapterCount).toBe(rows.length)
      expect(summary.wordCount).toBe(rows.reduce((sum, row) => sum + row.wordCount, 0))
      expect(new Set(summary.chapterIds)).toEqual(new Set(rows.map(row => row.id)))
      expect((await reopened.listChapterTrash(id)).map(row => row.chapterId)).toEqual(
        operation === 'delete' ? [a.id] : operation === 'delete-other' ? [b.id] : [],
      )
      expect((await reopened.readChapter(id, last.id)).content).toBe('后写的稿')
      if (operation === 'delete') await reopened.restoreChapter(id, a.id)
      if (last.id !== a.id) expect((await reopened.readChapter(id, a.id)).content).toBe(input.content)
      expect((await reopened.listRevisions(id, a.id)).map(row => row.revision)).toEqual(last.id === a.id ? [2, 3] : [2])
    },
  )

  it.each(['book', 'chapter', 'draft', 'history', 'snapshot', 'journal'] as const)('preserves a divergent %s and its older journal without replay', async part => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '长夜' })
    const a = await library.createChapter(id, { title: 'A' })
    const draft = await library.proposeDraft(id, a.id, { baseRevision: 1, content: '候选' })
    const dir = join(library.root, 'books', id)
    const files = [
      join(dir, 'book.json'), join(dir, 'chapters', a.id + '.json'), join(dir, 'drafts', draft.id + '.json'),
      join(dir, 'revisions', a.id + '.jsonl'), join(dir, '.commit.json'), join(dir, 'snapshots', a.id, '1.json'),
    ] as const
    const blocked = join(dir, 'revisions')
    await rm(blocked, { recursive: true, force: true })
    await writeFile(blocked, 'blocked')
    await expect(library.applyDraft(id, draft.id, a.id, 1, draft.content)).rejects.toBeTruthy()
    await rm(blocked)
    await mkdir(blocked)
    const data = JSON.parse(await readFile(files[4], 'utf8')) as { revision: Record<string, unknown> }
    if (part === 'book') await writeFile(files[0], JSON.stringify({ ...(await library.listBooks())[0], title: '新书名' }))
    if (part === 'chapter') await writeFile(files[1], JSON.stringify({ ...a, title: '新章名' }))
    if (part === 'draft') await writeFile(files[2], JSON.stringify({ ...draft, status: 'discarded' }))
    if (part === 'journal') await writeFile(files[4], 'null')
    if (part === 'snapshot') await writeFile(files[5], JSON.stringify({ content: '另一份快照' }))
    if (part === 'history') await writeFile(files[3], JSON.stringify({ ...data.revision, source: 'author' }) + '\n')
    const snapshot = () => Promise.all(files.map(file => readFile(file, 'utf8').catch(() => null)))
    const before = await snapshot()
    await expect(library.recover(id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createChapter(id, { title: '不能写' })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(NovelLibrary.open(library.root)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await snapshot()).toEqual(before)
  })

  it('refuses to save into a chapter file outside the book index and preserves the file', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '长夜' })
    const dir = join(library.root, 'books', id)
    const book = await readFile(join(dir, 'book.json'))
    const orphan = await library.createChapter(id, { title: '未收录' })
    const path = join(dir, 'chapters', orphan.id + '.json')
    const bytes = await readFile(path)
    await writeFile(join(dir, 'book.json'), book)
    await expect(library.writeChapter(id, orphan.id, { content: '正文', baseRevision: 1, source: 'author' }))
      .rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
    expect(await readFile(path)).toEqual(bytes)
    await expect(readFile(join(dir, '.commit.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('recovers a journaled commit that stopped before every file was written', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-novel-'))
    roots.push(root)
    const library = await NovelLibrary.open(root)
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const at = new Date().toISOString()
    const content = '恢复稿。'
    const next = { ...chapter, content, revision: 2, wordCount: countWords(content), updatedAt: at }
    const record = {
      bookId: book.id,
      chapterId: chapter.id,
      revision: 2,
      contentHash: hashContent(content),
      previousContentHash: hashContent(chapter.content),
      at,
      source: 'author' as const,
    }
    const bookFile = JSON.parse(await readFile(join(root, 'books', book.id, 'book.json'), 'utf8')) as Record<string, unknown>
    await writeFile(join(root, 'books', book.id, '.commit.json'), `${JSON.stringify({
      version: 1,
      chapter: next,
      revision: record,
      book: { ...bookFile, wordCount: next.wordCount, updatedAt: at },
    })}\n`, 'utf8')

    const reopened = await NovelLibrary.open(root)
    expect((await reopened.readChapter(book.id, chapter.id)).content).toBe(content)
    expect((await reopened.listRevisions(book.id, chapter.id)).map(item => item.revision)).toEqual([2])
    expect((await reopened.listBooks())[0]?.wordCount).toBe(4)
  })

  it('repairs a commit that failed after the chapter write, without duplicating history', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-novel-'))
    roots.push(root)
    const library = await NovelLibrary.open(root)
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const revisions = join(root, 'books', book.id, 'revisions')
    await rm(revisions, { recursive: true, force: true })
    await writeFile(revisions, 'blocked', 'utf8')

    await expect(library.writeChapter(book.id, chapter.id, {
      content: '第一版。',
      baseRevision: 1,
      source: 'author',
    })).rejects.toBeTruthy()

    await rm(revisions, { force: true })
    await mkdir(revisions, { recursive: true })
    const reopened = await NovelLibrary.open(root)
    expect((await reopened.readChapter(book.id, chapter.id)).content).toBe('第一版。')
    expect((await reopened.listRevisions(book.id, chapter.id)).map(item => item.revision)).toEqual([2])
    expect((await reopened.listBooks())[0]?.wordCount).toBe(4)
  })

  it('settles behind a queued author write and keeps the newer version on a stale retry', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '长夜' })
    const a = await library.createChapter(id, { title: 'A' })
    const reader = await NovelLibrary.open(library.root)
    const write = library.writeChapter(id, a.id, { content: '中间稿', source: 'author', baseRevision: 1 })
    const head = reader.settleChapter(id, a.id)
    expect(await head).toEqual(await write)
    await expect(reader.writeChapter(id, a.id, { content: '旧回执', source: 'author', baseRevision: 1 }))
      .rejects.toBeInstanceOf(NovelConflictError)
    expect(await reader.settleChapter(id, a.id)).toMatchObject({ content: '中间稿', revision: 2 })
    expect(await reader.listRevisions(id, a.id)).toHaveLength(1)
  })

  it('retains the book journal while recovery fails, then settles once before another chapter can write', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '长夜' })
    const a = await library.createChapter(id, { title: 'A' })
    const b = await library.createChapter(id, { title: 'B' })
    const dir = join(library.root, 'books', id)
    const journal = join(dir, '.commit.json')
    const blocked = join(dir, 'revisions')
    await rm(blocked, { recursive: true, force: true })
    await writeFile(blocked, 'blocked')
    const input = { content: '中间稿', baseRevision: 1, source: 'author' as const }
    await expect(library.writeChapter(id, a.id, input)).rejects.toBeTruthy()
    const pending = await readFile(journal, 'utf8')
    expect(await library.readChapter(id, a.id)).toMatchObject({ content: input.content, revision: 2 })
    await expect(library.settleChapter(id, a.id)).rejects.toBeTruthy()
    await expect(library.writeChapter(id, b.id, input)).rejects.toBeTruthy()
    expect(await readFile(journal, 'utf8')).toBe(pending)
    expect(await library.readChapter(id, b.id)).toEqual(b)
    await rm(blocked)
    expect(await library.settleChapter(id, a.id)).toMatchObject({ content: input.content, revision: 2 })
    await expect(readFile(journal)).rejects.toMatchObject({ code: 'ENOENT' })
    await library.writeChapter(id, a.id, { ...input, baseRevision: 2, content: a.content })
    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.readChapter(id, a.id)).toMatchObject({ revision: 3, content: a.content })
    expect((await reopened.listRevisions(id, a.id)).map(row => row.revision)).toEqual([2, 3])
    expect(await reopened.readChapter(id, b.id)).toEqual(b)
  })

  it('exports one chapter and the whole book as Markdown', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.writeChapter(book.id, first.id, { content: '第一段。', baseRevision: first.revision, source: 'author' })
    await library.writeChapter(book.id, second.id, { content: '第二段。', baseRevision: second.revision, source: 'author' })

    await expect(library.exportChapter(book.id, first.id)).resolves.toBe('# 长夜\n\n## 第一章\n\n第一段。')
    const whole = await library.exportBook(book.id)
    expect(whole).toContain('# 长夜')
    expect(whole).toContain('## 第一章\n\n第一段。')
    expect(whole).toContain('## 第二章\n\n第二段。')
    await expect(library.exportBookText(book.id)).resolves.toBe('长夜\n\n第一章\n\n第一段。\n\n第二章\n\n第二段。')
  })

  it('backs up content and restores it into a new library', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜', author: '作者' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, first.id, {
      content: '第一段。',
      baseRevision: first.revision,
      source: 'author',
    })
    await library.createMaterial({ title: '人物', body: '林晚', kind: 'canon', bookId: book.id, pinned: true, archived: true })

    const info = await library.createBackup()
    expect(info.name).toMatch(/^backup-\d{8}-\d{6}\.json$/)
    expect(info.size).toBeGreaterThan(0)
    expect((await library.listBackups()).map(item => item.name)).toEqual([info.name])

    const target = join(tmpdir(), `magua-restore-${randomUUID()}`)
    roots.push(target)
    await expect(library.restoreBackup(info.name, target)).resolves.toEqual({
      root: target,
      books: 1,
      chapters: 1,
      materials: 1,
    })

    const reopened = await NovelLibrary.open(target)
    const restoredBook = (await reopened.listBooks())[0]
    expect(restoredBook?.title).toBe('长夜')
    const restoredChapter = (await reopened.listChapters(restoredBook!.id))[0]
    expect(restoredChapter?.revision).toBe(2)
    expect((await reopened.readChapter(restoredBook!.id, restoredChapter!.id)).content).toBe('第一段。')
    const restoredMaterial = (await reopened.listMaterials())[0]
    expect(restoredMaterial?.body).toBe('林晚')
    expect(restoredMaterial?.pinned).toBe(true)
    expect(restoredMaterial?.archived).toBe(true)
  })

  it('refuses an existing restore target or an unsafe backup name', async () => {
    const library = await makeLibrary()
    await library.createBook({ title: '长夜' })
    const info = await library.createBackup()
    const target = await mkdtemp(join(tmpdir(), 'magua-restore-target-'))
    roots.push(target)

    await expect(library.restoreBackup(info.name, target)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.restoreBackup('../escape.json', join(tmpdir(), 'magua-escape')))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('rejects a corrupted backup file', async () => {
    const library = await makeLibrary()
    const info = await library.createBackup()
    await writeFile(join(library.root, 'backups', info.name), 'not json', 'utf8')
    const target = join(tmpdir(), `magua-restore-${randomUUID()}`)
    roots.push(target)

    await expect(library.restoreBackup(info.name, target)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
describe('chapter decisions', () => {
  it('records decisions on the current revision and lists newest first', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一版。', baseRevision: 1, source: 'author' })

    const approved = await library.recordDecision(book.id, chapter.id, {
      decision: 'approved',
      note: '可以定稿',
      options: [
        { label: '按原稿', cost: '无', risk: '低' },
        { label: '重写结尾', cost: '两天', risk: '中' },
      ],
      chosenIndex: 1,
    })
    expect(approved.revision).toBe(2)
    expect(approved.options?.map(option => option.label)).toEqual(['按原稿', '重写结尾'])
    expect(approved.chosenOptionId).toBe(approved.options?.[1]?.id)
    await expect(library.recordDecision(book.id, chapter.id, {
      decision: 'approved',
      options: [{ label: '只有一个' }],
      chosenIndex: 2,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    const rework = await library.recordDecision(book.id, chapter.id, { decision: 'rework' })

    const list = await library.listDecisions(book.id, chapter.id)
    expect(list.map(item => item.decision)).toEqual(['rework', 'approved'])
    expect(list[1]?.note).toBe('可以定稿')
    expect(await library.listDecisions(book.id)).toHaveLength(2)
    expect(rework.revision).toBe(2)
  })

  it('persists decisions across reopen and rejects an unknown chapter', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.recordDecision(book.id, chapter.id, { decision: 'approved' })

    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.listDecisions(book.id, chapter.id)).toHaveLength(1)
    await expect(library.recordDecision(book.id, 'missing-chapter', { decision: 'approved' }))
      .rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
  })
})
describe('chapter reviews', () => {
  it('records a review on the current revision and rejects invalid scores', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一版。', baseRevision: 1, source: 'author' })

    const review = await library.rateChapter(book.id, chapter.id, { payoff: 5, prose: 4, hook: 3, note: '读者视角' })
    expect(review.revision).toBe(2)
    expect(review.note).toBe('读者视角')
    expect((await library.listReviews(book.id, chapter.id))[0]?.payoff).toBe(5)
    await expect(library.rateChapter(book.id, chapter.id, { payoff: 6, prose: 3, hook: 3 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('lists newest first and survives reopen', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.rateChapter(book.id, chapter.id, { payoff: 3, prose: 3, hook: 3 })
    await library.rateChapter(book.id, chapter.id, { payoff: 4, prose: 4, hook: 4 })

    const list = await library.listReviews(book.id, chapter.id)
    expect(list.map(item => item.payoff)).toEqual([4, 3])
    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.listReviews(book.id, chapter.id)).toHaveLength(2)
  })
})
describe('book persona', () => {
  it('saves and reads the persona card', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    expect(await library.getPersona(book.id)).toBeNull()

    const saved = await library.savePersona(book.id, {
      protagonist: '陈默',
      person: 'first',
      voice: '冷硬',
      constraints: '不要现代词',
    })
    expect(saved.protagonist).toBe('陈默')
    expect((await library.getPersona(book.id))?.constraints).toBe('不要现代词')

    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.getPersona(book.id))?.person).toBe('first')
  })

  it('rejects an unknown narrative person', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await expect(library.savePersona(book.id, { protagonist: '陈默', person: 'second' as never }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
describe('canon entries', () => {
  it('adds, lists newest first, and survives reopen', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const entity = await library.addCanon(book.id, { kind: 'entity', name: '陈默', detail: '送信人' })
    const fact = await library.addCanon(book.id, { kind: 'fact', name: '七封信', detail: '只送出六封' })
    expect(entity.kind).toBe('entity')
    expect((await library.listCanon(book.id)).map(item => item.name)).toEqual(['七封信', '陈默'])
    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.listCanon(book.id)).map(item => item.id)).toEqual([fact.id, entity.id])
    await expect(library.addCanon(book.id, { kind: 'fact', name: '  ' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('deletes one entry and reports a missing entry', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const entry = await library.addCanon(book.id, { kind: 'timeline', name: '天亮前' })
    await library.deleteCanon(book.id, entry.id)
    expect(await library.listCanon(book.id)).toEqual([])
    await expect(library.deleteCanon(book.id, entry.id)).rejects.toMatchObject({ code: 'CANON_NOT_FOUND' })
  })
})
describe('canon updates', () => {
  it('updates an entry and rejects duplicate names', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const entity = await library.addCanon(book.id, { kind: 'entity', name: '陈默' })
    const fact = await library.addCanon(book.id, { kind: 'fact', name: '七封信' })

    await expect(library.addCanon(book.id, { kind: 'entity', name: '陈默' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })

    const updated = await library.updateCanon(book.id, entity.id, { kind: 'entity', name: '陈默（主角）', detail: '送信人' })
    expect(updated.name).toBe('陈默（主角）')
    expect(updated.detail).toBe('送信人')
    expect(await library.listCanon(book.id)).toHaveLength(2)

    await expect(library.updateCanon(book.id, fact.id, { kind: 'fact', name: '陈默（主角）' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.updateCanon(book.id, 'missing', { kind: 'fact', name: 'x' }))
      .rejects.toMatchObject({ code: 'CANON_NOT_FOUND' })
  })
})
describe('canon aliases', () => {
  it('normalizes, persists, and replaces aliases', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const entry = await library.addCanon(book.id, {
      kind: 'entity',
      name: '陈默',
      aliases: [' 送信人 ', '送信人', '', '第七封信'],
    })
    expect(entry.aliases).toEqual(['送信人', '第七封信'])

    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.listCanon(book.id))[0]?.aliases).toEqual(['送信人', '第七封信'])

    const updated = await library.updateCanon(book.id, entry.id, { kind: 'entity', name: '陈默', aliases: ['送信的人'] })
    expect(updated.aliases).toEqual(['送信的人'])
  })
})
describe('canon character constraints', () => {
  it('trims, persists, updates, and clears per-character constraints', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const entity = await library.addCanon(book.id, {
      kind: 'entity',
      name: '陈默',
      detail: '送信人',
      constraints: '  从不退缩  ',
    })
    expect(entity.constraints).toBe('从不退缩')

    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.listCanon(book.id))[0]?.constraints).toBe('从不退缩')

    const updated = await library.updateCanon(book.id, entity.id, {
      kind: 'entity',
      name: '陈默',
      constraints: '  不撒谎 ',
    })
    expect(updated.constraints).toBe('不撒谎')

    const cleared = await library.updateCanon(book.id, entity.id, { kind: 'entity', name: '陈默' })
    expect(cleared.constraints).toBeUndefined()
  })

  it('keeps constraints only on entity entries and caps their length', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const fact = await library.addCanon(book.id, { kind: 'fact', name: '七封信', constraints: '不适用' })
    expect(fact.constraints).toBeUndefined()

    const entity = await library.addCanon(book.id, {
      kind: 'entity',
      name: '陈默',
      constraints: 'x'.repeat(1200),
    })
    expect(entity.constraints).toHaveLength(1000)

    const switched = await library.updateCanon(book.id, entity.id, {
      kind: 'fact',
      name: '陈默',
      constraints: '不适用',
    })
    expect(switched.constraints).toBeUndefined()
  })
})
describe('book archive', () => {
  it('archives and restores a book without touching its chapters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await library.createChapter(book.id, { title: '第一章' })

    const archived = await library.setBookArchived(book.id, true)
    expect(archived.archived).toBe(true)
    expect((await library.listBooks())[0]?.archived).toBe(true)

    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.getBook(book.id)).archived).toBe(true)
    expect(await reopened.listChapters(book.id)).toHaveLength(1)

    const restored = await library.setBookArchived(book.id, false)
    expect(restored.archived).toBe(false)
  })
})
describe('book rename', () => {
  it('renames a book without touching its chapters, counts, or revisions', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一段。', baseRevision: 1, source: 'author' })
    const before = await library.getBook(book.id)
    expect(before.wordCount).toBe(countWords('第一段。'))

    const renamed = await library.renameBook(book.id, '  长夜（修订版）  ')
    expect(renamed.title).toBe('长夜（修订版）')
    expect(renamed.chapterIds).toEqual(before.chapterIds)
    expect(renamed.chapterCount).toBe(before.chapterCount)
    expect(renamed.wordCount).toBe(before.wordCount)
    expect((await library.listBooks()).map(item => item.title)).toEqual(['长夜（修订版）'])

    const unchanged = await library.renameBook(book.id, '长夜（修订版）')
    expect(unchanged.updatedAt).toBe(renamed.updatedAt)

    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.getBook(book.id)).title).toBe('长夜（修订版）')
    expect((await reopened.listChapters(book.id)).map(meta => meta.title)).toEqual(['第一章'])
    expect((await reopened.readChapter(book.id, chapter.id)).content).toBe('第一段。')
    expect(await reopened.listRevisions(book.id, chapter.id)).toHaveLength(1)
    await expect(library.renameBook(book.id, '   ')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
describe('chapter comments', () => {
  it('adds, lists, and deletes comments without touching prose', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一段。', baseRevision: 1, source: 'author' })

    const first = await library.addComment(book.id, chapter.id, {
      body: '第一句很好',
      quote: '第一段。',
      quoteOffset: 0,
    })
    expect(first.revision).toBe(2)
    expect(first.quote).toBe('第一段。')
    expect(first.quoteOffset).toBe(0)
    const second = await library.addComment(book.id, chapter.id, { body: '第二段可以再紧一点' })
    expect((await library.listComments(book.id, chapter.id)).map(item => item.body))
      .toEqual(['第二段可以再紧一点', '第一句很好'])
    await expect(library.addComment(book.id, chapter.id, { body: '   ' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })

    expect(await library.deleteComment(book.id, second.id)).toBe(true)
    expect(await library.deleteComment(book.id, second.id)).toBe(false)
    expect((await library.listComments(book.id, chapter.id)).map(item => item.id)).toEqual([first.id])
    expect((await library.readChapter(book.id, chapter.id)).content).toBe('第一段。')
  })
})


describe('context overrides', () => {
  it('stores per-chapter exclusions and leaves other chapters alone', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })

    await expect(library.getContextOverrides(book.id, first.id))
      .resolves.toEqual({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] })
    const saved = await library.setContextOverrides(book.id, first.id, {
      materialIds: ['m1', 'm1', 'm2'],
      canonIds: ['c1'],
      includeMaterialIds: ['m3'],
      includeCanonIds: ['c3'],
      focus: '唐三',
    })
    expect(saved).toEqual({
      materialIds: ['m1', 'm2'],
      canonIds: ['c1'],
      includeMaterialIds: ['m3'],
      includeCanonIds: ['c3'],
      focus: '唐三',
    })
    expect(await library.getContextOverrides(book.id, second.id))
      .toEqual({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] })

    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.getContextOverrides(book.id, first.id))
      .toEqual({
        materialIds: ['m1', 'm2'],
        canonIds: ['c1'],
        includeMaterialIds: ['m3'],
        includeCanonIds: ['c3'],
        focus: '唐三',
      })
  })

  it('applies one focus across a chapter count and leaves other chapters alone', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    const fourth = await library.createChapter(book.id, { title: '第四章' })
    await library.setContextOverrides(book.id, second.id, { materialIds: ['m1'], focus: '旧焦点' })

    const result = await library.setContextFocusRange(book.id, second.id, { focus: '唐三，小舞', count: 2 })

    expect(result).toEqual({ chapterIds: [second.id, third.id], focus: '唐三，小舞' })
    expect(await library.getContextOverrides(book.id, first.id))
      .toEqual({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] })
    expect(await library.getContextOverrides(book.id, second.id))
      .toEqual({
        materialIds: ['m1'],
        canonIds: [],
        includeMaterialIds: [],
        includeCanonIds: [],
        focus: '唐三，小舞',
      })
    expect(await library.getContextOverrides(book.id, third.id))
      .toMatchObject({ focus: '唐三，小舞' })
    expect(await library.getContextOverrides(book.id, fourth.id))
      .toEqual({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] })

    const raw = await readFile(join(library.root, 'books', book.id, 'context-overrides.json'), 'utf8')
    expect(Object.keys(JSON.parse(raw) as Record<string, unknown>).sort()).toEqual([second.id, third.id].sort())

    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.getContextOverrides(book.id, third.id))
      .toMatchObject({ focus: '唐三，小舞' })
  })

  it('ends a range at an explicit chapter and clears focus without touching exclusions', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    const fourth = await library.createChapter(book.id, { title: '第四章' })

    await library.setContextFocusRange(book.id, first.id, { focus: '唐三', throughChapterId: third.id })
    await library.setContextOverrides(book.id, second.id, { canonIds: ['c1'] })
    expect((await library.getContextOverrides(book.id, second.id)).focus).toBe('唐三')

    const cleared = await library.setContextFocusRange(book.id, second.id, { focus: '', throughChapterId: third.id })
    expect(cleared).toEqual({ chapterIds: [second.id, third.id] })
    expect(await library.getContextOverrides(book.id, first.id))
      .toMatchObject({ focus: '唐三' })
    expect(await library.getContextOverrides(book.id, second.id))
      .toEqual({
        materialIds: [],
        canonIds: ['c1'],
        includeMaterialIds: [],
        includeCanonIds: [],
      })
    expect(await library.getContextOverrides(book.id, third.id))
      .toEqual({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] })

    const raw = await readFile(join(library.root, 'books', book.id, 'context-overrides.json'), 'utf8')
    const map = JSON.parse(raw) as Record<string, unknown>
    expect(Object.keys(map).sort()).toEqual([first.id, second.id].sort())
    expect((await library.getContextOverrides(book.id, fourth.id)).focus).toBeUndefined()
  })

  it('clamps a count past the last chapter and rejects invalid ranges', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })

    expect(await library.setContextFocusRange(book.id, second.id, { focus: '唐三', count: 99 }))
      .toEqual({ chapterIds: [second.id, third.id], focus: '唐三' })

    await expect(library.setContextFocusRange(book.id, second.id, { focus: '唐三', count: 0 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.setContextFocusRange(book.id, second.id, { focus: '唐三', count: 1.5 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.setContextFocusRange(book.id, third.id, { focus: '唐三', throughChapterId: first.id }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.setContextFocusRange(book.id, second.id, {
      focus: '唐三',
      throughChapterId: randomUUID(),
    })).rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
    await expect(library.setContextFocusRange(book.id, randomUUID(), { focus: '唐三', count: 1 }))
      .rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
  })

  it('writes different focus values per chapter and clears one without touching exclusions', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    const fourth = await library.createChapter(book.id, { title: '第四章' })
    await library.setContextOverrides(book.id, second.id, {
      materialIds: ['m1'],
      canonIds: ['c1'],
      focus: '旧焦点',
    })

    const result = await library.setContextFocusEntries(book.id, {
      entries: [
        { chapterId: third.id, focus: '次:小舞' },
        { chapterId: first.id, focus: '主:唐三' },
        { chapterId: second.id, focus: '' },
        { chapterId: fourth.id, focus: '断桩' },
      ],
    })

    expect(result).toEqual({ chapterIds: [first.id, second.id, third.id, fourth.id] })
    expect((await library.getContextOverrides(book.id, first.id)).focus).toBe('主:唐三')
    expect(await library.getContextOverrides(book.id, second.id)).toEqual({
      materialIds: ['m1'],
      canonIds: ['c1'],
      includeMaterialIds: [],
      includeCanonIds: [],
    })
    expect((await library.getContextOverrides(book.id, third.id)).focus).toBe('次:小舞')
    expect((await library.getContextOverrides(book.id, fourth.id)).focus).toBe('断桩')

    const raw = await readFile(join(library.root, 'books', book.id, 'context-overrides.json'), 'utf8')
    const map = JSON.parse(raw) as Record<string, { focus?: string }>
    expect(Object.keys(map).sort()).toEqual([first.id, second.id, third.id, fourth.id].sort())
    expect(map[second.id]?.focus).toBeUndefined()

    await expect(library.setContextFocusEntries(book.id, {
      entries: [
        { chapterId: first.id, focus: '唐三' },
        { chapterId: first.id, focus: '小舞' },
      ],
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.setContextFocusEntries(book.id, {
      entries: [{ chapterId: randomUUID(), focus: '唐三' }],
    })).rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
    await expect(library.setContextFocusEntries(book.id, { entries: [] }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
