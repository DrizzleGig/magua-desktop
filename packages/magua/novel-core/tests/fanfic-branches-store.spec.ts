import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  countWords, fanficBranchName, NovelLibrary, NovelNotFoundError,
} from '../src/index.ts'

const T1 = '2026-12-17T01:00:00.000Z'
const T2 = '2026-12-17T02:00:00.000Z'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-fanfic-branches-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function seedBook(library: NovelLibrary) {
  const book = await library.createBook({ title: '同人原作' })
  const first = await library.createChapter(book.id, { title: '第一章' })
  const second = await library.createChapter(book.id, { title: '第二章' })
  const firstWritten = await library.writeChapter(book.id, first.id, {
    content: '原作第一章。\n第二段。', baseRevision: first.revision, source: 'author',
  })
  const secondWritten = await library.writeChapter(book.id, second.id, {
    content: '原作第二章。', baseRevision: second.revision, source: 'author',
  })
  return { book, first: firstWritten, second: secondWritten }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('NovelLibrary fanfic branch work copies', () => {
  it('forks independent chapter copies from main and leaves main unchanged', async () => {
    const library = await makeLibrary()
    const { book, first, second } = await seedBook(library)
    const branch = await library.createFanficBranch(book.id, {
      name: '  if线  ', forkAnchor: { chapterId: first.id, offset: 3 }, at: T1,
    })
    expect(branch.id).toMatch(/^branch-/u)
    expect(branch).toMatchObject({
      schemaVersion: 1, bookId: book.id, name: 'if线', parentBranchId: null, originSnapshotId: null,
      baseRevision: 0, draftRevision: 0, chapterCount: 2, forkAnchor: { chapterId: first.id, offset: 3 },
      createdAt: T1, updatedAt: T1,
    })
    expect(branch.wordCount).toBe(countWords(first.content) + countWords(second.content))

    const read = await library.readFanficBranch(book.id, branch.id)
    expect(read.chapters.map(chapter => chapter.content)).toEqual([first.content, second.content])
    expect(read.chapters.map(chapter => chapter.id)).toEqual([first.id, second.id])

    const written = await library.writeFanficBranchChapter(book.id, branch.id, first.id, {
      content: '分支改写第一章。', baseRevision: first.revision, at: T2,
    })
    expect(written.revision).toBe(first.revision + 1)
    expect(written.wordCount).toBe(countWords('分支改写第一章。'))
    expect((await library.readChapter(book.id, first.id)).content).toBe(first.content)

    const after = await library.readFanficBranch(book.id, branch.id)
    expect(after.branch.draftRevision).toBe(1)
    expect(after.branch.updatedAt).toBe(T2)
    expect(after.branch.wordCount).toBe(countWords('分支改写第一章。') + countWords(second.content))
    expect(after.chapters[0]?.content).toBe('分支改写第一章。')
    expect(after.chapters[1]?.content).toBe(second.content)

    const reopened = await NovelLibrary.open(library.root)
    expect((await reopened.readFanficBranch(book.id, branch.id)).chapters[0]?.content).toBe('分支改写第一章。')
    expect((await library.listFanficBranches(book.id)).map(item => item.id)).toEqual([branch.id])
  })

  it('forks A/B branches independently and rejects stale branch revisions', async () => {
    const library = await makeLibrary()
    const { book, first } = await seedBook(library)
    const a = await library.createFanficBranch(book.id, { name: 'A线', at: T1 })
    await library.writeFanficBranchChapter(book.id, a.id, first.id, {
      content: 'A线保留偏离。', baseRevision: first.revision, at: T1,
    })
    const b = await library.createFanficBranch(book.id, { name: 'B线', parentBranchId: a.id, at: T2 })
    expect(b.parentBranchId).toBe(a.id)
    expect(b.baseRevision).toBe(1)
    expect(b.draftRevision).toBe(0)
    expect((await library.readFanficBranch(book.id, b.id)).chapters[0]?.content).toBe('A线保留偏离。')

    const aChapter = (await library.readFanficBranch(book.id, a.id)).chapters[0]!
    const bChapter = (await library.readFanficBranch(book.id, b.id)).chapters[0]!
    const bWritten = await library.writeFanficBranchChapter(book.id, b.id, first.id, {
      content: 'B线按原作调整。', baseRevision: bChapter.revision, at: T2,
    })
    expect(bWritten.revision).toBe(bChapter.revision + 1)
    expect((await library.readFanficBranch(book.id, a.id)).chapters[0]?.content).toBe('A线保留偏离。')
    expect((await library.readChapter(book.id, first.id)).content).toBe(first.content)

    await expect(library.writeFanficBranchChapter(book.id, b.id, first.id, {
      content: 'stale', baseRevision: bChapter.revision,
    })).rejects.toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: bChapter.revision + 1 })
    const afterStale = await library.readFanficBranch(book.id, b.id)
    expect(afterStale.chapters[0]?.content).toBe('B线按原作调整。')
    expect(afterStale.branch.draftRevision).toBe(1)
    expect(aChapter.content).toBe('A线保留偏离。')

    expect((await library.listFanficBranches(book.id)).map(item => item.name)).toEqual(['A线', 'B线'])
  })

  it('validates names and fork anchors before creating a branch', async () => {
    const library = await makeLibrary()
    const { book, first } = await seedBook(library)
    expect(fanficBranchName(' if线 ')).toBe('if线')
    expect(() => fanficBranchName('')).toThrow('分支名称不能为空')
    expect(() => fanficBranchName('main')).toThrow('保留名称')
    expect(() => fanficBranchName('a\nb')).toThrow('控制字符')

    await library.createFanficBranch(book.id, { name: 'if线' })
    await expect(library.createFanficBranch(book.id, { name: ' if线 ' })).rejects.toThrow('已存在同名分支')
    await expect(library.createFanficBranch(book.id, { name: 'x', forkAnchor: { chapterId: 'no-such', offset: 0 } }))
      .rejects.toThrow('分支起点章节不存在')
    await expect(library.createFanficBranch(book.id, { name: 'x', forkAnchor: { chapterId: first.id, offset: first.content.length + 1 } }))
      .rejects.toThrow('分支起点偏移超出')
    expect((await library.listFanficBranches(book.id)).map(item => item.name)).toEqual(['if线'])
  })

  it('renames and deletes leaf branches but keeps a parent with children', async () => {
    const library = await makeLibrary()
    const { book } = await seedBook(library)
    const parent = await library.createFanficBranch(book.id, { name: 'A线' })
    const child = await library.createFanficBranch(book.id, { name: 'B线', parentBranchId: parent.id })
    await expect(library.renameFanficBranch(book.id, parent.id, 'B线')).rejects.toThrow('已存在同名分支')
    const renamed = await library.renameFanficBranch(book.id, parent.id, 'A线（修订）', T2)
    expect(renamed.name).toBe('A线（修订）')
    expect(renamed.updatedAt).toBe(T2)
    expect(renamed.draftRevision).toBe(0)
    expect((await library.readFanficBranch(book.id, child.id)).branch.parentBranchId).toBe(parent.id)

    await expect(library.deleteFanficBranch(book.id, parent.id)).rejects.toThrow('还有子分支')
    expect(await library.deleteFanficBranch(book.id, child.id)).toBe(true)
    expect(await library.deleteFanficBranch(book.id, child.id)).toBe(false)
    expect(await library.deleteFanficBranch(book.id, parent.id)).toBe(true)
    expect(await library.listFanficBranches(book.id)).toEqual([])
  })

  it('rejects unknown branch ids with BRANCH_NOT_FOUND', async () => {
    const library = await makeLibrary()
    const { book, first } = await seedBook(library)
    await expect(library.readFanficBranch(book.id, 'branch-missing')).rejects.toBeInstanceOf(NovelNotFoundError)
    await expect(library.readFanficBranch(book.id, 'branch-missing')).rejects.toMatchObject({ code: 'BRANCH_NOT_FOUND' })
    await expect(library.writeFanficBranchChapter(book.id, 'branch-missing', first.id, {
      content: 'x', baseRevision: 1,
    })).rejects.toMatchObject({ code: 'BRANCH_NOT_FOUND' })
  })
})
