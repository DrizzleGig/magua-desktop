/** Remote canon exceptions forward through the Host service and preserve NovelError mappings. */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NovelError, NovelNotFoundError } from '@magua/novel-core'
import { NovelService } from '@magua/novel-host'
import { NovelController } from '../src/index.ts'
import type {
  CanonException, CanonIssue, RecordCanonExceptionInput, RecordCanonExceptionResult,
} from '../src/types.ts'

const T0 = '2026-12-16T10:00:00.000Z'
const T1 = '2026-12-16T11:00:00.000Z'
const T2 = '2026-12-16T12:00:00.000Z'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function finding(overrides: Partial<CanonIssue> = {}): CanonIssue {
  return {
    kind: 'state-conflict',
    severity: 'warning',
    entryId: 'entry-tang',
    entryName: '唐三',
    message: 'canon「唐三」写「生死」状态，本章写相反状态',
    evidence: '唐三已经死了。',
    chapterId: 'ch-1',
    chapterTitle: '第一章',
    chapterOrder: 1,
    ...overrides,
  }
}

function canonOnlyFinding(): CanonIssue {
  return {
    kind: 'empty-detail',
    severity: 'info',
    entryId: 'entry-rule',
    entryName: '魂环规则',
    message: 'canon「魂环规则」没有说明',
  }
}

function noEntryFinding(): CanonIssue {
  return {
    kind: 'state-conflict',
    severity: 'warning',
    message: 'canon 条目缺少 id 与名称',
    chapterId: 'ch-1',
  }
}

function inputFor(
  branchId: string,
  at: string,
  issue: CanonIssue = finding(),
  overrides: Partial<RecordCanonExceptionInput> = {},
): RecordCanonExceptionInput {
  return {
    issue,
    branchId,
    decision: 'allow',
    reason: '此分支有意保留该设定',
    at,
    ...overrides,
  }
}

function createController(service: object): NovelController {
  const ctx = new Context()
  ctx.provide('novel', service)
  return new NovelController(ctx)
}

async function makeRealController(): Promise<{ controller: NovelController; service: NovelService; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-api-canon-exceptions-'))
  roots.push(root)
  const service = new NovelService()
  await service.open(root)
  return { controller: createController(service), service, root }
}

