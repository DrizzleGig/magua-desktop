import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'magua-chapter-index-'))
  roots.push(root)
  return root
}

async function seed(root: string): Promise<{ library: NovelLibrary; bookId: string; firstId: string; secondId: string }> {
  const library = await NovelLibrary.open(root)
  const book = await library.createBook({ title: '长夜' })
  const first = await library.createChapter(book.id, { title: '第一章' })
  const second = await library.createChapter(book.id, { title: '第二章' })
  await library.writeChapter(book.id, first.id, {
    content: '陈默在河堤收到七封信。',
    baseRevision: 1,
    source: 'author',
  })
  return { library, bookId: book.id, firstId: first.id, secondId: second.id }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('persistent chapter index', () => {
  it('writes metadata and reuses it from a new library instance', async () => {
    const root = await makeRoot()
    const { library, bookId } = await seed(root)
    const first = await library.listChapters(bookId)
    const indexPath = join(root, 'books', bookId, '.chapters-index.json')
    expect((await stat(indexPath)).size).toBeGreaterThan(0)

    const reopened = await NovelLibrary.open(root)
    expect(await reopened.listChapters(bookId)).toEqual(first)
    expect(first.map(chapter => chapter.title)).toEqual(['第一章', '第二章'])
    expect(first[0]?.revision).toBe(2)
  })

  it('rebuilds after a chapter write and a new chapter', async () => {
    const root = await makeRoot()
    const { library, bookId, firstId } = await seed(root)
    await library.listChapters(bookId)
    await library.writeChapter(bookId, firstId, {
      content: '陈默在码头等到天亮。',
      baseRevision: 2,
      source: 'author',
    })
    const changed = await library.listChapters(bookId)
    expect(changed[0]?.revision).toBe(3)
    expect(changed[0]?.wordCount).toBe(10)

    const third = await library.createChapter(bookId, { title: '第三章' })
    const all = await library.listChapters(bookId)
    expect(all.map(chapter => chapter.id)).toContain(third.id)
    expect(all.map(chapter => chapter.title)).toEqual(['第一章', '第二章', '第三章'])

    const reopened = await NovelLibrary.open(root)
    expect((await reopened.listChapters(bookId)).map(chapter => chapter.title))
      .toEqual(['第一章', '第二章', '第三章'])
  })

  it('ignores a corrupt index and rewrites it', async () => {
    const root = await makeRoot()
    const { library, bookId } = await seed(root)
    await library.listChapters(bookId)
    const indexPath = join(root, 'books', bookId, '.chapters-index.json')
    await writeFile(indexPath, '{bad', 'utf8')

    const reopened = await NovelLibrary.open(root)
    const chapters = await reopened.listChapters(bookId)
    expect(chapters.map(chapter => chapter.title)).toEqual(['第一章', '第二章'])
    const parsed = JSON.parse(await readFile(indexPath, 'utf8')) as { version: number }
    expect(parsed.version).toBe(1)
  })
})
