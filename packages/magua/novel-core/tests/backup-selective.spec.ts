import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-backup-selective-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function seed(library: NovelLibrary): Promise<void> {
  const first = await library.createBook({ title: '长夜', author: '阿晚' })
  const firstChapter = await library.createChapter(first.id, { title: '第一章' })
  await library.writeChapter(first.id, firstChapter.id, {
    content: '陈默在河堤收到七封信。',
    baseRevision: 1,
    source: 'author',
  })
  const canon = await library.addCanon(first.id, {
    kind: 'entity',
    name: '陈默',
    detail: '主角',
    constraints: '不撒谎',
  })
  const excludedMaterial = await library.createMaterial({
    title: '回忆',
    body: '河堤的风',
    kind: 'memory',
    bookId: first.id,
  })
  const includedMaterial = await library.createMaterial({
    title: '线索',
    body: '七封信的落款',
    kind: 'note',
    bookId: first.id,
  })
  await library.setContextOverrides(first.id, firstChapter.id, {
    focus: '主:陈默',
    includeCanonIds: [canon.id],
    materialIds: [excludedMaterial.id],
    includeMaterialIds: [includedMaterial.id],
  })
  await library.proposeDraft(first.id, firstChapter.id, {
    content: '陈默在河堤拆开第一封信。',
    baseRevision: 2,
  })
  const second = await library.createBook({ title: '断桩' })
  await library.createChapter(second.id, { title: '第一章' })
}