describe('NovelController canon exception Remote methods', () => {
  it('forwards each method call to the novel service and returns its result unchanged', async () => {
    const exception: CanonException = {
      id: 'canon-exception.v1:abc',
      branchId: 'branch-a',
      entryId: 'entry-tang',
      entryName: '唐三',
      issueKind: 'state-conflict',
      chapterId: 'ch-1',
      evidenceHash: 'b'.repeat(64),
      issueFingerprint: 'f'.repeat(64),
      decision: 'allow',
      reason: '此分支有意保留该设定',
      createdAt: T0,
      updatedAt: T0,
      revision: 1,
    }
    const result: RecordCanonExceptionResult = { exceptions: [exception], exception }
    const listCanonExceptions = vi.fn(async () => [exception])
    const recordCanonException = vi.fn(async () => result)
    const revokeCanonException = vi.fn(async () => [])
    const controller = createController({ listCanonExceptions, recordCanonException, revokeCanonException })
    const input = inputFor('branch-a', T0)

    expect(await controller.listCanonExceptions('book-1')).toEqual([exception])
    expect(await controller.recordCanonException('book-1', input)).toBe(result)
    expect(await controller.revokeCanonException('book-1', 'canon-exception.v1:abc')).toEqual([])
    expect(listCanonExceptions).toHaveBeenCalledWith('book-1')
    expect(recordCanonException).toHaveBeenCalledWith('book-1', input)
    expect(revokeCanonException).toHaveBeenCalledWith('book-1', 'canon-exception.v1:abc')
  })

  it('maps NovelError and unknown failures to the stable Remote error codes', async () => {
    const controller = createController({
      listCanonExceptions: vi.fn(async () => {
        throw new NovelNotFoundError('BOOK_NOT_FOUND', 'Book missing does not exist')
      }),
      recordCanonException: vi.fn(async () => {
        throw new NovelError('INVALID_INPUT', 'Canon exception requires an author reason')
      }),
      revokeCanonException: vi.fn(async () => {
        throw new Error('disk offline')
      }),
    })

    await expect(controller.listCanonExceptions('missing')).rejects.toMatchObject({
      isDSHRemoteError: true,
      code: 'novel/rejected',
      message: 'Book missing does not exist',
      details: { code: 'BOOK_NOT_FOUND' },
    })
    await expect(controller.recordCanonException('book-1', inputFor('branch-a', T0))).rejects.toMatchObject({
      isDSHRemoteError: true,
      code: 'novel/rejected',
      message: 'Canon exception requires an author reason',
      details: { code: 'INVALID_INPUT' },
    })
    await expect(controller.revokeCanonException('book-1', 'id')).rejects.toMatchObject({
      isDSHRemoteError: true,
      code: 'gateway/internal',
      message: 'disk offline',
    })
  })

  it('roundtrips record, list, update, and revoke through a real library file', async () => {
    const { controller, service, root } = await makeRealController()
    const book = await service.createBook({ title: '分支书' })
    const other = await service.createBook({ title: '另一本' })
    const file = join(root, 'books', book.id, 'canon-exceptions.json')
    const input = inputFor('branch-a', T0)
    const inputSnapshot = JSON.parse(JSON.stringify(input)) as RecordCanonExceptionInput

    expect(await controller.listCanonExceptions(book.id)).toEqual([])
    expect(existsSync(file)).toBe(false)

    const first = await controller.recordCanonException(book.id, input)
    expect(first.exception).toMatchObject({
      branchId: 'branch-a',
      decision: 'allow',
      reason: '此分支有意保留该设定',
      revision: 1,
      createdAt: T0,
      updatedAt: T0,
    })
    expect(first.exceptions).toEqual([first.exception])
    expect(input).toEqual(inputSnapshot)
    expect(JSON.parse(JSON.stringify(first))).toEqual(first)
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      version: 1,
      bookId: book.id,
      exceptions: [first.exception],
    })
    expect(await controller.listCanonExceptions(book.id)).toEqual([first.exception])
    expect(await controller.listCanonExceptions(other.id)).toEqual([])

    const updated = await controller.recordCanonException(book.id, inputFor('branch-a', T1, finding(), {
      decision: 'deviation',
      reason: '  改为记录为有意偏离  ',
    }))
    expect(updated.exception.id).toBe(first.exception.id)
    expect(updated.exception.revision).toBe(2)
    expect(updated.exception.createdAt).toBe(T0)
    expect(updated.exception.updatedAt).toBe(T1)
    expect(updated.exception.decision).toBe('deviation')
    expect(updated.exception.reason).toBe('改为记录为有意偏离')
    expect(updated.exceptions).toEqual([updated.exception])

    const second = await controller.recordCanonException(book.id, inputFor('branch-b', T2))
    expect(second.exceptions).toHaveLength(2)
    expect(await controller.listCanonExceptions(book.id)).toEqual(second.exceptions)

    expect(await controller.revokeCanonException(book.id, 'missing-id')).toEqual(second.exceptions)
    const remaining = await controller.revokeCanonException(book.id, first.exception.id)
    expect(remaining).toEqual([second.exception])
    expect(await controller.listCanonExceptions(book.id)).toEqual([second.exception])

    const reopened = new NovelService()
    await reopened.open(root)
    const reopenedController = createController(reopened)
    expect(await reopenedController.listCanonExceptions(book.id)).toEqual([second.exception])
    expect(await reopenedController.revokeCanonException(book.id, second.exception.id)).toEqual([])
    expect(await reopenedController.listCanonExceptions(book.id)).toEqual([])
  })

  it('maps invalid input, missing books, path-like ids, and corrupt stored files without writing', async () => {
    const { controller, service, root } = await makeRealController()
    const book = await service.createBook({ title: '分支书' })
    const file = join(root, 'books', book.id, 'canon-exceptions.json')
    const invalidInputs: Array<[string, RecordCanonExceptionInput]> = [
      ['blank reason', inputFor('branch-a', T0, finding(), { reason: '   ' })],
      ['blank branch', inputFor('   ', T0)],
      ['invalid timestamp', inputFor('branch-a', 'not-a-date')],
      ['zero chapter revision', inputFor('branch-a', T0, finding(), { chapterRevision: 0 })],
      ['fractional chapter revision', inputFor('branch-a', T0, finding(), { chapterRevision: 1.5 })],
      ['chapter revision without chapter id', inputFor('branch-a', T0, canonOnlyFinding(), { chapterRevision: 2 })],
      ['missing entry identity', inputFor('branch-a', T0, noEntryFinding())],
    ]
    for (const [label, input] of invalidInputs) {
      await expect(controller.recordCanonException(book.id, input), label).rejects.toMatchObject({
        isDSHRemoteError: true,
        code: 'novel/rejected',
        details: { code: 'INVALID_INPUT' },
      })
    }
    expect(existsSync(file)).toBe(false)
    expect(await controller.listCanonExceptions(book.id)).toEqual([])

    await expect(controller.listCanonExceptions('missing-book')).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'BOOK_NOT_FOUND' },
    })
    await expect(controller.recordCanonException('missing-book', inputFor('branch-a', T0))).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'BOOK_NOT_FOUND' },
    })
    await expect(controller.revokeCanonException('missing-book', 'id')).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'BOOK_NOT_FOUND' },
    })

    for (const bookId of ['../escape', '..', 'a/b', 'a\\b', '']) {
      await expect(controller.listCanonExceptions(bookId)).rejects.toMatchObject({
        code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
      })
      await expect(controller.recordCanonException(bookId, inputFor('branch-a', T0))).rejects.toMatchObject({
        code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
      })
      await expect(controller.revokeCanonException(bookId, 'id')).rejects.toMatchObject({
        code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
      })
    }
    expect(existsSync(join(root, 'books', 'escape'))).toBe(false)

    const corrupt = '{"version":1,"bookId":"another-book","exceptions":[]}'
    await writeFile(file, corrupt, 'utf8')
    await expect(controller.listCanonExceptions(book.id)).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
    })
    await expect(controller.recordCanonException(book.id, inputFor('branch-a', T0))).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
    })
    await expect(controller.revokeCanonException(book.id, 'id')).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
    })
    expect(await readFile(file, 'utf8')).toBe(corrupt)
  })
})
