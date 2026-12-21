import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { canonIssueFingerprint, filterCanonIssues, NovelLibrary } from '../src/index.ts'
import type { CanonException, CanonIssue, LibraryBackup } from '../src/index.ts'

const T0 = '2026-12-16T10:00:00.000Z'
const T1 = '2026-12-16T11:00:00.000Z'
const T2 = '2026-12-16T12:00:00.000Z'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-backup-canon-remap-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function makeTarget(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'magua-backup-canon-remap-target-'))
  roots.push(parent)
  return join(parent, 'library')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 5))
}

async function readBackup(library: NovelLibrary, name: string): Promise<LibraryBackup> {
  return JSON.parse(await readFile(join(library.root, 'backups', name), 'utf8')) as LibraryBackup
}

async function writeBackup(library: NovelLibrary, name: string, backup: LibraryBackup): Promise<void> {
  await writeFile(join(library.root, 'backups', name), `${JSON.stringify(backup, null, 2)}\n`, 'utf8')
}

interface SeededBook {
  bookId: string
  chapterId: string
  chapterRevision: number
  conflictEntryId: string
  emptyEntryId: string
  proseIssue: CanonIssue
  canonOnlyIssue: CanonIssue
}

/**
 * Seed one book with a chapter-level number conflict at revision 3 and a
 * canon-only empty-detail finding. Canon order is deliberately meaningful.
 */
async function seedBook(library: NovelLibrary, title = '长夜'): Promise<SeededBook> {
  const book = await library.createBook({ title })
  const chapter = await library.createChapter(book.id, { title: '第一章' })
  await library.writeChapter(book.id, chapter.id, {
    content: '陈默手里有六封信。',
    baseRevision: 1,
    source: 'author',
  })
  await library.writeChapter(book.id, chapter.id, {
    content: '陈默手里有六封信。雨下了整夜。',
    baseRevision: 2,
    source: 'author',
  })
  const empty = await library.addCanon(book.id, { kind: 'entity', name: '空条目', detail: '' })
  const conflict = await library.addCanon(book.id, { kind: 'fact', name: '陈默', detail: '七封信' })
  const chapterNow = await library.readChapter(book.id, chapter.id)
  expect(chapterNow.revision).toBe(3)
  const check = await library.checkCanon(book.id)
  const proseIssue = check.issues.find(issue => issue.kind === 'number-conflict')
  const canonOnlyIssue = check.issues.find(issue => issue.kind === 'empty-detail')
  expect(proseIssue).toBeDefined()
  expect(canonOnlyIssue).toBeDefined()
  expect(proseIssue?.chapterId).toBe(chapter.id)
  expect(canonOnlyIssue?.chapterId).toBeUndefined()
  return {
    bookId: book.id,
    chapterId: chapter.id,
    chapterRevision: chapterNow.revision,
    conflictEntryId: conflict.id,
    emptyEntryId: empty.id,
    proseIssue: proseIssue as CanonIssue,
    canonOnlyIssue: canonOnlyIssue as CanonIssue,
  }
}

