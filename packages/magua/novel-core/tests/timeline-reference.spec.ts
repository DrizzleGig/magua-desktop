import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-timeline-ref-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('timeline chapter reference checks', () => {
  it('reports out-of-range chapter references and keeps valid ones', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    for (const title of ['第一章', '第二章', '第三章', '第四章', '第五章']) {
      await library.createChapter(book.id, { title })
    }
    await library.addCanon(book.id, { kind: 'timeline', name: '唐三拜师', detail: '第3章 唐三拜师' })
    await library.addCanon(book.id, { kind: 'timeline', name: '小舞拜师', detail: '第9章 小舞拜师' })
    await library.addCanon(book.id, { kind: 'timeline', name: '旧事', detail: '第0章 旧事' })
    await library.addCanon(book.id, { kind: 'timeline', name: '远行', detail: '第九章 远行' })

    const result = await library.checkCanon(book.id)
    const refs = result.issues.filter(issue => issue.kind === 'timeline-reference')
    expect(refs).toHaveLength(3)
    expect(refs.map(issue => issue.entryName).sort()).toEqual(['小舞拜师', '旧事', '远行'].sort())
    expect(refs.some(issue => issue.message.includes('超出本书 5 章'))).toBe(true)
    expect(refs.some(issue => issue.message.includes('章号必须从 1 开始'))).toBe(true)
    expect(refs.every(issue => issue.evidence !== undefined)).toBe(true)

    const first = await library.listChapters(book.id)
    const single = await library.checkCanon(book.id, first[0]?.id ?? '')
    expect(single.issues.filter(issue => issue.kind === 'timeline-reference')).toHaveLength(3)
  }, 15_000)
})
