import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decodeNovelText } from '@magua/novel-core'
import type { CanonIssue, RecordCanonExceptionInput } from '@magua/novel-core'
import { NovelService } from '../src/service.ts'

const roots: string[] = []

const SAMPLE = [
  '斗罗大陆',
  '作者：唐家三少',
  '内容简介：',
  '　　一个关于武魂的故事。',
  '',
  '第一集 斗罗世界',
  '引子 穿越的唐家三少',
  '　　引子正文。',
  '',
  '第1章 斗罗大陆，异界唐三（一）',
  '　　第一章正文。',
  '第2章 异界唐三（二）',
  '　　第二章正文。',
  '',
  '第二集 史莱克',
  '第3章 七舍',
  '　　第三章正文。',
].join('\n')

const T0 = '2026-12-16T10:00:00.000Z'
const T1 = '2026-12-16T11:00:00.000Z'

function canonIssue(): CanonIssue {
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
  }
}

function canonExceptionInput(overrides: Partial<RecordCanonExceptionInput> = {}): RecordCanonExceptionInput {
  return {
    issue: canonIssue(),
    branchId: 'branch-a',
    decision: 'allow',
    reason: '此分支有意保留该设定',
    at: T0,
    ...overrides,
  }
}

async function makeService(): Promise<{ service: NovelService; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-novel-host-'))
  roots.push(root)
  const service = new NovelService()
  await service.open(root)
  return { service, root }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('NovelService', () => {
  it('requires a library before listing books', async () => {
    const service = new NovelService()
    await expect(service.listBooks()).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('creates a book and applies a proposed draft', async () => {
    const { service } = await makeService()
    const book = await service.createBook({ title: '长夜' })
    const chapter = await service.createChapter(book.id, { title: '第一章' })

    const draft = await service.proposeDraft(book.id, chapter.id, {
      baseRevision: chapter.revision,
      content: '候选正文。',
    })
    expect((await service.listDrafts(book.id, chapter.id))[0]?.status).toBe('proposed')

    const applied = await service.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    expect(applied.chapter.content).toBe('候选正文。')
    expect(applied.chapter.revision).toBe(2)
    expect((await service.readChapter(book.id, chapter.id)).content).toBe('候选正文。')
    expect(await service.listRevisions(book.id, chapter.id)).toHaveLength(1)
  })

  it('allows an author write and then rejects a stale draft', async () => {
    const { service } = await makeService()
    const book = await service.createBook({ title: '长夜' })
    const chapter = await service.createChapter(book.id, { title: '第一章' })
    const draft = await service.proposeDraft(book.id, chapter.id, { baseRevision: 1, content: '候选' })

    await service.writeChapter(book.id, chapter.id, {
      baseRevision: 1,
      content: '作者先改。',
      source: 'author',
    })

    await expect(service.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
      currentRevision: 2,
    })
    expect((await service.readChapter(book.id, chapter.id)).content).toBe('作者先改。')
  })

  it('restores the last opened library from its state file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-novel-host-'))
    roots.push(root)
    const stateFile = join(root, 'novel-library.json')
    const first = new NovelService({ stateFile })
    await first.open(root)

    const second = new NovelService({ stateFile })
    expect(await second.restoreLast()).toBe(true)
    expect(second.root).toBe(root)
    expect(await second.listBooks()).toEqual([])

    const missing = new NovelService({ stateFile: join(root, 'missing.json') })
    expect(await missing.restoreLast()).toBe(false)
    expect(missing.ready).toBe(false)
  })

  it('previews and imports a TXT file without touching the source', async () => {
    const { service, root } = await makeService()
    const source = join(root, '斗罗大陆.txt')
    await writeFile(source, SAMPLE, 'utf8')
    const before = await readFile(source)

    const preview = await service.previewTextBook(source)
    expect(preview.title).toBe('斗罗大陆')
    expect(preview.author).toBe('唐家三少')
    expect(preview.chapterCount).toBe(4)
    expect(preview.numberedChapterCount).toBe(3)
    expect(preview.volumeCount).toBe(2)
    expect(preview.firstChapterTitle).toBe('引子 穿越的唐家三少')
    expect(preview.lastChapterTitle).toBe('第3章 七舍')
    expect(preview.duplicateOf).toBeNull()

    await expect(service.importTextBook({ path: source, sourceHash: 'stale' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    const result = await service.importTextBook({ path: source, sourceHash: preview.sourceHash })
    expect(result.book.chapterCount).toBe(4)
    expect(result.book.title).toBe('斗罗大陆')
    expect(await readFile(source)).toEqual(before)

    const duplicate = await service.previewTextBook(source)
    expect(duplicate.duplicateOf?.id).toBe(result.book.id)
    await expect(service.importTextBook({ path: source, sourceHash: duplicate.sourceHash })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    const copy = await service.importTextBook({
      path: source,
      sourceHash: duplicate.sourceHash,
      allowDuplicate: true,
    })
    expect(copy.book.id).not.toBe(result.book.id)
    expect(await service.listBooks()).toHaveLength(2)
  })

  it('captures the decoded original text and writes no snapshot when the preview hash is stale', async () => {
    const { service, root } = await makeService()
    const source = join(root, '斗罗大陆.txt')
    const bytes = Buffer.from(SAMPLE.replace(/\n/gu, '\r\n'), 'utf8')
    await writeFile(source, bytes)
    const sourceHash = createHash('sha256').update(bytes).digest('hex')
    const decoded = decodeNovelText(new Uint8Array(bytes)).text
    const preview = await service.previewTextBook(source)
    expect(preview.sourceHash).toBe(sourceHash)

    await expect(service.importTextBook({ path: source, sourceHash: 'stale' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    expect(await service.listBooks()).toEqual([])
    expect(await readdir(join(root, 'books'))).toEqual([])
    expect(await readdir(join(root, '.imports')).catch(() => [])).toEqual([])

    const result = await service.importTextBook({ path: source, sourceHash: preview.sourceHash })
    const snapshot = await service.getOriginSnapshot(result.book.id)
    expect(snapshot).not.toBeNull()
    expect(snapshot?.text).toBe(decoded)
    expect(snapshot?.text).toContain('\n')
    expect(snapshot?.text).not.toContain('\r')
    expect(snapshot?.sourceHash).toBe(sourceHash)
    expect(snapshot?.textHash).not.toBe(sourceHash)
    expect(snapshot?.sourceName).toBe('斗罗大陆.txt')
    expect(await readFile(source)).toEqual(bytes)
    const legacy = await service.createBook({ title: '旧书' })
    expect(await service.getOriginSnapshot(legacy.id)).toBeNull()
  })

  it('rejects non-TXT and missing sources before writing', async () => {
    const { service, root } = await makeService()
    const markdown = join(root, '书.md')
    await writeFile(markdown, '# 第一章', 'utf8')
    await expect(service.previewTextBook(markdown)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(service.previewTextBook(join(root, 'missing.txt'))).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await service.listBooks()).toHaveLength(0)
  })

  it('locks a workspace-owned library against switching and foreign restore targets', async () => {
    const owned = await mkdtemp(join(tmpdir(), 'magua-novel-owned-'))
    const other = await mkdtemp(join(tmpdir(), 'magua-novel-other-'))
    roots.push(owned, other)
    const service = new NovelService({ libraryRoot: owned })
    await service.open(owned)
    await service.createBook({ title: '固定书库' })
    const backup = await service.createBackup()

    await expect(service.open(other)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(service.root).toBe(owned)
    expect(existsSync(join(other, 'books'))).toBe(false)

    await expect(service.restoreBackup(backup.name, other)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(existsSync(join(other, 'books'))).toBe(false)
    expect(service.ready).toBe(true)
    expect(await service.listBooks()).toHaveLength(1)
  })

  it('keeps ordinary library switching available outside workspace mode', async () => {
    const first = await mkdtemp(join(tmpdir(), 'magua-novel-first-'))
    const second = await mkdtemp(join(tmpdir(), 'magua-novel-second-'))
    roots.push(first, second)
    const service = new NovelService()
    await service.open(first)
    await service.open(second)
    expect(service.root).toBe(second)
    expect(existsSync(join(second, 'books'))).toBe(true)
  })

  it('delegates canon exception list, record, and revoke to the opened library', async () => {
    const { service } = await makeService()
    const book = await service.createBook({ title: '分支书' })
    const other = await service.createBook({ title: '另一本' })
    const input = canonExceptionInput()

    expect(await service.listCanonExceptions(book.id)).toEqual([])
    const recorded = await service.recordCanonException(book.id, input)
    expect(recorded.exception).toMatchObject({
      branchId: 'branch-a',
      decision: 'allow',
      reason: '此分支有意保留该设定',
      revision: 1,
      createdAt: T0,
      updatedAt: T0,
    })
    expect(recorded.exceptions).toEqual([recorded.exception])
    expect(await service.listCanonExceptions(book.id)).toEqual([recorded.exception])
    expect(await service.listCanonExceptions(other.id)).toEqual([])

    const updated = await service.recordCanonException(book.id, canonExceptionInput({
      decision: 'deviation',
      reason: '改为记录为有意偏离',
      at: T1,
    }))
    expect(updated.exception.id).toBe(recorded.exception.id)
    expect(updated.exception.revision).toBe(2)
    expect(updated.exception.createdAt).toBe(T0)
    expect(updated.exception.updatedAt).toBe(T1)
    expect(updated.exceptions).toEqual([updated.exception])

    expect(await service.revokeCanonException(book.id, 'missing-id')).toEqual([updated.exception])
    expect(await service.revokeCanonException(book.id, recorded.exception.id)).toEqual([])
    expect(await service.listCanonExceptions(book.id)).toEqual([])
  })

  it('maps canon exception failures through NovelError codes and the store validator', async () => {
    const unopened = new NovelService()
    await expect(unopened.listCanonExceptions('book')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(unopened.recordCanonException('book', canonExceptionInput())).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(unopened.revokeCanonException('book', 'id')).rejects.toMatchObject({ code: 'INVALID_INPUT' })

    const { service, root } = await makeService()
    const book = await service.createBook({ title: '分支书' })
    const input = canonExceptionInput()
    const file = join(root, 'books', book.id, 'canon-exceptions.json')

    await expect(service.recordCanonException(book.id, canonExceptionInput({ reason: '   ' })))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await service.listCanonExceptions(book.id)).toEqual([])
    await expect(service.listCanonExceptions('missing-book')).rejects.toMatchObject({ code: 'BOOK_NOT_FOUND' })
    await expect(service.recordCanonException('missing-book', input)).rejects.toMatchObject({ code: 'BOOK_NOT_FOUND' })
    await expect(service.revokeCanonException('missing-book', 'id')).rejects.toMatchObject({ code: 'BOOK_NOT_FOUND' })
    for (const bookId of ['../escape', '..', 'a/b', 'a\\b', '']) {
      await expect(service.listCanonExceptions(bookId)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
      await expect(service.recordCanonException(bookId, input)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
      await expect(service.revokeCanonException(bookId, 'id')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }
    expect(existsSync(join(root, 'books', 'escape'))).toBe(false)

    await writeFile(file, '{"version":1,"bookId":"another-book","exceptions":[]}', 'utf8')
    await expect(service.listCanonExceptions(book.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(service.recordCanonException(book.id, input)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(service.revokeCanonException(book.id, 'id')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await readFile(file, 'utf8')).toBe('{"version":1,"bookId":"another-book","exceptions":[]}')
  })
})
