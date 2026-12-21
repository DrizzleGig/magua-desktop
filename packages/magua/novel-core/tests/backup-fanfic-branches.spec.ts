import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const T1 = '2026-12-17T01:00:00.000Z'
const T2 = '2026-12-17T02:00:00.000Z'
const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-branch-backup-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function makeTarget(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'magua-branch-backup-target-'))
  roots.push(parent)
  return join(parent, 'library')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function seeded() {
  const library = await makeLibrary()
  const book = await library.createBook({ title: '分支备份书' })
  const first = await library.createChapter(book.id, { title: '第一章' })
  const second = await library.createChapter(book.id, { title: '第二章' })
  const firstMain = await library.writeChapter(book.id, first.id, {
    content: '主稿第一章。', baseRevision: first.revision, source: 'author',
  })
  const secondMain = await library.writeChapter(book.id, second.id, {
    content: '主稿第二章。', baseRevision: second.revision, source: 'author',
  })
  const a = await library.createFanficBranch(book.id, {
    name: 'A线', forkAnchor: { chapterId: first.id, offset: 2 }, at: T1,
  })
  const aChapter = (await library.readFanficBranch(book.id, a.id)).chapters[0]!
  await library.writeFanficBranchChapter(book.id, a.id, first.id, {
    content: 'A线第一章。', baseRevision: aChapter.revision, at: T1,
  })
  const b = await library.createFanficBranch(book.id, { name: 'B线', parentBranchId: a.id, at: T2 })
  const bChapter = (await library.readFanficBranch(book.id, b.id)).chapters[1]!
  await library.writeFanficBranchChapter(book.id, b.id, second.id, {
    content: 'B线第二章。', baseRevision: bChapter.revision, at: T2,
  })
  return { library, book, firstMain, secondMain, a, b }
}

describe('fanfic branch backup and restore', () => {
  it('writes branches into a full backup and restores independent branch content with remapped chapter ids', async () => {
    const { library, firstMain, secondMain, a, b } = await seeded()
    const info = await library.createBackup({})
    const raw = JSON.parse(await readFile(join(library.backupRoot, info.name), 'utf8')) as {
      books: Array<{ branches?: unknown[] }>
    }
    expect(raw.books[0]?.branches).toHaveLength(2)

    const target = await makeTarget()
    const restored = await library.restoreBackup(info.name, target)
    expect(restored).toMatchObject({ books: 1, chapters: 2 })

    const reopened = await NovelLibrary.open(target)
    const restoredBook = (await reopened.listBooks())[0]!
    const mainChapters = await reopened.listChapters(restoredBook.id)
    const branches = await reopened.listFanficBranches(restoredBook.id)
    expect(branches.map(branch => branch.name)).toEqual(['A线', 'B线'])
    const restoredA = branches.find(branch => branch.name === 'A线')!
    const restoredB = branches.find(branch => branch.name === 'B线')!
    expect(restoredA.parentBranchId).toBeNull()
    expect(restoredB.parentBranchId).toBe(restoredA.id)
    expect(restoredB.baseRevision).toBe(1)
    expect(restoredA.draftRevision).toBe(1)
    expect(restoredB.draftRevision).toBe(1)
    expect(restoredA.forkAnchor).toEqual({ chapterId: mainChapters[0]!.id, offset: 2 })

    const fileA = await reopened.readFanficBranch(restoredBook.id, restoredA.id)
    const fileB = await reopened.readFanficBranch(restoredBook.id, restoredB.id)
    expect(fileA.chapters.map(chapter => chapter.id)).toEqual(mainChapters.map(chapter => chapter.id))
    expect(fileB.chapters.map(chapter => chapter.id)).toEqual(mainChapters.map(chapter => chapter.id))
    expect(fileA.chapters.map(chapter => chapter.content)).toEqual(['A线第一章。', '主稿第二章。'])
    expect(fileB.chapters.map(chapter => chapter.content)).toEqual(['A线第一章。', 'B线第二章。'])
    const revisionsA = await reopened.listFanficBranchRevisions(restoredBook.id, restoredA.id, mainChapters[0]!.id)
    expect(revisionsA.map(revision => revision.source)).toEqual(['fork', 'author'])
    expect(revisionsA.map(revision => revision.content)).toEqual(['主稿第一章。', 'A线第一章。'])
    expect(revisionsA.every(revision => revision.chapterId === mainChapters[0]!.id)).toBe(true)

    const restoredMain = await reopened.readChapter(restoredBook.id, mainChapters[0]!.id)
    expect(restoredMain.content).toBe(firstMain.content)
    expect((await reopened.readChapter(restoredBook.id, mainChapters[1]!.id)).content).toBe(secondMain.content)
    expect(restoredA.baseRevision).toBe(a.baseRevision)
    expect(restoredA.forkAnchor).not.toEqual(b.forkAnchor)
  })

  it('rejects a backup whose branch file is inconsistent with its metadata', async () => {
    const { library } = await seeded()
    const info = await library.createBackup({})
    const file = join(library.backupRoot, info.name)
    const raw = JSON.parse(await readFile(file, 'utf8')) as {
      books: Array<{ branches?: Array<{ branch: { wordCount: number } }> }>
    }
    raw.books[0]!.branches![0]!.branch.wordCount += 1
    await writeFile(file, JSON.stringify(raw), 'utf8')
    await expect(library.restoreBackup(info.name, await makeTarget())).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('includes branch books in incremental backups and omits branches from chapter-selective backups', async () => {
    const { library, book, firstMain } = await seeded()
    const full = await library.createBackup({})
    await new Promise(resolve => setTimeout(resolve, 5))
    const branchList = await library.listFanficBranches(book.id)
    const firstBranch = branchList[0]!
    const branchChapter = (await library.readFanficBranch(book.id, firstBranch.id)).chapters[0]!
    await library.writeFanficBranchChapter(book.id, firstBranch.id, firstMain.id, {
      content: 'A线再改。', baseRevision: branchChapter.revision,
    })
    const delta = await library.createBackup({ incremental: true })
    expect(delta.books).toBe(1)
    expect(delta.skippedBooks).toBe(0)
    const deltaRaw = JSON.parse(await readFile(join(library.backupRoot, delta.name), 'utf8')) as {
      books: Array<{ branches?: unknown[] }>
    }
    expect(deltaRaw.books[0]?.branches).toHaveLength(2)

    const partial = await library.createBackup({ chapterIds: [firstMain.id] })
    const partialRaw = JSON.parse(await readFile(join(library.backupRoot, partial.name), 'utf8')) as {
      books: Array<{ branches?: unknown[] }>
    }
    expect(partialRaw.books[0]?.branches).toBeUndefined()
    expect(full.books).toBe(1)
  })
})
