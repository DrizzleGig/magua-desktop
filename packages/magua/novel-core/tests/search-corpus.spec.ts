import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'magua-corpus-'))
  roots.push(root)
  return root
}

async function seed(bookIdRoot: string): Promise<{ library: NovelLibrary; bookId: string; chapterId: string }> {
  const library = await NovelLibrary.open(bookIdRoot)
  const book = await library.createBook({ title: '长夜' })
  const chapter = await library.createChapter(book.id, { title: '第一章' })
  await library.writeChapter(book.id, chapter.id, {
    content: '陈默在河堤收到七封信。',
    baseRevision: 1,
    source: 'author',
  })
  return { library, bookId: book.id, chapterId: chapter.id }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('persistent search corpus', () => {
  it('writes the corpus and reuses it from a new library instance', async () => {
    const root = await makeRoot()
    const { library, bookId, chapterId } = await seed(root)
    expect((await library.searchBook(bookId, '河堤')).total).toBe(1)
    const corpusPath = join(root, 'books', bookId, '.search-corpus.json')
    expect((await stat(corpusPath)).size).toBeGreaterThan(0)
    expect(chapterId).not.toBe('')

    const reopened = await NovelLibrary.open(root)
    const result = await reopened.searchBook(bookId, '七封信')
    expect(result.total).toBe(1)
    expect(result.hits[0]?.chapterTitle).toBe('第一章')
  })

  it('rebuilds after chapter prose changes', async () => {
    const root = await makeRoot()
    const { library, bookId, chapterId } = await seed(root)
    await library.searchBook(bookId, '河堤')
    await library.writeChapter(bookId, chapterId, {
      content: '陈默在码头等到天亮。',
      baseRevision: 2,
      source: 'author',
    })
    expect((await library.searchBook(bookId, '河堤')).total).toBe(0)
    const result = await library.searchBook(bookId, '码头')
    expect(result.total).toBe(1)
    const corpus = JSON.parse(await readFile(join(root, 'books', bookId, '.search-corpus.json'), 'utf8')) as {
      entries: Array<{ content: string }>
    }
    expect(corpus.entries[0]?.content).toContain('码头')
  })

  it('ignores a corrupt corpus and rebuilds it', async () => {
    const root = await makeRoot()
    const { library, bookId } = await seed(root)
    await library.searchBook(bookId, '河堤')
    const corpusPath = join(root, 'books', bookId, '.search-corpus.json')
    await writeFile(corpusPath, '{bad', 'utf8')
    const reopened = await NovelLibrary.open(root)
    expect((await reopened.searchBook(bookId, '河堤')).total).toBe(1)
    const parsed = JSON.parse(await readFile(corpusPath, 'utf8')) as { version: number }
    expect(parsed.version).toBe(2)
  })

  it('persists chapter prose once and derives the lowercase copy on load', async () => {
    const root = await makeRoot()
    const library = await NovelLibrary.open(root)
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: 'Chen Mo 在河堤收到七封信。',
      baseRevision: 1,
      source: 'author',
    })
    expect((await library.searchBook(book.id, '河堤')).total).toBe(1)

    const corpusPath = join(root, 'books', book.id, '.search-corpus.json')
    const corpus = JSON.parse(await readFile(corpusPath, 'utf8')) as {
      version: number
      entries: Array<Record<string, unknown>>
    }
    expect(corpus.version).toBe(2)
    expect(corpus.entries[0]?.content).toBe('Chen Mo 在河堤收到七封信。')
    expect('lower' in (corpus.entries[0] ?? {})).toBe(false)

    const reopened = await NovelLibrary.open(root)
    const lowered = await reopened.searchBook(book.id, 'chen mo')
    expect(lowered.total).toBe(1)
    expect(lowered.hits[0]?.snippet).toContain('Chen Mo')
  })

  it('rebuilds a corpus written before the lowercase copy was dropped', async () => {
    const root = await makeRoot()
    const { library, bookId } = await seed(root)
    await library.searchBook(bookId, '河堤')
    const corpusPath = join(root, 'books', bookId, '.search-corpus.json')
    const current = JSON.parse(await readFile(corpusPath, 'utf8')) as Record<string, unknown> & {
      bookUpdatedAt: string
    }
    await writeFile(corpusPath, JSON.stringify({
      version: 1,
      bookId,
      bookUpdatedAt: current.bookUpdatedAt,
      entries: [],
    }), 'utf8')

    const reopened = await NovelLibrary.open(root)
    expect((await reopened.searchBook(bookId, '河堤')).total).toBe(1)
    const rebuilt = JSON.parse(await readFile(corpusPath, 'utf8')) as { version: number; entries: unknown[] }
    expect(rebuilt.version).toBe(2)
    expect(rebuilt.entries).toHaveLength(1)
  })

  it('picks up a chapter added after the corpus was written', async () => {
    const root = await makeRoot()
    const { library, bookId } = await seed(root)
    await library.searchBook(bookId, '河堤')
    const extra = await library.createChapter(bookId, { title: '第二章' })
    await library.writeChapter(bookId, extra.id, {
      content: '河堤上多了一盏灯。',
      baseRevision: 1,
      source: 'author',
    })
    const result = await library.searchBook(bookId, '河堤')
    expect(result.total).toBe(2)
    expect(result.hits.map(hit => hit.chapterTitle)).toEqual(['第一章', '第二章'])
  })
})

it('pages long chapters without caching a second copy of the prose', async () => {
  const root = await makeRoot()
  const { library, bookId, chapterId } = await seed(root)
  const prefix = 'İ\r\n' + '山'.repeat(1_000_000)
  await library.writeChapter(bookId, chapterId, { content: prefix + '灯[火]灯[火]', baseRevision: 2, source: 'author' })
  const other = await library.createChapter(bookId, { title: '尾声' })
  await library.writeChapter(bookId, other.id, { content: '灯[火]', baseRevision: 1, source: 'author' })
  const first = await library.searchBook(bookId, '灯[火]', 1)
  expect(first.total).toBe(3)
  expect(first.hits[0]?.offset).toBe(prefix.length)
  expect(first.truncated).toBe(true)
  const page = await library.searchBook(bookId, '灯[火]', 2, 1)
  expect(page.hits.map(h => h.offset)).toEqual([prefix.length + 4, 0])
  expect(page.truncated).toBe(false)
  expect((await library.searchBookAll(bookId, '灯[火]')).total).toBe(3)
  await library.writeChapter(bookId, chapterId, { content: prefix, baseRevision: 3, source: 'author' })
  expect((await library.searchBook(bookId, '灯[火]')).total).toBe(1)
  await expect(stat(join(root, 'books', bookId, '.search-corpus.json'))).rejects.toMatchObject({ code: 'ENOENT' })
})
