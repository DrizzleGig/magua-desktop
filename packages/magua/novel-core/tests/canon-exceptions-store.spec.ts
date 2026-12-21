import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { filterCanonIssues, NovelLibrary } from '../src/index.ts'
import type {
  CanonException, CanonIssue, RecordCanonExceptionInput, RecordCanonExceptionResult,
} from '../src/index.ts'

const T0 = '2026-12-16T10:00:00.000Z'
const T1 = '2026-12-16T11:00:00.000Z'
const T2 = '2026-12-16T12:00:00.000Z'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-canon-exceptions-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function makeTarget(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'magua-canon-exceptions-target-'))
  roots.push(parent)
  return join(parent, 'library')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function exceptionsFile(library: NovelLibrary, bookId: string): string {
  return join(library.root, 'books', bookId, 'canon-exceptions.json')
}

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

describe('NovelLibrary canon exception storage', () => {
  it('reads [] without an exceptions file and records into a versioned per-book file without changing book.json', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '旧书' })
    const file = exceptionsFile(library, book.id)
    const bookFile = join(library.root, 'books', book.id, 'book.json')
    const bookBefore = await readFile(bookFile, 'utf8')

    await expect(access(file)).rejects.toThrow()
    expect(await library.listCanonExceptions(book.id)).toEqual([])
    await expect(library.recordCanonException(book.id, inputFor('branch-a', T0, finding(), { reason: '   ' })))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(access(file)).rejects.toThrow()

    const result: RecordCanonExceptionResult = await library.recordCanonException(
      book.id,
      inputFor('branch-a', T0),
    )
    expect(result.exceptions).toEqual([result.exception])
    expect(result.exception).toMatchObject({
      branchId: 'branch-a',
      decision: 'allow',
      revision: 1,
      createdAt: T0,
      updatedAt: T0,
    })

    const raw = JSON.parse(await readFile(file, 'utf8')) as {
      version: number
      bookId: string
      exceptions: CanonException[]
    }
    expect(raw).toEqual({ version: 1, bookId: book.id, exceptions: [result.exception] })
    expect(await readFile(bookFile, 'utf8')).toBe(bookBefore)
    const listed: CanonException[] = await library.listCanonExceptions(book.id)
    expect(listed).toEqual([result.exception])
  })

  it('keeps two branches after reopen and isolates different books', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '甲书' })
    const second = await library.createBook({ title: '乙书' })
    const issue = finding()

    const branchA = await library.recordCanonException(first.id, inputFor('branch-a', T0, issue))
    const branchB = await library.recordCanonException(first.id, inputFor('branch-b', T1, issue, {
      decision: 'deviation',
      reason: 'B 分支有意偏离',
    }))
    expect(branchA.exceptions).toHaveLength(1)
    expect(branchB.exceptions.map(record => record.branchId)).toEqual(['branch-a', 'branch-b'])
    expect(await library.listCanonExceptions(second.id)).toEqual([])
    await expect(access(exceptionsFile(library, second.id))).rejects.toThrow()

    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.listCanonExceptions(first.id)).toEqual(branchB.exceptions)
    expect(await reopened.listCanonExceptions(second.id)).toEqual([])

    const copied = await reopened.recordCanonException(second.id, inputFor('branch-a', T2, issue))
    expect(copied.exceptions).toEqual([copied.exception])
    await reopened.revokeCanonException(second.id, copied.exception.id)
    expect(await reopened.listCanonExceptions(second.id)).toEqual([])
    expect(await reopened.listCanonExceptions(first.id)).toEqual(branchB.exceptions)
  })

  it('deduplicates one branch and finding, raises revision, and returns new arrays without mutating input', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const issue = finding({ evidence: '唐三已经死了，但魂环仍在。' })
    const input = inputFor('branch-a', T0, issue, { chapterRevision: 2 })
    const inputBefore = JSON.stringify(input)

    const first = await library.recordCanonException(book.id, input)
    expect(JSON.stringify(input)).toBe(inputBefore)
    const firstList = first.exceptions
    const second = await library.recordCanonException(book.id, {
      issue,
      branchId: 'branch-a',
      decision: 'deviation',
      reason: '  改为有意偏离  ',
      at: T1,
      chapterRevision: 3,
    })

    expect(second.exceptions).toHaveLength(1)
    expect(second.exception).toMatchObject({
      id: first.exception.id,
      decision: 'deviation',
      reason: '改为有意偏离',
      chapterRevision: 3,
      createdAt: T0,
      updatedAt: T1,
      revision: 2,
    })
    expect(firstList).toEqual([first.exception])
    expect(second.exceptions).toEqual([second.exception])
    expect(JSON.stringify(input)).toBe(inputBefore)

    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.listCanonExceptions(book.id)).toEqual([second.exception])
  })

  it('revokes only the requested id, keeps other branches, and persists an empty result after reopen', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const issue = finding()
    const branchA = await library.recordCanonException(book.id, inputFor('branch-a', T0, issue))
    const branchB = await library.recordCanonException(book.id, inputFor('branch-b', T1, issue, {
      decision: 'deviation',
      reason: 'B 分支有意偏离',
    }))

    const remaining: CanonException[] = await library.revokeCanonException(book.id, branchA.exception.id)
    expect(remaining).toEqual([branchB.exception])
    expect(await library.listCanonExceptions(book.id)).toEqual([branchB.exception])

    const file = exceptionsFile(library, book.id)
    const rawAfterRevoke = await readFile(file, 'utf8')
    expect(await library.revokeCanonException(book.id, 'missing-id')).toEqual([branchB.exception])
    expect(await readFile(file, 'utf8')).toBe(rawAfterRevoke)

    const reopened = await NovelLibrary.open(library.root)
    expect(await reopened.listCanonExceptions(book.id)).toEqual([branchB.exception])
    const forA = filterCanonIssues([issue], remaining, 'branch-a')
    expect(forA.unexempted).toEqual([issue])
    expect(forA.exempted).toEqual([])
    const forB = filterCanonIssues([issue], remaining, 'branch-b')
    expect(forB.exempted).toEqual([{ issue, exception: branchB.exception }])

    expect(await reopened.revokeCanonException(book.id, branchB.exception.id)).toEqual([])
    const reopenedAgain = await NovelLibrary.open(library.root)
    expect(await reopenedAgain.listCanonExceptions(book.id)).toEqual([])
  })

  const corruptFiles: Array<[string, (bookId: string) => string]> = [
    ['invalid JSON', () => '{ not json'],
    ['JSON null', () => 'null'],
    ['a legacy bare list', () => '[]'],
    ['unknown version', (bookId) => JSON.stringify({ version: 2, bookId, exceptions: [] })],
    ['wrong book owner', () => JSON.stringify({ version: 1, bookId: 'another-book', exceptions: [] })],
    ['non-array exceptions', (bookId) => JSON.stringify({ version: 1, bookId, exceptions: {} })],
    ['malformed record', (bookId) => JSON.stringify({ version: 1, bookId, exceptions: [{ id: 'only-an-id' }] })],
  ]

  it.each(corruptFiles)('rejects %s without clearing or overwriting the stored file', async (_name, corrupt) => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const seeded = await library.recordCanonException(book.id, inputFor('branch-a', T0))
    const file = exceptionsFile(library, book.id)
    await writeFile(file, `${corrupt(book.id)}\n`, 'utf8')
    const before = await readFile(file, 'utf8')

    await expect(library.listCanonExceptions(book.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.recordCanonException(book.id, inputFor('branch-b', T1)))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.revokeCanonException(book.id, seeded.exception.id))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createBackup({ bookIds: [book.id] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await readFile(file, 'utf8')).toBe(before)
    await expect(access(join(library.root, 'backups'))).rejects.toThrow()
    expect(await library.listBackups()).toEqual([])
  })

  it('round-trips full backups with branch exceptions and keeps branches and books separate after restore', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '备份书一' })
    const chapter = await library.createChapter(first.id, { title: '第一章' })
    const second = await library.createBook({ title: '备份书二' })
    await library.createChapter(second.id, { title: '第一章' })
    const canonIssue = canonOnlyFinding()
    const chapterIssue = finding({ chapterId: chapter.id, evidence: '本章写唐三已经死了。' })

    const branchA = await library.recordCanonException(first.id, inputFor('branch-a', T0, canonIssue))
    const branchB = await library.recordCanonException(first.id, inputFor('branch-b', T1, canonIssue, {
      decision: 'deviation',
      reason: 'B 分支有意偏离',
    }))
    const chapterRecord = await library.recordCanonException(first.id, inputFor('branch-a', T2, chapterIssue))
    const secondBookRecord = await library.recordCanonException(second.id, inputFor('branch-z', T0, canonIssue))
    const snapshot = [branchA.exception, branchB.exception, chapterRecord.exception]
    expect(await library.listCanonExceptions(first.id)).toEqual(snapshot)

    const info = await library.createBackup()
    const backup = JSON.parse(await readFile(join(library.root, 'backups', info.name), 'utf8')) as {
      books: Array<{ title: string; canonExceptions?: CanonException[] }>
    }
    expect(backup.books.find(book => book.title === '备份书一')?.canonExceptions).toEqual(snapshot)
    expect(backup.books.find(book => book.title === '备份书二')?.canonExceptions).toEqual([secondBookRecord.exception])

    await library.deleteBook(first.id)
    await library.revokeCanonException(second.id, secondBookRecord.exception.id)
    const target = await makeTarget()
    const restoredResult = await library.restoreBackup(info.name, target)
    expect(restoredResult).toMatchObject({ books: 2, chapters: 2 })

    const restored = await NovelLibrary.open(target)
    const restoredBooks = await restored.listBooks()
    const restoredFirst = restoredBooks.find(book => book.title === '备份书一')
    const restoredSecond = restoredBooks.find(book => book.title === '备份书二')
    expect(restoredFirst).toBeDefined()
    expect(restoredSecond).toBeDefined()
    expect(restoredFirst?.id).not.toBe(first.id)

    const restoredExceptions = await restored.listCanonExceptions(restoredFirst?.id ?? '')
    expect(restoredExceptions).toEqual(snapshot)
    expect(restoredExceptions.map(record => record.branchId)).toEqual(['branch-a', 'branch-b', 'branch-a'])
    expect(await restored.listCanonExceptions(restoredSecond?.id ?? '')).toEqual([secondBookRecord.exception])

    const restoredForA = filterCanonIssues([canonIssue], restoredExceptions, 'branch-a')
    expect(restoredForA.unexempted).toEqual([])
    expect(restoredForA.exempted).toEqual([{ issue: canonIssue, exception: branchA.exception }])
    expect(restoredForA.applied).toEqual([branchA.exception])
    const restoredForB = filterCanonIssues([canonIssue], restoredExceptions, 'branch-b')
    expect(restoredForB.unexempted).toEqual([])
    expect(restoredForB.exempted).toEqual([{ issue: canonIssue, exception: branchB.exception }])
    expect(restoredForB.applied).toEqual([branchB.exception])
    const restoredForUnknown = filterCanonIssues([canonIssue], restoredExceptions, 'branch-unknown')
    expect(restoredForUnknown.unexempted).toEqual([canonIssue])
    expect(restoredForUnknown.exempted).toEqual([])
  })

  it('restores only the selected books and exceptions, both by book id and by backup index', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '甲书' })
    const second = await library.createBook({ title: '乙书' })
    await library.createChapter(first.id, { title: '第一章' })
    await library.createChapter(second.id, { title: '第一章' })
    const firstIssue = { ...canonOnlyFinding(), entryId: 'entry-a', entryName: '甲' }
    const secondIssue = { ...canonOnlyFinding(), entryId: 'entry-b', entryName: '乙' }
    const firstRecord = await library.recordCanonException(first.id, inputFor('branch-a', T0, firstIssue))
    const secondRecord = await library.recordCanonException(second.id, inputFor('branch-b', T1, secondIssue))

    const selected = await library.createBackup({ bookIds: [first.id] })
    const target = await makeTarget()
    const restored = await library.restoreBackup(selected.name, target)
    expect(restored).toMatchObject({ books: 1, chapters: 1 })
    const selectedLibrary = await NovelLibrary.open(target)
    const selectedBooks = await selectedLibrary.listBooks()
    expect(selectedBooks.map(book => book.title)).toEqual(['甲书'])
    expect(await selectedLibrary.listCanonExceptions(selectedBooks[0]?.id ?? '')).toEqual([firstRecord.exception])

    const full = await library.createBackup()
    const contents = await library.listBackupContents(full.name)
    const secondIndex = contents.find(entry => entry.title === '乙书')?.index
    expect(secondIndex).toBeDefined()
    const indexTarget = await makeTarget()
    const indexed = await library.restoreBackup(full.name, indexTarget, { bookIndexes: [secondIndex ?? 0] })
    expect(indexed).toMatchObject({ books: 1 })
    const indexLibrary = await NovelLibrary.open(indexTarget)
    const indexBooks = await indexLibrary.listBooks()
    expect(indexBooks.map(book => book.title)).toEqual(['乙书'])
    expect(await indexLibrary.listCanonExceptions(indexBooks[0]?.id ?? '')).toEqual([secondRecord.exception])
  })

  it('keeps older books and backups without exception data readable and restorable', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '无例外旧书' })
    await library.createChapter(book.id, { title: '第一章' })
    expect(await library.listCanonExceptions(book.id)).toEqual([])

    const info = await library.createBackup()
    const raw = JSON.parse(await readFile(join(library.root, 'backups', info.name), 'utf8')) as {
      schemaVersion: number
      books: Array<{ canonExceptions?: unknown }>
    }
    expect(raw.books[0]?.canonExceptions).toBeUndefined()
    delete raw.books[0]?.canonExceptions
    raw.schemaVersion = 1
    await writeFile(join(library.root, 'backups', info.name), `${JSON.stringify(raw, null, 2)}\n`, 'utf8')

    const target = await makeTarget()
    await library.restoreBackup(info.name, target)
    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    expect(restoredBook?.title).toBe('无例外旧书')
    expect(await restored.listCanonExceptions(restoredBook?.id ?? '')).toEqual([])
    await expect(access(exceptionsFile(restored, restoredBook?.id ?? ''))).rejects.toThrow()

    await writeFile(join(library.root, 'books', book.id, 'canon-exceptions.json'), `${JSON.stringify({
      version: 1,
      bookId: book.id,
      exceptions: [],
    })}\n`, 'utf8')
    const legacyShape = await NovelLibrary.open(library.root)
    expect(await legacyShape.listCanonExceptions(book.id)).toEqual([])
  })

  it('includes exception-only changes and revocations in incremental backups', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '增量书' })
    await library.createChapter(book.id, { title: '第一章' })
    await library.createBackup({})
    await new Promise(resolve => setTimeout(resolve, 5))

    const recorded = await library.recordCanonException(book.id, inputFor('branch-a', T0, canonOnlyFinding()))
    const delta = await library.createBackup({ incremental: true })
    expect(delta).toMatchObject({ books: 1, skippedBooks: 0 })
    const target = await makeTarget()
    await library.restoreBackup(delta.name, target)
    const restoredDelta = await NovelLibrary.open(target)
    const restoredBook = (await restoredDelta.listBooks())[0]
    expect(await restoredDelta.listCanonExceptions(restoredBook?.id ?? '')).toEqual([recorded.exception])

    await new Promise(resolve => setTimeout(resolve, 5))
    await library.revokeCanonException(book.id, recorded.exception.id)
    const revoked = await library.createBackup({ incremental: true })
    expect(revoked).toMatchObject({ books: 1, skippedBooks: 0 })
    const revokedTarget = await makeTarget()
    await library.restoreBackup(revoked.name, revokedTarget)
    const restoredRevoked = await NovelLibrary.open(revokedTarget)
    const revokedBook = (await restoredRevoked.listBooks())[0]
    expect(await restoredRevoked.listCanonExceptions(revokedBook?.id ?? '')).toEqual([])
  })
})
