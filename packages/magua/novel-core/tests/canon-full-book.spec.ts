import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-canon-full-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('NovelLibrary.checkCanon whole book', () => {
  it('finds a contradiction in another chapter and tags it with that chapter', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    await library.addCanon(book.id, { kind: 'entity', name: '断桩', detail: '断桩还活着' })
    await library.writeChapter(book.id, first.id, {
      content: '断桩还活着。',
      baseRevision: 1,
      source: 'author',
    })
    await library.writeChapter(book.id, second.id, {
      content: '断桩已经死了。',
      baseRevision: 1,
      source: 'author',
    })
    await library.writeChapter(book.id, third.id, {
      content: '断桩还活着，站在门口。',
      baseRevision: 1,
      source: 'author',
    })

    expect((await library.checkCanon(book.id, first.id)).issues).toEqual([])
    const result = await library.checkCanon(book.id)
    expect(result.fullBook).toBe(true)
    expect(result.checkedChapters).toBe(3)
    const conflicts = result.issues.filter(issue => issue.kind === 'state-conflict')
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0]).toMatchObject({
      chapterId: second.id,
      chapterTitle: '第二章',
      chapterOrder: 2,
    })
    expect(result.issues.some(issue => issue.chapterId === first.id)).toBe(false)
    expect(result.issues.some(issue => issue.chapterId === third.id)).toBe(false)
  })

  it('reports canon-entry conflicts once across the whole book', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    for (const title of ['第一章', '第二章', '第三章']) {
      await library.createChapter(book.id, { title })
    }
    await library.addCanon(book.id, { kind: 'entity', name: '断桩', detail: '断桩还活着' })
    await library.addCanon(book.id, {
      kind: 'entity',
      name: '断桩之死',
      detail: '断桩已经死了',
      aliases: ['断桩'],
    })

    const result = await library.checkCanon(book.id)
    expect(result.fullBook).toBe(true)
    expect(result.checkedChapters).toBe(3)
    expect(result.issues.filter(issue => issue.kind === 'alias-collision')).toHaveLength(1)
    expect(result.issues.filter(issue => issue.kind === 'state-conflict')).toHaveLength(1)
    expect(result.issues.every(issue => issue.chapterId === undefined)).toBe(true)
  })
})
