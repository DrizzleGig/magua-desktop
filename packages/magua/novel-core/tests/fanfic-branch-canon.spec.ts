import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { filterCanonIssues, NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-branch-canon-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function seeded() {
  const library = await makeLibrary()
  const book = await library.createBook({ title: '分支 canon 书' })
  const first = await library.createChapter(book.id, { title: '第一章' })
  const second = await library.createChapter(book.id, { title: '第二章' })
  const firstMain = await library.writeChapter(book.id, first.id, {
    content: '断桩已经死了。', baseRevision: first.revision, source: 'author',
  })
  const secondMain = await library.writeChapter(book.id, second.id, {
    content: '风声很大。', baseRevision: second.revision, source: 'author',
  })
  await library.addCanon(book.id, { kind: 'entity', name: '断桩', detail: '断桩还活着' })
  const branch = await library.createFanficBranch(book.id, { name: 'A线' })
  return { library, book, firstMain, secondMain, branch }
}

describe('NovelLibrary.checkFanficBranchCanon', () => {
  it('scans branch prose instead of main and tags issues with branch chapter fields', async () => {
    const { library, book, firstMain, branch } = await seeded()
    const main = await library.checkCanon(book.id)
    expect(main.issues.some(issue => issue.kind === 'state-conflict' && issue.chapterId === firstMain.id)).toBe(true)

    const branchCheck = await library.checkFanficBranchCanon(book.id, branch.id)
    expect(branchCheck.fullBook).toBe(true)
    expect(branchCheck.checkedChapters).toBe(2)
    const conflict = branchCheck.issues.find(issue => issue.kind === 'state-conflict')
    expect(conflict).toMatchObject({
      chapterId: firstMain.id, chapterTitle: '第一章', chapterOrder: 1,
    })

    const single = await library.checkFanficBranchCanon(book.id, branch.id, firstMain.id)
    expect(single.fullBook).toBeUndefined()
    expect(single.checkedEntries).toBe(1)
    expect(single.issues.some(issue => issue.kind === 'state-conflict' && issue.chapterTitle === '第一章')).toBe(true)

    const fixed = await library.writeFanficBranchChapter(book.id, branch.id, firstMain.id, {
      content: '断桩还活着。', baseRevision: firstMain.revision,
    })
    expect((await library.checkFanficBranchCanon(book.id, branch.id)).issues
      .filter(issue => issue.kind === 'state-conflict')).toEqual([])
    expect((await library.checkFanficBranchCanon(book.id, branch.id, fixed.id)).issues).toEqual([])
    // Main manuscript is still contradictory.
    expect((await library.checkCanon(book.id)).issues.some(issue => issue.kind === 'state-conflict')).toBe(true)
  })

  it('rejects unknown branch and branch chapters with stable error codes', async () => {
    const { library, book, branch } = await seeded()
    await expect(library.checkFanficBranchCanon(book.id, 'branch-missing'))
      .rejects.toMatchObject({ code: 'BRANCH_NOT_FOUND' })
    await expect(library.checkFanficBranchCanon(book.id, branch.id, 'chapter-missing'))
      .rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
    await expect(library.checkFanficBranchCanon('book-missing', branch.id))
      .rejects.toMatchObject({ code: 'BOOK_NOT_FOUND' })
  })

  it('exempts the same evidence only on branch A while branch B and main still warn', async () => {
    const { library, book, firstMain, branch: branchA } = await seeded()
    const branchB = await library.createFanficBranch(book.id, { name: 'B线' })
    const checkA = await library.checkFanficBranchCanon(book.id, branchA.id)
    const checkB = await library.checkFanficBranchCanon(book.id, branchB.id)
    const issueA = checkA.issues.find(issue => issue.kind === 'state-conflict')!
    const issueB = checkB.issues.find(issue => issue.kind === 'state-conflict')!
    expect(issueB).toEqual(issueA)

    const recorded = await library.recordCanonException(book.id, {
      issue: issueA,
      branchId: branchA.id,
      decision: 'allow',
      reason: 'A 分支有意保留此偏离',
      at: '2026-12-17T03:00:00.000Z',
    })
    const filterA = filterCanonIssues(checkA, recorded.exceptions, branchA.id)
    const filterB = filterCanonIssues(checkB, recorded.exceptions, branchB.id)
    expect(filterA.unexempted.filter(issue => issue.kind === 'state-conflict')).toEqual([])
    expect(filterA.exempted).toHaveLength(1)
    expect(filterB.exempted).toEqual([])
    expect(filterB.unexempted.some(issue => issue.kind === 'state-conflict')).toBe(true)

    // Branch edits and branch-scoped decisions leave the main manuscript and canon evidence untouched.
    expect((await library.readChapter(book.id, firstMain.id)).content).toBe('断桩已经死了。')
    expect((await library.checkCanon(book.id)).issues.some(issue => issue.kind === 'state-conflict')).toBe(true)
    expect((await library.listCanon(book.id)).map(entry => entry.detail)).toEqual(['断桩还活着'])
  })
})
