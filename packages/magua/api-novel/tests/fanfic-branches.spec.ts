/** Remote fanfic-branch methods forward through the Host service and preserve NovelError mappings. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NovelService } from '@magua/novel-host'
import { NovelController } from '../src/index.ts'
import type {
  CanonCheckResult, CreateFanficBranchInput, FanficBranch, FanficBranchFile, FanficBranchRevision,
  RestoreFanficBranchRevisionInput, WriteFanficBranchChapterInput,
} from '../src/types.ts'

const T1 = '2026-12-17T01:00:00.000Z'
const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function createController(service: object): NovelController {
  const ctx = new Context()
  ctx.provide('novel', service)
  return new NovelController(ctx)
}

async function makeRealController(): Promise<{ controller: NovelController; service: NovelService; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-api-fanfic-branches-'))
  roots.push(root)
  const service = new NovelService()
  await service.open(root)
  return { controller: createController(service), service, root }
}

const branch: FanficBranch = {
  schemaVersion: 1, id: 'branch-1', bookId: 'book-1', name: 'if线', parentBranchId: null,
  originSnapshotId: null, baseRevision: 0, forkAnchor: null, createdAt: T1, updatedAt: T1,
  draftRevision: 0, chapterCount: 1, wordCount: 3,
}

describe('NovelController fanfic branch Remote methods', () => {
  it('forwards each method call to the novel service and returns its result unchanged', async () => {
    const file: FanficBranchFile = {
      schemaVersion: 1, branch, chapters: [{
        id: 'ch-1', bookId: 'book-1', title: '第一章', order: 1, revision: 1, wordCount: 3,
        createdAt: T1, updatedAt: T1, content: '原稿。',
      }],
    }
    const listFanficBranches = vi.fn(async () => [branch])
    const readFanficBranch = vi.fn(async () => file)
    const createFanficBranch = vi.fn(async () => branch)
    const writeFanficBranchChapter = vi.fn(async () => file.chapters[0])
    const renameFanficBranch = vi.fn(async () => ({ ...branch, name: '新名' }))
    const deleteFanficBranch = vi.fn(async () => true)
    const revision: FanficBranchRevision = {
      chapterId: 'ch-1', revision: 1, content: '原稿。', wordCount: 3, at: T1, source: 'fork',
    }
    const listFanficBranchRevisions = vi.fn(async () => [revision])
    const restoreFanficBranchRevision = vi.fn(async () => file.chapters[0])
    const canonResult: CanonCheckResult = { issues: [], checkedEntries: 0, checkedAt: T1 }
    const checkFanficBranchCanon = vi.fn(async () => canonResult)
    const controller = createController({
      listFanficBranches, readFanficBranch, createFanficBranch, writeFanficBranchChapter,
      renameFanficBranch, deleteFanficBranch, listFanficBranchRevisions, restoreFanficBranchRevision,
      checkFanficBranchCanon,
    })
    const createInput: CreateFanficBranchInput = { name: 'if线', at: T1 }
    const writeInput: WriteFanficBranchChapterInput = { content: '原稿。', baseRevision: 1 }
    const restoreInput: RestoreFanficBranchRevisionInput = { chapterId: 'ch-1', revision: 1, baseRevision: 2 }

    expect(await controller.listFanficBranches('book-1')).toEqual([branch])
    expect(await controller.readFanficBranch('book-1', 'branch-1')).toBe(file)
    expect(await controller.createFanficBranch('book-1', createInput)).toBe(branch)
    expect(await controller.writeFanficBranchChapter('book-1', 'branch-1', 'ch-1', writeInput)).toBe(file.chapters[0])
    expect(await controller.renameFanficBranch('book-1', 'branch-1', '新名')).toMatchObject({ name: '新名' })
    expect(await controller.deleteFanficBranch('book-1', 'branch-1')).toBe(true)
    expect(await controller.listFanficBranchRevisions('book-1', 'branch-1', 'ch-1')).toEqual([revision])
    expect(await controller.restoreFanficBranchRevision('book-1', 'branch-1', restoreInput)).toBe(file.chapters[0])
    expect(await controller.checkFanficBranchCanon('book-1', 'branch-1', 'ch-1')).toBe(canonResult)
    expect(listFanficBranches).toHaveBeenCalledWith('book-1')
    expect(readFanficBranch).toHaveBeenCalledWith('book-1', 'branch-1')
    expect(createFanficBranch).toHaveBeenCalledWith('book-1', createInput)
    expect(writeFanficBranchChapter).toHaveBeenCalledWith('book-1', 'branch-1', 'ch-1', writeInput)
    expect(renameFanficBranch).toHaveBeenCalledWith('book-1', 'branch-1', '新名')
    expect(deleteFanficBranch).toHaveBeenCalledWith('book-1', 'branch-1')
    expect(listFanficBranchRevisions).toHaveBeenCalledWith('book-1', 'branch-1', 'ch-1')
    expect(restoreFanficBranchRevision).toHaveBeenCalledWith('book-1', 'branch-1', restoreInput)
    expect(checkFanficBranchCanon).toHaveBeenCalledWith('book-1', 'branch-1', 'ch-1')
  })

  it('roundtrips create, read, write, rename and delete through a real library', async () => {
    const { controller, service } = await makeRealController()
    const book = await service.createBook({ title: '分支书' })
    const chapter = await service.createChapter(book.id, { title: '第一章' })
    const written = await service.writeChapter(book.id, chapter.id, {
      content: '原作正文。', baseRevision: chapter.revision, source: 'author',
    })
    const created = await controller.createFanficBranch(book.id, { name: 'if线', at: T1 })
    expect(created).toMatchObject({ name: 'if线', parentBranchId: null, draftRevision: 0, chapterCount: 1 })
    expect(await controller.listFanficBranches(book.id)).toEqual([created])
    const read = await controller.readFanficBranch(book.id, created.id)
    expect(read.chapters[0]?.content).toBe(written.content)
    const changed = await controller.writeFanficBranchChapter(book.id, created.id, chapter.id, {
      content: '分支正文。', baseRevision: written.revision, at: T1,
    })
    expect(changed.content).toBe('分支正文。')
    expect((await controller.readFanficBranch(book.id, created.id)).branch.draftRevision).toBe(1)
    const revisions = await controller.listFanficBranchRevisions(book.id, created.id, chapter.id)
    expect(revisions.map(revision => revision.source)).toEqual(['fork', 'author'])
    const restored = await controller.restoreFanficBranchRevision(book.id, created.id, {
      chapterId: chapter.id, revision: written.revision, baseRevision: changed.revision,
    })
    expect(restored.content).toBe('原作正文。')
    expect((await service.readChapter(book.id, chapter.id)).content).toBe('原作正文。')
    expect((await controller.renameFanficBranch(book.id, created.id, '另一条时间线')).name).toBe('另一条时间线')
    expect(await controller.deleteFanficBranch(book.id, created.id)).toBe(true)
    expect(await controller.listFanficBranches(book.id)).toEqual([])
  })

  it('maps a missing branch to a stable Remote error and keeps book errors intact', async () => {
    const { controller, service } = await makeRealController()
    const book = await service.createBook({ title: '分支书' })
    await expect(controller.readFanficBranch(book.id, 'branch-missing')).rejects.toMatchObject({
      isDSHRemoteError: true, code: 'novel/rejected', details: { code: 'BRANCH_NOT_FOUND' },
    })
    await expect(controller.createFanficBranch(book.id, { name: 'main' })).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
    })
    await expect(controller.listFanficBranches('missing-book')).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'BOOK_NOT_FOUND' },
    })
  })
})
