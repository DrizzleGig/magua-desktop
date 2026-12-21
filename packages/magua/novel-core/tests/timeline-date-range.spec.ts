import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-timeline-range-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('timeline date range checks', () => {
  it('reports reversed ranges and leaves valid or malformed ones alone', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.addCanon(book.id, { kind: 'timeline', name: '正序', detail: '2020-01-01—2020-02-01 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '反序', detail: '2020年3月1日 至 2020年2月1日 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '斜杠反序', detail: '2021/5/2～2021/5/1 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '端点非法', detail: '2021-02-30—2021-03-01 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '单日期', detail: '2021-04-30 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '中文正序', detail: '二〇二〇年一月一日 至 二〇二〇年二月一日 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '中文反序', detail: '二〇二〇年三月一日 至 二〇二〇年二月一日 事件' })
    await library.addCanon(book.id, { kind: 'timeline', name: '中文端点非法', detail: '二〇二一年二月二十九日 至 二〇二一年三月一日 事件' })

    const result = await library.checkCanon(book.id)
    const ranges = result.issues.filter(issue => issue.kind === 'timeline-date-range')
    expect(ranges).toHaveLength(3)
    expect(ranges.map(issue => issue.entryName).sort()).toEqual(['中文反序', '反序', '斜杠反序'].sort())
    expect(ranges.every(issue => issue.message.includes('起点'))).toBe(true)
    expect(result.issues.filter(issue => issue.kind === 'timeline-date')).toHaveLength(2)

    const single = await library.checkCanon(book.id, chapter.id)
    expect(single.issues.filter(issue => issue.kind === 'timeline-date-range')).toHaveLength(3)
  }, 15_000)
})