describe('backup restore remaps canon exceptions', () => {
  it('records chapter source ids and revisions, then remaps pinned prose and canon-only exceptions on full restore', async () => {
    const library = await makeLibrary()
    const seeded = await seedBook(library)
    const pinned = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: 'A 分支有意保留该冲突',
      at: T0,
      chapterRevision: seeded.chapterRevision,
    })
    const deviation = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-b',
      decision: 'deviation',
      reason: 'B 分支有意偏离',
      at: T1,
      chapterRevision: seeded.chapterRevision,
    })
    const canonOnly = await library.recordCanonException(seeded.bookId, {
      issue: seeded.canonOnlyIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: '空条目暂不补写',
      at: T2,
    })
    const before = await library.listCanonExceptions(seeded.bookId)
    expect(before).toEqual([pinned.exception, deviation.exception, canonOnly.exception])
    const originalCanonOrder = (await library.listCanon(seeded.bookId)).map(entry => entry.name)

    const info = await library.createBackup()
    const raw = await readBackup(library, info.name)
    expect(raw.schemaVersion).toBe(2)
    const rawBook = raw.books.find(book => book.title === '长夜')
    expect(rawBook?.chapters[0]?.sourceId).toBe(seeded.chapterId)
    expect(rawBook?.chapters[0]?.sourceRevision).toBe(seeded.chapterRevision)
    expect(rawBook?.canonExceptions).toEqual(before)

    const target = await makeTarget()
    await expect(library.restoreBackup(info.name, target)).resolves.toMatchObject({ books: 1, chapters: 1 })

    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    expect(restoredBook?.id).not.toBe(seeded.bookId)
    const restoredChapterMeta = (await restored.listChapters(restoredBook?.id ?? ''))[0]
    expect(restoredChapterMeta?.id).not.toBe(seeded.chapterId)
    const restoredChapter = await restored.readChapter(restoredBook?.id ?? '', restoredChapterMeta?.id ?? '')
    // Restoring without history creates revision 1 and one import write at revision 2.
    expect(restoredChapter.revision).toBe(2)
    expect(restoredChapter.revision).not.toBe(seeded.chapterRevision)
    expect((await restored.listCanon(restoredBook?.id ?? '')).map(entry => entry.name)).toEqual(originalCanonOrder)

    const restoredExceptions = await restored.listCanonExceptions(restoredBook?.id ?? '')
    expect(restoredExceptions).toHaveLength(3)
    expect(restoredExceptions.some(record => record.chapterId === seeded.chapterId)).toBe(false)
    const check = await restored.checkCanon(restoredBook?.id ?? '')
    const newProseIssue = check.issues.find(issue => issue.kind === 'number-conflict')
    const newCanonOnlyIssue = check.issues.find(issue => issue.kind === 'empty-detail')
    expect(newProseIssue).toBeDefined()
    expect(newCanonOnlyIssue).toBeDefined()
    expect(newProseIssue?.chapterId).toBe(restoredChapter.id)
    expect(newProseIssue?.entryId).not.toBe(seeded.conflictEntryId)
    expect(newCanonOnlyIssue?.entryId).not.toBe(seeded.emptyEntryId)

    const mappedA = restoredExceptions.find(record => record.branchId === 'branch-a' && record.issueKind === 'number-conflict')
    const mappedB = restoredExceptions.find(record => record.branchId === 'branch-b' && record.issueKind === 'number-conflict')
    const mappedCanon = restoredExceptions.find(record => record.issueKind === 'empty-detail')
    expect(mappedA).toBeDefined()
    expect(mappedB).toBeDefined()
    expect(mappedCanon).toBeDefined()
    expect(mappedA).toEqual({
      ...pinned.exception,
      id: mappedA?.id,
      issueFingerprint: canonIssueFingerprint(newProseIssue as CanonIssue),
      entryId: newProseIssue?.entryId,
      entryName: newProseIssue?.entryName,
      chapterId: restoredChapter.id,
      evidenceHash: pinned.exception.evidenceHash,
      chapterRevision: restoredChapter.revision,
    })
    expect(mappedA?.id).not.toBe(pinned.exception.id)
    expect(mappedA?.issueFingerprint).not.toBe(pinned.exception.issueFingerprint)
    expect(mappedA?.createdAt).toBe(T0)
    expect(mappedA?.updatedAt).toBe(T0)
    expect(mappedA?.revision).toBe(1)
    expect(mappedB).toEqual({
      ...deviation.exception,
      id: mappedB?.id,
      issueFingerprint: canonIssueFingerprint(newProseIssue as CanonIssue),
      entryId: newProseIssue?.entryId,
      entryName: newProseIssue?.entryName,
      chapterId: restoredChapter.id,
      chapterRevision: restoredChapter.revision,
    })
    expect(mappedB?.decision).toBe('deviation')
    expect(mappedB?.reason).toBe('B 分支有意偏离')
    expect(mappedB?.createdAt).toBe(T1)
    expect(mappedB?.revision).toBe(1)
    expect(mappedB?.id).not.toBe(mappedA?.id)
    expect(mappedCanon).toEqual({
      ...canonOnly.exception,
      id: mappedCanon?.id,
      issueFingerprint: canonIssueFingerprint(newCanonOnlyIssue as CanonIssue),
      entryId: newCanonOnlyIssue?.entryId,
      entryName: newCanonOnlyIssue?.entryName,
      chapterId: null,
      evidenceHash: null,
    })
    expect(mappedCanon?.chapterRevision).toBeUndefined()
    expect(mappedCanon?.entryId).toBe((await restored.listCanon(restoredBook?.id ?? '')).find(entry => entry.name === '空条目')?.id)
    expect(mappedCanon?.reason).toBe('空条目暂不补写')
    expect(mappedCanon?.createdAt).toBe(T2)

    const revisions = { [restoredChapter.id]: restoredChapter.revision }
    const forA = filterCanonIssues(check, restoredExceptions, 'branch-a', { chapterRevisions: revisions })
    expect(forA.unexempted).toEqual([])
    expect(forA.exempted.map(match => match.exception.id).sort()).toEqual([mappedA?.id, mappedCanon?.id].sort())
    expect(forA.unmatched).toEqual([])
    expect(forA.applied).toHaveLength(2)
    const forB = filterCanonIssues(check, restoredExceptions, 'branch-b', { chapterRevisions: revisions })
    expect(forB.exempted).toEqual([{ issue: newProseIssue, exception: mappedB }])
    expect(forB.unexempted).toEqual([newCanonOnlyIssue])
    expect(forB.applied.map(record => record.id)).toEqual([mappedB?.id])
    expect(forB.unmatched).toEqual([])
    const forOther = filterCanonIssues(check, restoredExceptions, 'branch-unknown', { chapterRevisions: revisions })
    expect(forOther.exempted).toEqual([])
    expect(forOther.unexempted).toEqual(check.issues)
    expect(forOther.unmatched).toEqual([])

    // The backup file and the source records kept their original identities.
    expect(rawBook?.canonExceptions).toEqual([pinned.exception, deviation.exception, canonOnly.exception])
    expect(await library.listCanonExceptions(seeded.bookId)).toEqual(before)
  })

  it('keeps a pin that was already stale before the backup unmatched instead of activating it at the restored revision', async () => {
    const library = await makeLibrary()
    const seeded = await seedBook(library)
    const recorded = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: '按修订三审阅',
      at: T0,
      chapterRevision: seeded.chapterRevision,
    })
    await library.writeChapter(seeded.bookId, seeded.chapterId, {
      content: '陈默手里有六封信。雨下了整夜。风停了。',
      baseRevision: seeded.chapterRevision,
      source: 'author',
    })
    const edited = await library.readChapter(seeded.bookId, seeded.chapterId)
    expect(edited.revision).toBe(seeded.chapterRevision + 1)
    const editedIssue = (await library.checkCanon(seeded.bookId)).issues.find(issue => issue.kind === 'number-conflict')
    expect(canonIssueFingerprint(editedIssue as CanonIssue)).toBe(recorded.exception.issueFingerprint)

    const info = await library.createBackup()
    const raw = await readBackup(library, info.name)
    expect(raw.books[0]?.chapters[0]?.sourceRevision).toBe(edited.revision)
    const target = await makeTarget()
    await library.restoreBackup(info.name, target)

    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    const restoredChapter = (await restored.listChapters(restoredBook?.id ?? ''))[0]
    const restoredExceptions = await restored.listCanonExceptions(restoredBook?.id ?? '')
    expect(restoredExceptions).toEqual([recorded.exception])
    const check = await restored.checkCanon(restoredBook?.id ?? '')
    const newIssue = check.issues.find(issue => issue.kind === 'number-conflict')
    expect(newIssue?.chapterId).toBe(restoredChapter?.id)
    expect(newIssue?.chapterId).not.toBe(seeded.chapterId)
    const filtered = filterCanonIssues(check, restoredExceptions, 'branch-a', {
      chapterRevisions: { [restoredChapter?.id ?? '']: restoredChapter?.revision ?? 0 },
    })
    expect(filtered.unexempted).toContainEqual(newIssue)
    expect(filtered.exempted).toEqual([])
    expect(filtered.unmatched).toEqual([recorded.exception])
  })

  it('keeps legacy backups restorable and leaves chapter-level records unmatched when chapter source ids are absent', async () => {
    const library = await makeLibrary()
    const seeded = await seedBook(library)
    const prose = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: 'A 分支有意保留',
      at: T0,
    })
    await library.recordCanonException(seeded.bookId, {
      issue: seeded.canonOnlyIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: '空条目暂不补写',
      at: T1,
    })
    const info = await library.createBackup()
    const raw = await readBackup(library, info.name)
    for (const chapter of raw.books[0]?.chapters ?? []) {
      delete chapter.sourceId
      delete chapter.sourceRevision
    }
    raw.schemaVersion = 1
    await writeBackup(library, info.name, raw)

    const target = await makeTarget()
    await library.restoreBackup(info.name, target)
    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    const restoredChapter = (await restored.listChapters(restoredBook?.id ?? ''))[0]
    const restoredExceptions = await restored.listCanonExceptions(restoredBook?.id ?? '')
    expect(restoredExceptions).toHaveLength(2)
    expect(restoredExceptions).toContainEqual(prose.exception)
    expect(restoredExceptions.find(record => record.issueKind === 'number-conflict')).toEqual(prose.exception)
    // The canon-only record only depends on BackupCanonEntry.sourceId, which legacy backups already carry.
    const mappedCanon = restoredExceptions.find(record => record.issueKind === 'empty-detail')
    expect(mappedCanon?.chapterId).toBeNull()
    expect(mappedCanon?.entryId).not.toBe(seeded.emptyEntryId)
    expect(mappedCanon?.entryId).toBe((await restored.listCanon(restoredBook?.id ?? '')).find(entry => entry.name === '空条目')?.id)

    const check = await restored.checkCanon(restoredBook?.id ?? '')
    const filtered = filterCanonIssues(check, restoredExceptions, 'branch-a', {
      chapterRevisions: { [restoredChapter?.id ?? '']: restoredChapter?.revision ?? 0 },
    })
    expect(filtered.unexempted).toEqual(check.issues.filter(issue => issue.kind === 'number-conflict'))
    expect(filtered.exempted.map(match => match.issue.kind)).toEqual(['empty-detail'])
    expect(filtered.unmatched).toEqual([prose.exception])
  })

  it('keeps legacy pinned records without sourceRevision unmatched while unpinned records still remap', async () => {
    const library = await makeLibrary()
    const seeded = await seedBook(library)
    const pinned = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: 'A 分支固定审阅版本',
      at: T0,
      chapterRevision: seeded.chapterRevision,
    })
    const unpinned = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-b',
      decision: 'deviation',
      reason: 'B 分支不固定版本',
      at: T1,
    })
    const info = await library.createBackup()
    const raw = await readBackup(library, info.name)
    for (const chapter of raw.books[0]?.chapters ?? []) delete chapter.sourceRevision
    await writeBackup(library, info.name, raw)

    const target = await makeTarget()
    await library.restoreBackup(info.name, target)
    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    const restoredChapter = (await restored.listChapters(restoredBook?.id ?? ''))[0]
    const restoredExceptions = await restored.listCanonExceptions(restoredBook?.id ?? '')
    expect(restoredExceptions).toHaveLength(2)
    const mappedUnpinned = restoredExceptions.find(record => record.branchId === 'branch-b')
    expect(mappedUnpinned).toMatchObject({
      chapterId: restoredChapter?.id,
      entryName: '陈默',
      decision: 'deviation',
      reason: 'B 分支不固定版本',
      createdAt: T1,
      updatedAt: T1,
      revision: 1,
    })
    expect(mappedUnpinned?.chapterRevision).toBeUndefined()
    expect(mappedUnpinned?.id).not.toBe(unpinned.exception.id)
    expect(restoredExceptions.find(record => record.branchId === 'branch-a')).toEqual(pinned.exception)

    const check = await restored.checkCanon(restoredBook?.id ?? '')
    const newProseIssue = check.issues.find(issue => issue.kind === 'number-conflict')
    expect(newProseIssue?.chapterId).toBe(restoredChapter?.id)
    const forB = filterCanonIssues(check, restoredExceptions, 'branch-b', {
      chapterRevisions: { [restoredChapter?.id ?? '']: restoredChapter?.revision ?? 0 },
    })
    expect(forB.unexempted).toEqual(check.issues.filter(issue => issue.kind === 'empty-detail'))
    expect(forB.exempted).toEqual([{ issue: newProseIssue, exception: mappedUnpinned }])
    const forA = filterCanonIssues(check, restoredExceptions, 'branch-a', {
      chapterRevisions: { [restoredChapter?.id ?? '']: restoredChapter?.revision ?? 0 },
    })
    expect(forA.exempted).toEqual([])
    expect(forA.unexempted).toContainEqual(newProseIssue)
    expect(forA.unmatched).toEqual([pinned.exception])
  })

  it('keeps old records when chapter source ids are ambiguous or the backed-up content no longer yields the finding', async () => {
    const library = await makeLibrary()
    const seeded = await seedBook(library)
    const other = await library.createChapter(seeded.bookId, { title: '第二章' })
    await library.writeChapter(seeded.bookId, other.id, { content: '风停了。', baseRevision: 1, source: 'author' })
    const recorded = await library.recordCanonException(seeded.bookId, {
      issue: seeded.proseIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: 'A 分支有意保留',
      at: T0,
    })
    const info = await library.createBackup()

    const ambiguous = await readBackup(library, info.name)
    const chapters = ambiguous.books[0]?.chapters ?? []
    expect(chapters).toHaveLength(2)
    const firstSourceId = chapters[0]?.sourceId
    expect(firstSourceId).toBeDefined()
    chapters[1]!.sourceId = firstSourceId!
    await writeBackup(library, info.name, ambiguous)
    const ambiguousTarget = await makeTarget()
    await library.restoreBackup(info.name, ambiguousTarget)
    const restoredAmbiguous = await NovelLibrary.open(ambiguousTarget)
    const ambiguousBook = (await restoredAmbiguous.listBooks())[0]
    const ambiguousExcept = await restoredAmbiguous.listCanonExceptions(ambiguousBook?.id ?? '')
    expect(ambiguousExcept).toEqual([recorded.exception])
    const ambiguousIssues = await restoredAmbiguous.checkCanon(ambiguousBook?.id ?? '')
    const ambiguousRevisions = Object.fromEntries(
      (await restoredAmbiguous.listChapters(ambiguousBook?.id ?? '')).map(chapter => [chapter.id, chapter.revision]),
    )
    const ambiguousFiltered = filterCanonIssues(ambiguousIssues, ambiguousExcept, 'branch-a', {
      chapterRevisions: ambiguousRevisions,
    })
    expect(ambiguousFiltered.exempted).toEqual([])
    expect(ambiguousFiltered.unmatched).toEqual([recorded.exception])
    expect(ambiguousFiltered.unexempted.some(issue => issue.kind === 'number-conflict')).toBe(true)

    const rewritten = await readBackup(library, info.name)
    const rewrittenChapters = rewritten.books[0]?.chapters ?? []
    rewrittenChapters[1]!.sourceId = other.id
    rewrittenChapters[0]!.content = '陈默手里有七封信。雨下了整夜。'
    await writeBackup(library, info.name, rewritten)
    const rewrittenTarget = await makeTarget()
    await library.restoreBackup(info.name, rewrittenTarget)
    const restoredRewritten = await NovelLibrary.open(rewrittenTarget)
    const rewrittenBook = (await restoredRewritten.listBooks())[0]
    const rewrittenExceptions = await restoredRewritten.listCanonExceptions(rewrittenBook?.id ?? '')
    expect(rewrittenExceptions).toContainEqual(recorded.exception)
    const rewrittenCheck = await restoredRewritten.checkCanon(rewrittenBook?.id ?? '')
    expect(rewrittenCheck.issues.some(issue => issue.kind === 'number-conflict')).toBe(false)
    const rewrittenRevisions = Object.fromEntries(
      (await restoredRewritten.listChapters(rewrittenBook?.id ?? '')).map(chapter => [chapter.id, chapter.revision]),
    )
    const rewrittenFiltered = filterCanonIssues(rewrittenCheck, rewrittenExceptions, 'branch-a', {
      chapterRevisions: rewrittenRevisions,
    })
    expect(rewrittenFiltered.exempted).toEqual([])
    expect(rewrittenFiltered.unmatched).toContainEqual(recorded.exception)
  })

  it('remaps canon-only pairwise findings after restoring canon order', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '两说' })
    await library.createChapter(book.id, { title: '第一章' })
    const alive = await library.addCanon(book.id, { kind: 'entity', name: '断桩', detail: '断桩还活着' })
    const dead = await library.addCanon(book.id, {
      kind: 'entity',
      name: '断桩（二）',
      aliases: ['断桩'],
      detail: '断桩已经死了',
    })
    const originalOrder = (await library.listCanon(book.id)).map(entry => entry.name)
    expect(originalOrder).toEqual(['断桩（二）', '断桩'])
    const issue = (await library.checkCanon(book.id)).issues.find(item => item.kind === 'state-conflict')
    expect(issue?.entryId).toBe(dead.id)
    expect(issue?.chapterId).toBeUndefined()
    const record = await library.recordCanonException(book.id, {
      issue: issue as CanonIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: '两说并存',
      at: T0,
    })
    const info = await library.createBackup()
    const target = await makeTarget()
    await library.restoreBackup(info.name, target)
    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    const restoredCanon = await restored.listCanon(restoredBook?.id ?? '')
    expect(restoredCanon.map(entry => entry.name)).toEqual(originalOrder)
    const restoredDead = restoredCanon.find(entry => entry.name === '断桩（二）')
    const restoredAlive = restoredCanon.find(entry => entry.name === '断桩')
    expect(restoredDead?.id).not.toBe(dead.id)
    expect(restoredAlive?.id).not.toBe(alive.id)
    const restoredExceptions = await restored.listCanonExceptions(restoredBook?.id ?? '')
    expect(restoredExceptions).toHaveLength(1)
    const mapped = restoredExceptions[0] as CanonException
    expect(mapped.id).not.toBe(record.exception.id)
    expect(mapped.entryId).toBe(restoredDead?.id)
    expect(mapped.chapterId).toBeNull()
    expect(mapped.createdAt).toBe(T0)
    expect(mapped.reason).toBe('两说并存')
    const check = await restored.checkCanon(restoredBook?.id ?? '')
    const newIssue = check.issues.find(item => item.kind === 'state-conflict')
    expect(newIssue?.entryId).toBe(restoredDead?.id)
    expect(mapped.issueFingerprint).toBe(canonIssueFingerprint(newIssue as CanonIssue))
    const filtered = filterCanonIssues(check, restoredExceptions, 'branch-a')
    expect(filtered.unexempted).toEqual(check.issues.filter(issue => issue.kind !== 'state-conflict'))
    expect(filtered.exempted).toEqual([{ issue: newIssue, exception: mapped }])
    expect(filtered.unmatched).toEqual([])
  })

  it('remaps exceptions for selected book indexes, book-id backups, and incremental backups', async () => {
    const library = await makeLibrary()
    const first = await seedBook(library, '甲书')
    const second = await seedBook(library, '乙书')
    const firstRecord = await library.recordCanonException(first.bookId, {
      issue: first.proseIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: '甲书例外',
      at: T0,
      chapterRevision: first.chapterRevision,
    })
    const secondRecord = await library.recordCanonException(second.bookId, {
      issue: second.proseIssue,
      branchId: 'branch-a',
      decision: 'deviation',
      reason: '乙书例外',
      at: T1,
    })

    const full = await library.createBackup()
    const contents = await library.listBackupContents(full.name)
    const secondIndex = contents.find(entry => entry.title === '乙书')?.index
    expect(secondIndex).toBeDefined()
    const indexedTarget = await makeTarget()
    await library.restoreBackup(full.name, indexedTarget, { bookIndexes: [secondIndex ?? 0] })
    const indexed = await NovelLibrary.open(indexedTarget)
    const indexedBooks = await indexed.listBooks()
    expect(indexedBooks.map(book => book.title)).toEqual(['乙书'])
    const indexedBook = indexedBooks[0]
    expect(indexedBook?.id).not.toBe(second.bookId)
    const indexedChapter = await indexed.readChapter(indexedBook?.id ?? '', (await indexed.listChapters(indexedBook?.id ?? ''))[0]?.id ?? '')
    const indexedExceptions = await indexed.listCanonExceptions(indexedBook?.id ?? '')
    expect(indexedExceptions).toHaveLength(1)
    const mappedSecond = indexedExceptions[0] as CanonException
    expect(mappedSecond).toMatchObject({
      branchId: 'branch-a',
      decision: 'deviation',
      reason: '乙书例外',
      chapterId: indexedChapter.id,
      createdAt: T1,
      updatedAt: T1,
    })
    expect(mappedSecond.id).not.toBe(secondRecord.exception.id)
    const indexedFiltered = filterCanonIssues(await indexed.checkCanon(indexedBook?.id ?? ''), indexedExceptions, 'branch-a', {
      chapterRevisions: { [indexedChapter.id]: indexedChapter.revision },
    })
    expect(indexedFiltered.exempted.map(match => match.issue.kind)).toEqual(['number-conflict'])
    expect(indexedFiltered.unexempted.map(issue => issue.kind)).toEqual(['empty-detail'])
    expect(indexedFiltered.unmatched).toEqual([])

    const onlyFirst = await library.createBackup({ bookIds: [first.bookId] })
    const selectedTarget = await makeTarget()
    await library.restoreBackup(onlyFirst.name, selectedTarget)
    const selected = await NovelLibrary.open(selectedTarget)
    const selectedBook = (await selected.listBooks())[0]
    expect(selectedBook?.title).toBe('甲书')
    expect(selectedBook?.id).not.toBe(first.bookId)
    const selectedChapter = await selected.readChapter(selectedBook?.id ?? '', (await selected.listChapters(selectedBook?.id ?? ''))[0]?.id ?? '')
    const selectedExceptions = await selected.listCanonExceptions(selectedBook?.id ?? '')
    expect(selectedExceptions).toHaveLength(1)
    expect(selectedExceptions[0]).toMatchObject({
      reason: '甲书例外',
      chapterId: selectedChapter.id,
      chapterRevision: selectedChapter.revision,
      createdAt: T0,
    })
    expect(selectedExceptions[0]?.id).not.toBe(firstRecord.exception.id)
    const selectedFiltered = filterCanonIssues(await selected.checkCanon(selectedBook?.id ?? ''), selectedExceptions, 'branch-a', {
      chapterRevisions: { [selectedChapter.id]: selectedChapter.revision },
    })
    expect(selectedFiltered.exempted.map(match => match.issue.kind)).toEqual(['number-conflict'])
    expect(selectedFiltered.unexempted.map(issue => issue.kind)).toEqual(['empty-detail'])

    // Incremental backup picks up an exception-only change with remap metadata intact.
    const deltaLibrary = await makeLibrary()
    const deltaBook = await deltaLibrary.createBook({ title: '增量书' })
    const deltaChapter = await deltaLibrary.createChapter(deltaBook.id, { title: '第一章' })
    await deltaLibrary.writeChapter(deltaBook.id, deltaChapter.id, {
      content: '陈默手里有六封信。',
      baseRevision: 1,
      source: 'author',
    })
    await deltaLibrary.addCanon(deltaBook.id, { kind: 'fact', name: '陈默', detail: '七封信' })
    await deltaLibrary.createBackup({})
    await settle()
    const deltaIssue = (await deltaLibrary.checkCanon(deltaBook.id)).issues.find(issue => issue.kind === 'number-conflict')
    const deltaRecord = await deltaLibrary.recordCanonException(deltaBook.id, {
      issue: deltaIssue as CanonIssue,
      branchId: 'branch-a',
      decision: 'allow',
      reason: '增量例外',
      at: T2,
      chapterRevision: 2,
    })
    const delta = await deltaLibrary.createBackup({ incremental: true })
    expect(delta).toMatchObject({ books: 1, skippedBooks: 0 })
    const deltaTarget = await makeTarget()
    await deltaLibrary.restoreBackup(delta.name, deltaTarget)
    const restoredDelta = await NovelLibrary.open(deltaTarget)
    const restoredDeltaBook = (await restoredDelta.listBooks())[0]
    const restoredDeltaChapter = await restoredDelta.readChapter(
      restoredDeltaBook?.id ?? '',
      (await restoredDelta.listChapters(restoredDeltaBook?.id ?? ''))[0]?.id ?? '',
    )
    const restoredDeltaExceptions = await restoredDelta.listCanonExceptions(restoredDeltaBook?.id ?? '')
    expect(restoredDeltaExceptions).toHaveLength(1)
    expect(restoredDeltaExceptions[0]).toMatchObject({
      branchId: 'branch-a',
      decision: 'allow',
      reason: '增量例外',
      chapterId: restoredDeltaChapter.id,
      chapterRevision: restoredDeltaChapter.revision,
      createdAt: T2,
    })
    expect(restoredDeltaExceptions[0]?.id).not.toBe(deltaRecord.exception.id)
    expect(restoredDeltaExceptions[0]?.chapterId).not.toBe(deltaChapter.id)
    const deltaFiltered = filterCanonIssues(
      await restoredDelta.checkCanon(restoredDeltaBook?.id ?? ''),
      restoredDeltaExceptions,
      'branch-a',
      { chapterRevisions: { [restoredDeltaChapter.id]: restoredDeltaChapter.revision } },
    )
    expect(deltaFiltered.unexempted).toEqual([])
    expect(deltaFiltered.exempted).toHaveLength(1)
    expect(deltaFiltered.unmatched).toEqual([])
  })

  it('rejects backups whose optional chapter remap fields are malformed', async () => {
    const library = await makeLibrary()
    await seedBook(library)
    const info = await library.createBackup()
    const original = await readBackup(library, info.name)

    const badSourceId = structuredClone(original)
    const sourceChapter = badSourceId.books[0]?.chapters[0]
    if (sourceChapter !== undefined) sourceChapter.sourceId = '   '
    await writeBackup(library, info.name, badSourceId)
    const sourceIdTarget = await makeTarget()
    await expect(library.restoreBackup(info.name, sourceIdTarget)).rejects.toMatchObject({ code: 'INVALID_INPUT' })

    const badRevision = structuredClone(original)
    const revisionChapter = badRevision.books[0]?.chapters[0]
    if (revisionChapter !== undefined) revisionChapter.sourceRevision = 0
    await writeBackup(library, info.name, badRevision)
    const revisionTarget = await makeTarget()
    await expect(library.restoreBackup(info.name, revisionTarget)).rejects.toMatchObject({ code: 'INVALID_INPUT' })

    const fractionalRevision = structuredClone(original)
    const fractionalChapter = fractionalRevision.books[0]?.chapters[0]
    if (fractionalChapter !== undefined) fractionalChapter.sourceRevision = 1.5
    await writeBackup(library, info.name, fractionalRevision)
    await expect(library.restoreBackup(info.name, await makeTarget())).rejects.toMatchObject({ code: 'INVALID_INPUT' })

    await writeBackup(library, info.name, original)
    await expect(library.restoreBackup(info.name, await makeTarget())).resolves.toMatchObject({ books: 1, chapters: 1 })
  })
})
