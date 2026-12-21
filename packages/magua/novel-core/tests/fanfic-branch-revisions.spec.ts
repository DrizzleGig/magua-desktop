import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const T1 = '2026-12-17T01:00:00.000Z'
const T2 = '2026-12-17T02:00:00.000Z'
const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-branch-revisions-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function seeded() {
  const library = await makeLibrary()
  const book = await library.createBook({ title: '分支版本书' })
  const chapter = await library.createChapter(book.id, { title: '第一章' })
  const main = await library.writeChapter(book.id, chapter.id, {
    content: '主稿原句。', baseRevision: chapter.revision, source: 'author',
  })
  const branch = await library.createFanficBranch(book.id, { name: 'if线', at: T1 })
  return { library, book, chapter: main, branch }
}

describe('fanfic branch chapter revisions', () => {
  it('records a fork snapshot and each branch write as an ordered revision', async () => {
    const { library, book, chapter, branch } = await seeded()
    let revisions = await library.listFanficBranchRevisions(book.id, branch.id, chapter.id)
    expect(revisions).toHaveLength(1)
    expect(revisions[0]).toMatchObject({
      chapterId: chapter.id, revision: chapter.revision, content: '主稿原句。', source: 'fork', at: T1,
    })
    const first = await library.writeFanficBranchChapter(book.id, branch.id, chapter.id, {
      content: '分支第一版。', baseRevision: chapter.revision, at: T1,
    })
    const second = await library.writeFanficBranchChapter(book.id, branch.id, chapter.id, {
      content: '分支第二版。', baseRevision: first.revision, at: T2,
    })
    revisions = await library.listFanficBranchRevisions(book.id, branch.id, chapter.id)
    expect(revisions.map(item => [item.revision, item.source, item.content])).toEqual([
      [chapter.revision, 'fork', '主稿原句。'],
      [first.revision, 'author', '分支第一版。'],
      [second.revision, 'author', '分支第二版。'],
    ])
    expect((await library.listFanficBranchRevisions(book.id, branch.id)).length).toBe(3)
    expect(await library.listFanficBranchRevisions(book.id, branch.id, 'other-chapter')).toEqual([])
  })

  it('restores an earlier branch revision as a new revision without touching main', async () => {
    const { library, book, chapter, branch } = await seeded()
    const first = await library.writeFanficBranchChapter(book.id, branch.id, chapter.id, {
      content: '分支第一版。', baseRevision: chapter.revision, at: T1,
    })
    const second = await library.writeFanficBranchChapter(book.id, branch.id, chapter.id, {
      content: '分支第二版。', baseRevision: first.revision, at: T2,
    })
    const restored = await library.restoreFanficBranchRevision(book.id, branch.id, {
      chapterId: chapter.id, revision: chapter.revision, baseRevision: second.revision, at: T2,
    })
    expect(restored.content).toBe('主稿原句。')
    expect(restored.revision).toBe(second.revision + 1)
    expect(restored.wordCount).toBe(5)
    const after = await library.readFanficBranch(book.id, branch.id)
    expect(after.branch.draftRevision).toBe(3)
    expect(after.chapters[0]?.content).toBe('主稿原句。')
    expect((await library.readChapter(book.id, chapter.id)).content).toBe('主稿原句。')
    const revisions = await library.listFanficBranchRevisions(book.id, branch.id, chapter.id)
    expect(revisions.at(-1)).toMatchObject({
      revision: restored.revision, source: 'restore', content: '主稿原句。', at: T2,
    })
    // The pre-restore content remains in history and can itself be restored again.
    const back = await library.restoreFanficBranchRevision(book.id, branch.id, {
      chapterId: chapter.id, revision: second.revision, baseRevision: restored.revision,
    })
    expect(back.content).toBe('分支第二版。')
    expect(back.revision).toBe(restored.revision + 1)
  })

  it('rejects a stale base revision and an unknown target revision without changing the branch', async () => {
    const { library, book, chapter, branch } = await seeded()
    const first = await library.writeFanficBranchChapter(book.id, branch.id, chapter.id, {
      content: '分支第一版。', baseRevision: chapter.revision, at: T1,
    })
    await expect(library.restoreFanficBranchRevision(book.id, branch.id, {
      chapterId: chapter.id, revision: chapter.revision, baseRevision: chapter.revision,
    })).rejects.toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: first.revision })
    await expect(library.restoreFanficBranchRevision(book.id, branch.id, {
      chapterId: chapter.id, revision: 999, baseRevision: first.revision,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    const after = await library.readFanficBranch(book.id, branch.id)
    expect(after.chapters[0]?.content).toBe('分支第一版。')
    expect(after.branch.draftRevision).toBe(1)
  })
})
