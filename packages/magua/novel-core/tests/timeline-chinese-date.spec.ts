import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-timeline-chinese-date-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('Chinese timeline date checks', () => {
  it('validates Chinese-numeral dates with leap years', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.addCanon(book.id, { kind: 'timeline', name: '闰日', detail: '二〇二〇年二月二十九日 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '非法闰日', detail: '二〇二一年二月二十九日 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '非法月', detail: '二〇二一年十三月一日 立春' })
    await library.addCanon(book.id, { kind: 'timeline', name: '年末', detail: '二〇二一年十二月三十一日 立春' })

    const result = await library.checkCanon(book.id)
    const dates = result.issues.filter(issue => issue.kind === 'timeline-date')
    expect(dates).toHaveLength(2)
    expect(dates.map(issue => issue.entryName).sort()).toEqual(['非法月', '非法闰日'].sort())
    expect(dates.some(issue => issue.message.includes('该月只有 28 天'))).toBe(true)
    expect(dates.some(issue => issue.message.includes('月份必须在 1–12'))).toBe(true)

    const single = await library.checkCanon(book.id, chapter.id)
    expect(single.issues.filter(issue => issue.kind === 'timeline-date')).toHaveLength(2)
  }, 15_000)
})
