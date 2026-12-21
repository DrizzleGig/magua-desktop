import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'
import type { CanonCheckResult, RecordCanonExceptionInput } from '../src/types.ts'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function seed() {
  const root = await mkdtemp(join(tmpdir(), 'canon-'))
  roots.push(root)
  const lib = await NovelLibrary.open(root)
  const { id: book } = await lib.createBook({ title: '同一预警' })
  const { id } = await lib.createChapter(book, { title: '章一' })
  const chapter = await lib.writeChapter(book, id, { content: '断桩已经死了。', baseRevision: 1, source: 'author' })
  await lib.addCanon(book, { kind: 'entity', name: '断桩', detail: '断桩还活着' })
  const { id: branch } = await lib.createFanficBranch(book, { name: '甲' })
  const other = await lib.createFanficBranch(book, { name: '乙' })
  const submit = (check: CanonCheckResult, branchId: string): RecordCanonExceptionInput => ({
    issue: structuredClone(check.issues[0]!),
    branchId,
    source: structuredClone(check.source),
    decision: 'allow',
    reason: '只认可已审阅版本',
    at: '2026-12-19T00:00:00.000Z',
    chapterRevision: chapter.revision,
  })
  const records = async () => (await NovelLibrary.open(root)).listCanonExceptions(book)
  return { lib, book, id, branch, other, submit, records }
}

describe('reviewed canon source', () => {
  it.each(['chapter', 'book'])('checks %s decisions against the original branch even with identical findings', async scope => {
    const { lib, book, id, branch, submit, records, other } = await seed()
    const scan = await lib.checkFanficBranchCanon(book, branch, scope === 'chapter' ? id : undefined)
    const input = submit(scan, branch)
    const write = (overrides: Partial<RecordCanonExceptionInput>) => lib.recordCanonException(book, { ...input, ...overrides })
    for (const replacement of [{ branchId: other.id }, { branchId: 'main' }, { source: undefined },
      { issue: { ...input.issue, message: '不同证据' } }, { chapterRevision: 3 }]) {
      await expect(write(replacement)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }
    expect(await records()).toEqual([])
    await write({})
    expect(await records()).toMatchObject([{ chapterRevision: 2, branchId: branch, revision: 1 }])
  })

  it('rejects late results after a save, revision restore and branch deletion even when prose returns', async () => {
    const { lib, book, id, branch, submit, records } = await seed()
    const input = submit(await lib.checkFanficBranchCanon(book, branch, id), branch)
    const write = () => lib.recordCanonException(book, input)
    await lib.writeFanficBranchChapter(book, branch, id, { content: '断桩还活着。', baseRevision: 2 })
    await expect(write()).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await lib.restoreFanficBranchRevision(book, branch, { chapterId: id, revision: 2, baseRevision: 3 })
    await expect(write()).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await lib.deleteFanficBranch(book, branch)
    await expect(write()).rejects.toMatchObject({ code: 'BRANCH_NOT_FOUND' })
    expect(await records()).toEqual([])
  })

  it('does not relabel a main finding with the version seen at click time', async () => {
    const { lib, book, id, submit, records } = await seed()
    const input = submit(await lib.checkCanon(book, id), 'main')
    await lib.writeChapter(book, id, { content: '断桩已经死了。风起。', baseRevision: 2, source: 'author' })
    await expect(lib.recordCanonException(book, { ...input, chapterRevision: 3 })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await records()).toEqual([])
  })
})
