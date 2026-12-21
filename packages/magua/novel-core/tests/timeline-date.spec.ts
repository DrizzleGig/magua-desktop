import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-timeline-date-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('timeline date checks', () => {
  it('rejects impossible dates and keeps valid leap dates', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.addCanon(book.id, { kind: 'timeline', name: '闰日', detail: '2020年2月29日 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '二月三十', detail: '2020年2月30日 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '十三月', detail: '2021年13月1日 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '四月三十一', detail: '2021-04-31 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '合法短月', detail: '2021-4-30 立春' })

    const result = await library.checkCanon(book.id)
    const dates = result.issues.filter(issue => issue.kind === 'timeline-date')
    expect(dates).toHaveLength(3)
    expect(dates.map(issue => issue.entryName).sort())
      .toEqual(['二月三十', '十三月', '四月三十一'].sort())
    expect(dates.some(issue => issue.message.includes('该月只有 29 天'))).toBe(true)
    expect(dates.some(issue => issue.message.includes('月份必须在 1–12'))).toBe(true)
    expect(dates.some(issue => issue.message.includes('该月只有 30 天'))).toBe(true)

    const single = await library.checkCanon(book.id, chapter.id)
    expect(single.issues.filter(issue => issue.kind === 'timeline-date')).toHaveLength(3)
  }, 15_000)
})
