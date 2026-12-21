import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<{ library: NovelLibrary; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-trash-age-'))
  roots.push(root)
  return { library: await NovelLibrary.open(root), root }
}

/** Rewrite one trash entry's deletion time to simulate an old deletion. */
async function backdate(root: string, bookId: string, chapterId: string, days: number): Promise<void> {
  const file = join(root, 'books', bookId, '.trash', chapterId, 'entry.json')
  const entry = JSON.parse(await readFile(file, 'utf8')) as { deletedAt: string }
  entry.deletedAt = new Date(Date.now() - days * 86_400_000).toISOString()
  await writeFile(file, `${JSON.stringify(entry, null, 2)}\n`, 'utf8')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('trash age pruning', () => {
  it('removes expired entries on the next deletion and keeps recent ones', async () => {
    const { library, root } = await makeLibrary()
    const book = await library.createBook({ title: '过期验收' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    await library.createChapter(book.id, { title: '第四章' })
    await library.deleteChapter(book.id, first.id, { keepTrash: 50 })
    await library.deleteChapter(book.id, second.id, { keepTrash: 50 })
    await backdate(root, book.id, first.id, 40)
    await backdate(root, book.id, second.id, 30)

    await library.deleteChapter(book.id, third.id, { keepTrash: 50, maxTrashAgeDays: 7 })

    const trash = await library.listChapterTrash(book.id)
    expect(trash.map(entry => entry.chapterId)).toEqual([third.id])
  })

  it('keeps everything by age when the limit is zero', async () => {
    const { library, root } = await makeLibrary()
    const book = await library.createBook({ title: '过期验收' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.deleteChapter(book.id, first.id, { keepTrash: 50 })
    await backdate(root, book.id, first.id, 400)

    await library.deleteChapter(book.id, second.id, { keepTrash: 50, maxTrashAgeDays: 0 })

    expect((await library.listChapterTrash(book.id)).map(entry => entry.chapterId).sort())
      .toEqual([first.id, second.id].sort())
  })

  it('rejects invalid age limits', async () => {
    const { library } = await makeLibrary()
    const book = await library.createBook({ title: '过期验收' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })

    await expect(library.deleteChapter(book.id, chapter.id, { maxTrashAgeDays: -1 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.deleteChapter(book.id, chapter.id, { maxTrashAgeDays: 1.5 }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect((await library.listChapters(book.id)).length).toBe(1)
  })
})
