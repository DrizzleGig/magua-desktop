import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-timeline-date-chain-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function addTimeline(library: NovelLibrary, bookId: string, name: string, detail: string): Promise<void> {
  await library.addCanon(bookId, { kind: 'timeline', name, detail })
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('timeline transitive date checks', () => {
  it('reports a multi-hop order contradicted by endpoint dates', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await library.createChapter(book.id, { title: '第一章' })
    await addTimeline(library, book.id, '甲事件', '2020-02-01 甲事件先于乙事件发生')
    await addTimeline(library, book.id, '乙事件', '乙事件先于丙事件发生')
    await addTimeline(library, book.id, '丙事件', '2020-01-01 丙事件')

    const result = await library.checkCanon(book.id)
    const chains = result.issues.filter(issue => issue.kind === 'timeline-date-chain')
    expect(chains).toHaveLength(1)
    expect(chains[0]?.entryName).toBe('甲事件')
    expect(chains[0]?.message).toContain('甲事件')
    expect(chains[0]?.message).toContain('丙事件')
    expect(chains[0]?.message).toContain('2020-02-01')
    expect(chains[0]?.message).toContain('2020-01-01')
    expect(chains[0]?.evidence).toContain('乙事件')
  }, 15_000)

  it('keeps a multi-hop order that agrees with endpoint dates', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await library.createChapter(book.id, { title: '第一章' })
    await addTimeline(library, book.id, '甲事件', '2020-01-01 甲事件先于乙事件发生')
    await addTimeline(library, book.id, '乙事件', '乙事件先于丙事件发生')
    await addTimeline(library, book.id, '丙事件', '2020-02-01 丙事件')

    const result = await library.checkCanon(book.id)
    expect(result.issues.filter(issue => issue.kind === 'timeline-date-chain')).toEqual([])
  }, 15_000)

  it('reports a direct edge written by an undated entry', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await library.createChapter(book.id, { title: '第一章' })
    await addTimeline(library, book.id, '甲事件', '2020-02-01 甲事件')
    await addTimeline(library, book.id, '乙事件', '甲事件先于丙事件发生')
    await addTimeline(library, book.id, '丙事件', '2020-01-01 丙事件')

    const result = await library.checkCanon(book.id)
    expect(result.issues.filter(issue => issue.kind === 'timeline-date-chain')).toHaveLength(1)
  }, 15_000)

  it('does not duplicate the direct dated-source date-order finding', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    await library.createChapter(book.id, { title: '第一章' })
    await addTimeline(library, book.id, '甲事件', '2020-02-01 甲事件先于丙事件发生')
    await addTimeline(library, book.id, '丙事件', '2020-01-01 丙事件')

    const result = await library.checkCanon(book.id)
    expect(result.issues.filter(issue => issue.kind === 'timeline-date-order')).toHaveLength(1)
    expect(result.issues.filter(issue => issue.kind === 'timeline-date-chain')).toEqual([])
  }, 15_000)
})
