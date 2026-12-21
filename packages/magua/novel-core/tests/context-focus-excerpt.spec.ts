import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-focus-excerpt-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('focus excerpt', () => {
  it('saves, trims and clears a paragraph excerpt', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '摘录验收' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })

    expect(await library.setContextOverrides(book.id, chapter.id, { focusExcerpt: '  张三抬头。 ' }))
      .toMatchObject({ focusExcerpt: '张三抬头。' })
    expect((await library.getContextOverrides(book.id, chapter.id)).focusExcerpt).toBe('张三抬头。')

    await library.setContextOverrides(book.id, chapter.id, { focusExcerpt: '  ' })
    expect((await library.getContextOverrides(book.id, chapter.id)).focusExcerpt).toBeUndefined()
  })

  it('keeps the excerpt when focus is edited or applied across a range', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '摘录验收' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.setContextOverrides(book.id, first.id, { focusExcerpt: '他推门而入。' })
    await library.setContextOverrides(book.id, second.id, { focusExcerpt: '雨停了。' })

    await library.setContextOverrides(book.id, first.id, { focus: '主:张三' })
    expect((await library.getContextOverrides(book.id, first.id)).focusExcerpt).toBe('他推门而入。')

    await library.setContextFocusRange(book.id, first.id, { focus: '次:李四', count: 2 })
    expect((await library.getContextOverrides(book.id, first.id)).focus).toBe('次:李四')
    expect((await library.getContextOverrides(book.id, first.id)).focusExcerpt).toBe('他推门而入。')
    expect((await library.getContextOverrides(book.id, second.id)).focusExcerpt).toBe('雨停了。')

    await library.setContextFocusEntries(book.id, {
      entries: [{ chapterId: second.id, focus: '张三' }],
    })
    expect((await library.getContextOverrides(book.id, second.id)).focusExcerpt).toBe('雨停了。')
  })

  it('clips a long excerpt to 300 characters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '摘录验收' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })

    const saved = await library.setContextOverrides(book.id, chapter.id, { focusExcerpt: '字'.repeat(400) })
    expect(saved.focusExcerpt?.length).toBe(300)
  })
})
describe('focus excerpt in backups', () => {
  it('survives a backup and restore', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '摘录备份' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '正文。', baseRevision: 1, source: 'author' })
    await library.setContextOverrides(book.id, chapter.id, { focusExcerpt: '雨停了。' })

    const backup = await library.createBackup({ bookIds: [book.id] })
    const parent = await mkdtemp(join(tmpdir(), 'magua-focus-excerpt-restore-'))
    roots.push(parent)
    await library.restoreBackup(backup.name, join(parent, 'library'))

    const restored = await NovelLibrary.open(join(parent, 'library'))
    const restoredBook = (await restored.listBooks())[0]
    expect(restoredBook).toBeDefined()
    const restoredChapter = restoredBook === undefined ? undefined : (await restored.listChapters(restoredBook.id))[0]
    expect(restoredChapter).toBeDefined()
    if (restoredBook === undefined || restoredChapter === undefined) return
    expect((await restored.getContextOverrides(restoredBook.id, restoredChapter.id)).focusExcerpt).toBe('雨停了。')
  })
})
