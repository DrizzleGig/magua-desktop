import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-restore-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('restore an earlier revision', () => {
  it('restores an author revision and keeps the restore redoable', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, chapter.id, { content: '第二稿。', baseRevision: 2, source: 'author' })
    await library.writeChapter(book.id, chapter.id, { content: '第三稿。', baseRevision: 3, source: 'author' })

    const restored = await library.restoreRevision(book.id, chapter.id, 2, 4)
    expect(restored.chapter.revision).toBe(5)
    expect(restored.restoredRevision).toBe(2)
    expect(restored.chapter.content).toBe('第一稿。')
    expect((await library.listRevisions(book.id, chapter.id)).find(item => item.revision === 5)).toMatchObject({
      source: 'undo',
      undoneRevision: 4,
      restoredRevision: 2,
      redoRevisions: [4],
    })

    expect(await library.redoInfo(book.id, chapter.id)).toMatchObject({ canRedo: true, targetRevision: 4 })
    const redone = await library.redoAgentChanges(book.id, chapter.id, 5)
    expect(redone.chapter.content).toBe('第三稿。')
  })

  it('restores an agent revision', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '作者第一稿。', baseRevision: 1, source: 'author' })
    const draft = await library.proposeDraft(book.id, chapter.id, { content: 'AI 第二稿。', baseRevision: 2 })
    await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    await library.writeChapter(book.id, chapter.id, { content: '作者第三稿。', baseRevision: 3, source: 'author' })

    const restored = await library.restoreRevision(book.id, chapter.id, 3, 4)
    expect(restored.chapter.revision).toBe(5)
    expect(restored.restoredRevision).toBe(3)
    expect(restored.chapter.content).toBe('AI 第二稿。')
    expect((await library.listRevisions(book.id, chapter.id)).find(item => item.revision === 3)?.source).toBe('agent')
  })

  it('restores an undo revision whose successor was a redo', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, chapter.id, { content: '第二稿。', baseRevision: 2, source: 'author' })
    await library.undoAuthorChange(book.id, chapter.id, 3)
    await library.redoAgentChanges(book.id, chapter.id, 4)

    const restored = await library.restoreRevision(book.id, chapter.id, 4, 5)
    expect(restored.chapter.content).toBe('第一稿。')
    expect(restored.chapter.revision).toBe(6)
  })

  it('rejects the head, an unknown revision, a stale base, and a missing snapshot', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })

    await expect(library.restoreRevision(book.id, chapter.id, 2, 2)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    await expect(library.restoreRevision(book.id, chapter.id, 9, 2)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    await expect(library.restoreRevision(book.id, chapter.id, 1, 2)).resolves.toMatchObject({ restoredRevision: 1 })
    await expect(library.restoreRevision(book.id, chapter.id, 1, 2)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
    })

    const fresh = await makeLibrary()
    const other = await fresh.createBook({ title: '断桩' })
    const only = await fresh.createChapter(other.id, { title: '第一章' })
    await fresh.writeChapter(other.id, only.id, { content: '唯一稿。', baseRevision: 1, source: 'author' })
    await rm(join(fresh.root, 'books', other.id, 'snapshots', only.id, 'author-2.json'))
    await expect(fresh.restoreRevision(other.id, only.id, 1, 2)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
  })
})
