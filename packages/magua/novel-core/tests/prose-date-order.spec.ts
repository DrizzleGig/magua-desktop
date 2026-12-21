import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-prose-date-order-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('prose date order checks', () => {
  it('reports a later chapter dated before the previous dated chapter', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    await library.writeChapter(book.id, first.id, {
      content: '2020年5月1日 出发。',
      baseRevision: 1,
      source: 'author',
    })
    await library.writeChapter(book.id, second.id, {
      content: '2020年4月1日 到达。',
      baseRevision: 1,
      source: 'author',
    })
    await library.writeChapter(book.id, third.id, {
      content: '没有写日期。',
      baseRevision: 1,
      source: 'author',
    })

    const result = await library.checkCanon(book.id)
    const order = result.issues.filter(issue => issue.kind === 'prose-date-order')
    expect(order).toHaveLength(1)
    expect(order[0]).toMatchObject({
      severity: 'warning',
      chapterId: second.id,
      chapterTitle: '第二章',
      chapterOrder: 2,
    })
    expect(order[0]?.message).toContain('2020年4月1日')
    expect(order[0]?.message).toContain('2020年5月1日')
    expect(order[0]?.evidence).toContain('第一章')
  }, 15_000)

  it('keeps ordered and undated chapters alone', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    const third = await library.createChapter(book.id, { title: '第三章' })
    await library.writeChapter(book.id, first.id, { content: '2020年3月1日 出发。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, second.id, { content: '2020年4月1日 到达。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, third.id, { content: '没有写日期。', baseRevision: 1, source: 'author' })

    const result = await library.checkCanon(book.id)
    expect(result.issues.filter(issue => issue.kind === 'prose-date-order')).toEqual([])
  }, 15_000)
})