describe('selective backup restore', () => {
  it('writes and lists backups under an explicit backup root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-backup-root-'))
    roots.push(root)
    const backupRoot = join(root, 'separate-backups')
    const library = await NovelLibrary.open(root, { backupRoot })
    await seed(library)
    const info = await library.createBackup()
    await expect(access(join(backupRoot, info.name))).resolves.toBeUndefined()
    await expect(access(join(root, 'backups', info.name))).rejects.toThrow()
    expect((await library.listBackups()).map(item => item.name)).toContain(info.name)
  })

  it('lists backup books and restores only the selected book', async () => {
    const library = await makeLibrary()
    await seed(library)
    const info = await library.createBackup()

    const contents = await library.listBackupContents(info.name)
    expect(contents).toHaveLength(2)
    expect(contents.map(book => book.title)).toEqual(['断桩', '长夜'])
    expect(contents[1]).toMatchObject({ index: 2, author: '阿晚', chapters: 1, canon: 1 })

    const target = join(library.root, 'restore-one')
    const result = await library.restoreBackup(info.name, target, { bookIndexes: [2] })
    expect(result).toMatchObject({ root: target, books: 1, chapters: 1, materials: 0 })

    const restored = await NovelLibrary.open(target)
    const books = await restored.listBooks()
    expect(books).toHaveLength(1)
    expect(books[0]?.title).toBe('长夜')
    const chapters = await restored.listChapters(books[0]?.id ?? '')
    expect(chapters).toHaveLength(1)
    expect((await restored.readChapter(books[0]?.id ?? '', chapters[0]?.id ?? '')).content).toContain('七封信')
    expect(await restored.listMaterials()).toEqual([])
    const restoredCanon = await restored.listCanon(books[0]?.id ?? '')
    expect(restoredCanon).toHaveLength(1)
    expect(restoredCanon[0]).toMatchObject({
      kind: 'entity',
      name: '陈默',
      detail: '主角',
      constraints: '不撒谎',
    })
    const overrides = await restored.getContextOverrides(books[0]?.id ?? '', chapters[0]?.id ?? '')
    expect(overrides.focus).toBe('主:陈默')
    expect(overrides.includeCanonIds).toEqual([restoredCanon[0]?.id])
    expect(overrides.materialIds).toEqual([])
    expect(overrides.includeMaterialIds).toEqual([])
  }, 15_000)

  it('backs up only the selected books and their materials', async () => {
    const library = await makeLibrary()
    await seed(library)
    const longNight = (await library.listBooks()).find(book => book.title === '长夜')
    const info = await library.createBackup({ bookIds: [longNight?.id ?? '', longNight?.id ?? ''] })

    const contents = await library.listBackupContents(info.name)
    expect(contents.map(book => book.title)).toEqual(['长夜'])

    const target = join(library.root, 'backup-selected-books')
    const result = await library.restoreBackup(info.name, target)
    expect(result).toMatchObject({ books: 1, chapters: 1, materials: 2 })
    const restored = await NovelLibrary.open(target)
    expect((await restored.listBooks()).map(book => book.title)).toEqual(['长夜'])
    expect((await restored.listMaterials()).map(material => material.title).sort()).toEqual(['回忆', '线索'])

    await expect(library.createBackup({ bookIds: [] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createBackup({ bookIds: ['missing'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('keeps restoring every book and material without a selection', async () => {
    const library = await makeLibrary()
    await seed(library)
    const info = await library.createBackup()
    const target = join(library.root, 'restore-all')
    const result = await library.restoreBackup(info.name, target)
    expect(result).toMatchObject({ books: 2, chapters: 2, materials: 2 })
    const restored = await NovelLibrary.open(target)
    const books = await restored.listBooks()
    const longNight = books.find(book => book.title === '长夜')
    const chapters = await restored.listChapters(longNight?.id ?? '')
    const materials = await restored.listMaterials()
    const byTitle = new Map(materials.map(material => [material.title, material.id]))
    const overrides = await restored.getContextOverrides(longNight?.id ?? '', chapters[0]?.id ?? '')
    expect(overrides.materialIds).toEqual([byTitle.get('回忆')])
    expect(overrides.includeMaterialIds).toEqual([byTitle.get('线索')])
  }, 15_000)

  it('includes candidate drafts only when requested', async () => {
    const library = await makeLibrary()
    await seed(library)
    const plain = await library.createBackup()
    const plainTarget = join(library.root, 'restore-plain')
    await library.restoreBackup(plain.name, plainTarget)
    const plainLibrary = await NovelLibrary.open(plainTarget)
    const plainBook = (await plainLibrary.listBooks()).find(book => book.title === '长夜')
    expect(await plainLibrary.listDrafts(plainBook?.id ?? '')).toEqual([])

    const withDrafts = await library.createBackup({ includeDrafts: true })
    const draftsTarget = join(library.root, 'restore-drafts')
    await library.restoreBackup(withDrafts.name, draftsTarget, { bookIndexes: [2] })
    const draftsLibrary = await NovelLibrary.open(draftsTarget)
    const restoredBook = (await draftsLibrary.listBooks())[0]
    const drafts = await draftsLibrary.listDrafts(restoredBook?.id ?? '')
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      content: '陈默在河堤拆开第一封信。',
      status: 'proposed',
      baseRevision: 2,
    })
  }, 15_000)

  it('still restores a schema version 1 backup without canon or context', async () => {
    const library = await makeLibrary()
    await seed(library)
    const info = await library.createBackup()
    const path = join(library.root, 'backups', info.name)
    const parsed = JSON.parse(await readFile(path, 'utf8')) as {
      schemaVersion: number
      books: Array<{ canon?: unknown; chapters: Array<{ contextOverrides?: unknown }> }>
    }
    parsed.schemaVersion = 1
    for (const book of parsed.books) {
      delete book.canon
      for (const chapter of book.chapters) delete chapter.contextOverrides
    }
    await writeFile(path, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
    expect((await library.listBackupContents(info.name)).every(book => book.canon === 0)).toBe(true)

    const target = join(library.root, 'restore-v1')
    await library.restoreBackup(info.name, target)
    const restored = await NovelLibrary.open(target)
    const books = await restored.listBooks()
    expect(books).toHaveLength(2)
    const longNight = books.find(book => book.title === '长夜')
    expect(await restored.listCanon(longNight?.id ?? '')).toEqual([])
    const chapters = await restored.listChapters(longNight?.id ?? '')
    const overrides = await restored.getContextOverrides(longNight?.id ?? '', chapters[0]?.id ?? '')
    expect(overrides.focus).toBeUndefined()
  }, 15_000)

  it('includes revision history only when requested', async () => {
    const library = await makeLibrary()
    await seed(library)
    const longNight = (await library.listBooks()).find(book => book.title === '长夜')
    const chapters = await library.listChapters(longNight?.id ?? '')
    await library.writeChapter(longNight?.id ?? '', chapters[0]?.id ?? '', {
      content: '陈默把七封信摊在河堤上。',
      baseRevision: 2,
      source: 'agent',
    })

    const plain = await library.createBackup()
    const plainTarget = join(library.root, 'history-plain')
    await library.restoreBackup(plain.name, plainTarget)
    const plainLibrary = await NovelLibrary.open(plainTarget)
    const plainBook = (await plainLibrary.listBooks()).find(book => book.title === '长夜')
    const plainChapters = await plainLibrary.listChapters(plainBook?.id ?? '')
    expect((await plainLibrary.listRevisions(plainBook?.id ?? '', plainChapters[0]?.id ?? '')).length).toBe(1)

    const withHistory = await library.createBackup({ includeHistory: true })
    const historyTarget = join(library.root, 'history-full')
    await library.restoreBackup(withHistory.name, historyTarget)
    const historyLibrary = await NovelLibrary.open(historyTarget)
    const restoredBook = (await historyLibrary.listBooks()).find(book => book.title === '长夜')
    const restoredChapters = await historyLibrary.listChapters(restoredBook?.id ?? '')
    const restoredChapter = await historyLibrary.readChapter(restoredBook?.id ?? '', restoredChapters[0]?.id ?? '')
    const revisions = await historyLibrary.listRevisions(restoredBook?.id ?? '', restoredChapters[0]?.id ?? '')
    expect(restoredChapter.revision).toBe(3)
    expect(restoredChapter.content).toContain('七封信摊在河堤上')
    expect(revisions.map(record => record.source)).toEqual(['author', 'agent'])
    expect(revisions.map(record => record.revision)).toEqual([2, 3])
    expect(revisions[1]?.contentHash).toBeTruthy()
  }, 15_000)

  it('includes snapshots so restored agent changes can be undone', async () => {
    const library = await makeLibrary()
    await seed(library)
    const longNight = (await library.listBooks()).find(book => book.title === '长夜')
    const draft = (await library.listDrafts(longNight?.id ?? ''))[0]
    expect(draft).toBeDefined()
    if (!longNight || !draft) throw new Error('Missing seeded book or draft')
    const applied = await library.applyDraft(longNight.id, draft.id, longNight.chapterIds[0]!, draft.baseRevision, draft.content)
    expect(applied.chapter.revision).toBe(3)

    const withSnapshots = await library.createBackup({ includeHistory: true, includeSnapshots: true })
    const snapshotTarget = join(library.root, 'snapshot-full')
    await library.restoreBackup(withSnapshots.name, snapshotTarget)
    const snapshotLibrary = await NovelLibrary.open(snapshotTarget)
    const restoredBook = (await snapshotLibrary.listBooks()).find(book => book.title === '长夜')
    const restoredChapters = await snapshotLibrary.listChapters(restoredBook?.id ?? '')
    const undo = await snapshotLibrary.undoAgentChange(restoredBook?.id ?? '', restoredChapters[0]?.id ?? '', 3)
    expect(undo.restoredRevision).toBe(2)
    expect(undo.chapter.revision).toBe(4)
    expect(undo.chapter.content).toContain('陈默在河堤收到七封信。')

    const historyOnly = await library.createBackup({ includeHistory: true })
    const noSnapshotTarget = join(library.root, 'snapshot-none')
    await library.restoreBackup(historyOnly.name, noSnapshotTarget)
    const noSnapshotLibrary = await NovelLibrary.open(noSnapshotTarget)
    const noSnapshotBook = (await noSnapshotLibrary.listBooks()).find(book => book.title === '长夜')
    const noSnapshotChapters = await noSnapshotLibrary.listChapters(noSnapshotBook?.id ?? '')
    await expect(noSnapshotLibrary.undoAgentChange(noSnapshotBook?.id ?? '', noSnapshotChapters[0]?.id ?? '', 3))
      .rejects.toThrow('快照')
  }, 15_000)

  it('includes author snapshots so restored author saves can be undone', async () => {
    const library = await makeLibrary()
    await seed(library)
    const longNight = (await library.listBooks()).find(book => book.title === '长夜')
    const chapters = await library.listChapters(longNight?.id ?? '')
    await library.writeChapter(longNight?.id ?? '', chapters[0]?.id ?? '', {
      content: '陈默在河堤拆开第一封信。',
      baseRevision: 2,
      source: 'author',
    })

    const withSnapshots = await library.createBackup({ includeHistory: true, includeSnapshots: true })
    const target = join(library.root, 'author-snapshot-full')
    await library.restoreBackup(withSnapshots.name, target)
    const restored = await NovelLibrary.open(target)
    const book = (await restored.listBooks()).find(item => item.title === '长夜')
    const restoredChapters = await restored.listChapters(book?.id ?? '')
    const undone = await restored.undoAuthorChange(book?.id ?? '', restoredChapters[0]?.id ?? '', 3)
    expect(undone.restoredRevision).toBe(2)
    expect(undone.chapter.content).toBe('陈默在河堤收到七封信。')

    const historyOnly = await library.createBackup({ includeHistory: true })
    const noSnapshotTarget = join(library.root, 'author-snapshot-none')
    await library.restoreBackup(historyOnly.name, noSnapshotTarget)
    const noSnapshotLibrary = await NovelLibrary.open(noSnapshotTarget)
    const noSnapshotBook = (await noSnapshotLibrary.listBooks()).find(item => item.title === '长夜')
    const noSnapshotChapters = await noSnapshotLibrary.listChapters(noSnapshotBook?.id ?? '')
    await expect(noSnapshotLibrary.undoAuthorChange(
      noSnapshotBook?.id ?? '',
      noSnapshotChapters[0]?.id ?? '',
      3,
    )).rejects.toThrow('快照')
  }, 15_000)

  it('can include materials in a partial restore', async () => {
    const library = await makeLibrary()
    await seed(library)
    const info = await library.createBackup()

    const target = join(library.root, 'restore-materials')
    const result = await library.restoreBackup(info.name, target, { bookIndexes: [2], includeMaterials: true })
    expect(result).toMatchObject({ books: 1, chapters: 1, materials: 2 })
    const restored = await NovelLibrary.open(target)
    const books = await restored.listBooks()
    const chapters = await restored.listChapters(books[0]?.id ?? '')
    const materials = await restored.listMaterials()
    expect(materials).toHaveLength(2)
    expect(materials.map(material => material.title).sort()).toEqual(['回忆', '线索'])
    expect(materials.every(material => material.bookId === books[0]?.id)).toBe(true)
    const byTitle = new Map(materials.map(material => [material.title, material.id]))
    const overrides = await restored.getContextOverrides(books[0]?.id ?? '', chapters[0]?.id ?? '')
    expect(overrides.materialIds).toEqual([byTitle.get('回忆')])
    expect(overrides.includeMaterialIds).toEqual([byTitle.get('线索')])

    const skippedTarget = join(library.root, 'restore-materials-skipped')
    const skipped = await library.restoreBackup(info.name, skippedTarget, { bookIndexes: [1], includeMaterials: true })
    expect(skipped).toMatchObject({ books: 1, chapters: 1, materials: 0 })
    const skippedLibrary = await NovelLibrary.open(skippedTarget)
    expect(await skippedLibrary.listMaterials()).toEqual([])
  }, 15_000)

  it('rejects an empty or unknown selection without creating the target', async () => {
    const library = await makeLibrary()
    await seed(library)
    const info = await library.createBackup()
    const target = join(library.root, 'restore-bad')
    await expect(library.restoreBackup(info.name, target, { bookIndexes: [] })).rejects.toThrow('至少需要选择一本书')
    await expect(library.restoreBackup(info.name, target, { bookIndexes: [9] })).rejects.toThrow('备份中不存在所选的书')
    await expect(access(target)).rejects.toThrow()
  }, 15_000)
})
