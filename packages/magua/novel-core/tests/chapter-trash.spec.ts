import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-trash-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('chapter trash', () => {
  it('keeps a deleted chapter with its records and restores all of them', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.writeChapter(book.id, second.id, { content: '第二稿。', baseRevision: 1, source: 'author' })
    const draft = await library.proposeDraft(book.id, second.id, { content: 'AI 候选。', baseRevision: 2 })
    await library.addComment(book.id, second.id, { body: '这一章可以' })
    await library.rateChapter(book.id, second.id, { payoff: 4, prose: 5, hook: 3 })
    await library.recordDecision(book.id, second.id, { decision: 'approved' })
    await library.setContextOverrides(book.id, second.id, {
      materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [], focus: '陈默',
    })

    await library.deleteChapter(book.id, second.id)
    const trash = await library.listChapterTrash(book.id)
    expect(trash).toHaveLength(1)
    expect(trash[0]).toMatchObject({ chapterId: second.id, title: '第二章', wordCount: 4, revision: 2 })
    expect((await library.getBook(book.id)).chapterCount).toBe(1)
    await expect(library.readChapter(book.id, second.id)).rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })

    const restored = await library.restoreChapter(book.id, second.id)
    expect(restored.content).toBe('第二稿。')
    expect(restored.revision).toBe(2)
    expect(await library.listChapterTrash(book.id)).toEqual([])
    const after = await library.getBook(book.id)
    expect(after.chapterCount).toBe(2)
    expect(after.wordCount).toBe(4)
    expect(after.chapterIds).toEqual([first.id, second.id])
    expect((await library.listChapters(book.id)).map(chapter => chapter.title)).toEqual(['第一章', '第二章'])

    expect((await library.listRevisions(book.id, second.id)).map(record => record.revision)).toEqual([2])
    expect((await library.listDrafts(book.id, second.id)).map(item => item.id)).toEqual([draft.id])
    expect((await library.listComments(book.id)).map(item => item.body)).toEqual(['这一章可以'])
    expect((await library.listReviews(book.id)).map(item => item.payoff)).toEqual([4])
    expect((await library.listDecisions(book.id)).map(item => item.decision)).toEqual(['approved'])
    expect((await library.getContextOverrides(book.id, second.id)).focus).toBe('陈默')

    await expect(library.restoreChapter(book.id, second.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('purges a trashed chapter permanently', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '唯一稿。', baseRevision: 1, source: 'author' })
    await library.deleteChapter(book.id, chapter.id)

    expect(await library.listChapterTrash(book.id)).toHaveLength(1)
    expect(await library.purgeChapter(book.id, chapter.id)).toBe(true)
    expect(await library.listChapterTrash(book.id)).toEqual([])
    await expect(library.restoreChapter(book.id, chapter.id)).rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
    expect(await library.purgeChapter(book.id, chapter.id)).toBe(false)
  })

  it('keeps one trash entry when a restored chapter is deleted again', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })

    await library.deleteChapter(book.id, chapter.id)
    await library.restoreChapter(book.id, chapter.id)
    await library.deleteChapter(book.id, chapter.id)
    const trash = await library.listChapterTrash(book.id)
    expect(trash).toHaveLength(1)
    expect(trash[0]?.chapterId).toBe(chapter.id)

    const restored = await library.restoreChapter(book.id, chapter.id)
    expect(restored.content).toBe('第一稿。')
  })

  it('keeps only the newest ten trashed chapters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const ids: string[] = []
    for (let index = 1; index <= 11; index += 1) {
      const chapter = await library.createChapter(book.id, { title: `第${String(index)}章` })
      ids.push(chapter.id)
    }
    for (const chapterId of ids) {
      await library.deleteChapter(book.id, chapterId)
      await new Promise(resolve => setTimeout(resolve, 2))
    }

    const trash = await library.listChapterTrash(book.id)
    expect(trash).toHaveLength(10)
    expect(trash.map(entry => entry.title)).not.toContain('第1章')
    expect(trash[0]?.title).toBe('第11章')
    await expect(library.restoreChapter(book.id, ids[0] as string)).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
    })
    const restored = await library.restoreChapter(book.id, ids[10] as string)
    expect(restored.title).toBe('第11章')
    expect(await library.listChapterTrash(book.id)).toHaveLength(9)
  })

  it('keeps the configured number of trashed chapters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const ids: string[] = []
    for (let index = 1; index <= 5; index += 1) {
      const chapter = await library.createChapter(book.id, { title: `第${String(index)}章` })
      ids.push(chapter.id)
    }
    for (const chapterId of ids) {
      await library.deleteChapter(book.id, chapterId, { keepTrash: 3 })
      await new Promise(resolve => setTimeout(resolve, 2))
    }
    expect((await library.listChapterTrash(book.id)).map(entry => entry.title))
      .toEqual(['第5章', '第4章', '第3章'])

    const extra = await library.createChapter(book.id, { title: '多余' })
    await expect(library.deleteChapter(book.id, extra.id, { keepTrash: 51 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.deleteChapter(book.id, extra.id, { keepTrash: 0 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.deleteChapter(book.id, extra.id, { keepTrash: 2.5 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect((await library.listChapters(book.id)).map(item => item.title)).toEqual(['多余'])
  })

  it('reads a trashed chapter without restoring it', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '回收站正文。', baseRevision: 1, source: 'author' })
    await library.deleteChapter(book.id, chapter.id)

    const preview = await library.readChapterTrash(book.id, chapter.id)
    expect(preview.title).toBe('第一章')
    expect(preview.content).toBe('回收站正文。')
    expect(await library.listChapters(book.id)).toEqual([])

    await library.purgeChapter(book.id, chapter.id)
    await expect(library.readChapterTrash(book.id, chapter.id)).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
    })
  })

  it('restores every trashed chapter in deletion order', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.deleteChapter(book.id, first.id)
    await new Promise(resolve => setTimeout(resolve, 2))
    await library.deleteChapter(book.id, second.id)
    expect((await library.listChapterTrash(book.id)).map(entry => entry.title)).toEqual(['第二章', '第一章'])

    expect(await library.restoreChapterTrash(book.id)).toBe(2)
    expect((await library.listChapters(book.id)).map(item => item.title)).toEqual(['第一章', '第二章'])
    expect(await library.listChapterTrash(book.id)).toEqual([])
  })

  it('empties the trash and reports how many entries were removed', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.deleteChapter(book.id, first.id)
    await library.deleteChapter(book.id, second.id)

    expect(await library.purgeChapterTrash(book.id)).toBe(2)
    expect(await library.listChapterTrash(book.id)).toEqual([])
    await expect(library.readChapterTrash(book.id, first.id)).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
    })
    expect(await library.listChapters(book.id)).toEqual([])
    expect(await library.purgeChapterTrash(book.id)).toBe(0)
  })
})
