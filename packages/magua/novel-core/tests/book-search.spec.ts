import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-search-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function seed(library: NovelLibrary): Promise<{ bookId: string; firstId: string; secondId: string }> {
  const book = await library.createBook({ title: '长夜' })
  const first = await library.createChapter(book.id, { title: '第一章' })
  const second = await library.createChapter(book.id, { title: '第二章' })
  await library.writeChapter(book.id, first.id, {
    content: '陈默在河堤收到七封信，天还没亮。',
    baseRevision: 1,
    source: 'author',
  })
  await library.writeChapter(book.id, second.id, {
    content: '陈默走到码头，灯下有一个人。',
    baseRevision: 1,
    source: 'author',
  })
  return { bookId: book.id, firstId: first.id, secondId: second.id }
}

describe('NovelLibrary.searchBook', () => {
  it('returns every matching chapter with a snippet and offset', async () => {
    const library = await makeLibrary()
    const { bookId } = await seed(library)
    const result = await library.searchBook(bookId, '陈默')
    expect(result.query).toBe('陈默')
    expect(result.hits.map(hit => hit.chapterTitle)).toEqual(['第一章', '第二章'])
    expect(result.hits[0]?.offset).toBe(0)
    expect(result.hits[0]?.snippet).toContain('七封信')
    expect(result.total).toBe(2)
    expect(result.truncated).toBe(false)
  })

  it('is case-insensitive and returns no hits for absent text', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '英文' })
    const chapter = await library.createChapter(book.id, { title: 'One' })
    await library.writeChapter(book.id, chapter.id, { content: 'The Lantern is bright.', baseRevision: 1, source: 'author' })
    expect((await library.searchBook(book.id, 'lantern')).hits).toHaveLength(1)
    expect((await library.searchBook(book.id, 'missing')).hits).toEqual([])
  })

  it('rejects an empty query', async () => {
    const library = await makeLibrary()
    const { bookId } = await seed(library)
    await expect(library.searchBook(bookId, '   ')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('caps the number of hits', async () => {
    const library = await makeLibrary()
    const { bookId } = await seed(library)
    const result = await library.searchBook(bookId, '陈默', 1)
    expect(result.hits).toHaveLength(1)
    expect(result.total).toBe(2)
    expect(result.truncated).toBe(true)
  })

  it('counts every occurrence and pages through hits', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '计数' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '陈默陈默，陈默走了。',
      baseRevision: 1,
      source: 'author',
    })
    const first = await library.searchBook(book.id, '陈默', 2)
    expect(first.total).toBe(3)
    expect(first.hits).toHaveLength(2)
    expect(first.hits.map(hit => hit.offset)).toEqual([0, 2])
    expect(first.truncated).toBe(true)

    const second = await library.searchBook(book.id, '陈默', 2, 2)
    expect(second.total).toBe(3)
    expect(second.hits.map(hit => hit.offset)).toEqual([5])
    expect(second.truncated).toBe(false)

    const beyond = await library.searchBook(book.id, '陈默', 2, 3)
    expect(beyond.hits).toEqual([])
    expect(beyond.total).toBe(3)
    expect(beyond.truncated).toBe(false)
  })

  it('refreshes cached text when a chapter revision changes', async () => {
    const library = await makeLibrary()
    const { bookId, firstId } = await seed(library)
    expect(await library.searchBook(bookId, '陈默')).toMatchObject({ hits: [{ chapterTitle: '第一章' }, { chapterTitle: '第二章' }] })
    await library.writeChapter(bookId, firstId, {
      content: '断桩立在河堤上，陈默没有回头。',
      baseRevision: 2,
      source: 'author',
    })
    expect((await library.searchBook(bookId, '七封信')).hits).toEqual([])
    const result = await library.searchBook(bookId, '断桩')
    expect(result.hits.map(hit => hit.chapterTitle)).toEqual(['第一章'])
    expect(result.hits[0]?.snippet).toContain('陈默没有回头')
  })

  it('collects every match in one scan beyond the paged cap', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '全量' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, {
      content: '唐三 '.repeat(250),
      baseRevision: 1,
      source: 'author',
    })
    const all = await library.searchBookAll(book.id, '唐三')
    expect(all.total).toBe(250)
    expect(all.hits).toHaveLength(250)
    expect(all.truncated).toBe(false)

    const page = await library.searchBook(book.id, '唐三', 200, 0)
    expect(page.hits).toHaveLength(200)
    expect(page.truncated).toBe(true)

    const capped = await library.searchBookAll(book.id, '唐三', 10)
    expect(capped.total).toBe(250)
    expect(capped.hits).toHaveLength(10)
    expect(capped.truncated).toBe(true)
  })

  it('rejects an empty full-book query', async () => {
    const library = await makeLibrary()
    const { bookId } = await seed(library)
    await expect(library.searchBookAll(bookId, '  ')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
