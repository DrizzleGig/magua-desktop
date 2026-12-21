import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decodeNovelText, NovelLibrary, parseNovelText } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-import-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

const SAMPLE = [
  '斗罗大陆',
  '作者：唐家三少',
  '内容简介：',
  '　　一个关于武魂的故事。',
  '',
  '第一集 斗罗世界',
  '引子 穿越的唐家三少',
  '　　引子正文。',
  '',
  '第1章 斗罗大陆，异界唐三（一）',
  '　　第一章正文。',
  '第2章 异界唐三（二）',
  '　　第二章正文。',
  '',
  '第二集 史莱克',
  '第3章 七舍',
  '　　第三章正文。',
].join('\n')

describe('parseNovelText', () => {
  it('reads the header, preface, volumes, and numbered chapters', () => {
    const parsed = parseNovelText(SAMPLE, '斗罗大陆.txt')
    expect(parsed.title).toBe('斗罗大陆')
    expect(parsed.author).toBe('唐家三少')
    expect(parsed.description).toBe('一个关于武魂的故事。')
    expect(parsed.numberedChapterCount).toBe(3)
    expect(parsed.volumes).toEqual(['第一集 斗罗世界', '第二集 史莱克'])
    expect(parsed.chapters.map(chapter => chapter.title)).toEqual([
      '引子 穿越的唐家三少',
      '第1章 斗罗大陆，异界唐三（一）',
      '第2章 异界唐三（二）',
      '第3章 七舍',
    ])
    expect(parsed.chapters.map(chapter => chapter.volume)).toEqual([
      '第一集 斗罗世界',
      '第一集 斗罗世界',
      '第一集 斗罗世界',
      '第二集 史莱克',
    ])
    expect(parsed.chapters[0]?.content).toBe('　　引子正文。')
    expect(parsed.chapters[3]?.content).toBe('　　第三章正文。')
  })

  it('falls back to one chapter when no heading exists', () => {
    const parsed = parseNovelText('一段正文。\n第二段。', '我的书.txt')
    expect(parsed.title).toBe('我的书')
    expect(parsed.numberedChapterCount).toBe(0)
    expect(parsed.chapters).toHaveLength(1)
    expect(parsed.chapters[0]?.title).toBe('正文')
    expect(parsed.warnings[0]).toContain('未识别到')
  })

  it('keeps an unheaded preamble as 前言', () => {
    const parsed = parseNovelText('开场白。\n第1章 开始\n正文。', '书.txt')
    expect(parsed.chapters.map(chapter => chapter.title)).toEqual(['前言', '第1章 开始'])
    expect(parsed.chapters[0]?.content).toBe('开场白。')
  })

  it('decodes GB18030 without replacement characters', () => {
    const bytes = Uint8Array.from([0xB5, 0xDA, 0xD2, 0xBB, 0xD5, 0xC2, 0x0A, 0xD5, 0xFD, 0xCE, 0xC4])
    const decoded = decodeNovelText(bytes)
    expect(decoded.encoding).toBe('gb18030')
    expect(decoded.text).toBe('第一章\n正文')
  })

  it('decodes UTF-8 with a BOM and normalizes line endings', () => {
    const decoded = decodeNovelText(new TextEncoder().encode('\uFEFF第1章 开始\r\n正文'))
    expect(decoded.encoding).toBe('utf-8')
    expect(decoded.text).toBe('第1章 开始\n正文')
  })
})

describe('NovelLibrary.importTextBook', () => {
  it('creates the book and every chapter in one import', async () => {
    const library = await makeLibrary()
    const parsed = parseNovelText(SAMPLE, '斗罗大陆.txt')
    const book = await library.importTextBook({
      ...parsed,
      sourceHash: 'abc123',
      sourceName: '斗罗大陆.txt',
    })
    expect(book.chapterCount).toBe(4)
    expect(book.wordCount).toBe(parsed.chapters.reduce((sum, chapter) => sum + [...chapter.content.replace(/\s/gu, '')].length, 0))
    expect(book.sourceHash).toBe('abc123')
    const chapters = await library.listChapters(book.id)
    expect(chapters.map(chapter => chapter.order)).toEqual([1, 2, 3, 4])
    expect(chapters.map(chapter => chapter.title)).toEqual(parsed.chapters.map(chapter => chapter.title))
    expect(chapters[3]?.volume).toBe('第二集 史莱克')
    expect((await library.readChapter(book.id, chapters[0]!.id)).content).toBe('　　引子正文。')
  })

  it('stores a second copy instead of overwriting an existing book', async () => {
    const library = await makeLibrary()
    const parsed = parseNovelText(SAMPLE, '斗罗大陆.txt')
    await library.importTextBook({ ...parsed, sourceHash: 'same' })
    await library.importTextBook({ ...parsed, sourceHash: 'same' })
    expect(await library.listBooks()).toHaveLength(2)
  })

  it('rejects an empty import without leaving a book', async () => {
    const library = await makeLibrary()
    const parsed = parseNovelText(SAMPLE, '斗罗大陆.txt')
    await expect(library.importTextBook({ ...parsed, chapters: [] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    expect(await library.listBooks()).toHaveLength(0)
  })

  it('removes the staging directory when a chapter title is invalid', async () => {
    const library = await makeLibrary()
    const parsed = parseNovelText(SAMPLE, '斗罗大陆.txt')
    await expect(library.importTextBook({
      ...parsed,
      chapters: [parsed.chapters[0]!, { title: '   ', content: '正文', volume: null }],
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await library.listBooks()).toHaveLength(0)
    const staging = await readdir(join(library.root, '.imports')).catch(() => [])
    expect(staging).toEqual([])
  })

  it('cleans a stale staging directory on open', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-import-stale-'))
    roots.push(root)
    const stale = join(root, '.imports', 'abandoned.tmp')
    await mkdir(stale, { recursive: true })
    await NovelLibrary.open(root)
    await expect(readdir(stale)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
