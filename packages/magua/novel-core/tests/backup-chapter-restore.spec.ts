import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-backup-chapter-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('single chapter backup', () => {
  it('backs up only the selected chapters and restores them later', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const second = await library.createChapter(book.id, { title: '第二章' })
    await library.writeChapter(book.id, first.id, { content: '第一章正文。', baseRevision: 1, source: 'author' })
    await library.writeChapter(book.id, second.id, { content: '第二章正文。', baseRevision: 1, source: 'author' })

    const backup = await library.createBackup({ bookIds: [book.id], chapterIds: [second.id] })
    expect(await library.listBackupContents(backup.name)).toEqual([
      { index: 1, title: '长夜', author: '', chapters: 1, canon: 0 },
    ])
    expect((await library.listBackupChapters(backup.name, 1)).map(item => item.title)).toEqual(['第二章'])

    const target = await library.createBook({ title: '单章目标' })
    const restored = await library.restoreBackupChapter(backup.name, {
      bookIndex: 1,
      chapterIndex: 1,
      bookId: target.id,
    })
    expect(restored.chapter.content).toBe('第二章正文。')
    expect((await library.listChapters(target.id)).map(item => item.title)).toEqual(['第二章'])
  })

  it('leaves out books that have no selected chapter', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '甲书' })
    const second = await library.createBook({ title: '乙书' })
    const only = await library.createChapter(first.id, { title: '第一章' })
    const other = await library.createChapter(second.id, { title: '第一章' })
    await library.writeChapter(first.id, only.id, { content: '甲。', baseRevision: 1, source: 'author' })
    await library.writeChapter(second.id, other.id, { content: '乙。', baseRevision: 1, source: 'author' })

    const backup = await library.createBackup({ chapterIds: [other.id] })
    expect((await library.listBackupContents(backup.name)).map(entry => entry.title)).toEqual(['乙书'])
  })

  it('rejects empty, unknown, and unselected chapters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const first = await library.createChapter(book.id, { title: '第一章' })
    const sibling = await library.createBook({ title: '别的书' })
    const foreign = await library.createChapter(sibling.id, { title: '第一章' })
    await library.writeChapter(book.id, first.id, { content: '正文。', baseRevision: 1, source: 'author' })

    await expect(library.createBackup({ chapterIds: [] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createBackup({ chapterIds: ['missing'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createBackup({ bookIds: [book.id], chapterIds: [foreign.id] }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await library.listBackups()).toEqual([])
  })
})

describe('restore one chapter from a backup', () => {
  it('restores prose, history, drafts, and focus into another book', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    await library.proposeDraft(book.id, chapter.id, { content: 'AI 候选。', baseRevision: 2 })
    await library.setContextOverrides(book.id, chapter.id, {
      materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [], focus: '陈默',
    })
    const backup = await library.createBackup({
      includeDrafts: true,
      includeHistory: true,
      includeSnapshots: true,
      bookIds: [book.id],
    })
    const contents = await library.listBackupChapters(backup.name, 1)
    expect(contents).toEqual([{ index: 1, title: '第一章', wordCount: 4 }])

    const target = await library.createBook({ title: '新书' })
    const restored = await library.restoreBackupChapter(backup.name, {
      bookIndex: 1,
      chapterIndex: 1,
      bookId: target.id,
    })
    expect(restored.sourceBook).toBe('长夜')
    expect(restored.chapter.title).toBe('第一章')
    expect(restored.chapter.content).toBe('第一稿。')
    expect((await library.listChapters(target.id)).map(item => item.title)).toEqual(['第一章'])
    expect((await library.listRevisions(target.id, restored.chapter.id)).map(record => record.source)).toEqual(['author'])
    expect((await library.listDrafts(target.id, restored.chapter.id)).map(draft => draft.content)).toEqual(['AI 候选。'])
    expect((await library.getContextOverrides(target.id, restored.chapter.id)).focus).toBe('陈默')

    const undone = await library.undoAuthorChange(target.id, restored.chapter.id, restored.chapter.revision)
    expect(undone.chapter.content).toBe('')
  })

  it('appends the chapter at the end of the target book and accepts a title override', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    const backup = await library.createBackup({ bookIds: [book.id] })

    const target = await library.createBook({ title: '新书' })
    await library.createChapter(target.id, { title: '已有章' })
    const restored = await library.restoreBackupChapter(backup.name, {
      bookIndex: 1,
      chapterIndex: 1,
      bookId: target.id,
      title: '补回来的章',
    })
    expect(restored.chapter.title).toBe('补回来的章')
    expect(restored.chapter.order).toBe(2)
    expect((await library.listChapters(target.id)).map(item => item.title)).toEqual(['已有章', '补回来的章'])
    expect((await library.getBook(target.id)).wordCount).toBe(4)
  })

  it('rejects unknown backup locations, a missing target book, and an empty title', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.writeChapter(book.id, chapter.id, { content: '第一稿。', baseRevision: 1, source: 'author' })
    const backup = await library.createBackup({ bookIds: [book.id] })
    const target = await library.createBook({ title: '新书' })

    await expect(library.restoreBackupChapter(backup.name, {
      bookIndex: 9,
      chapterIndex: 1,
      bookId: target.id,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.restoreBackupChapter(backup.name, {
      bookIndex: 1,
      chapterIndex: 9,
      bookId: target.id,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.restoreBackupChapter(backup.name, {
      bookIndex: 1,
      chapterIndex: 1,
      bookId: 'missing-book',
    })).rejects.toMatchObject({ code: 'BOOK_NOT_FOUND' })
    await expect(library.restoreBackupChapter(backup.name, {
      bookIndex: 1,
      chapterIndex: 1,
      bookId: target.id,
      title: '   ',
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect((await library.listChapters(target.id)).length).toBe(0)
  })
})
describe('delete backup', () => {
  it('removes a backup file and reports a missing one', async () => {
    const library = await makeLibrary()
    await library.createBook({ title: '长夜' })
    const backup = await library.createBackup({})
    expect((await library.listBackups()).map(item => item.name)).toEqual([backup.name])

    expect(await library.deleteBackup(backup.name)).toBe(true)
    expect(await library.listBackups()).toEqual([])
    expect(await library.deleteBackup(backup.name)).toBe(false)
  })

  it('rejects names that are not backup files', async () => {
    const library = await makeLibrary()
    await expect(library.deleteBackup('../books/x.json')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.deleteBackup('notes.json')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
describe('backup retention', () => {
  it('keeps only the newest backups when asked', async () => {
    const library = await makeLibrary()
    await library.createBook({ title: '长夜' })
    const first = await library.createBackup({})
    await new Promise(resolve => setTimeout(resolve, 2))
    const second = await library.createBackup({})
    await new Promise(resolve => setTimeout(resolve, 2))
    const third = await library.createBackup({ keepLatest: 2 })

    const names = (await library.listBackups()).map(item => item.name)
    expect(names).toHaveLength(2)
    expect(names).toContain(third.name)
    expect(names).toContain(second.name)
    expect(names).not.toContain(first.name)
  })

  it('keeps every backup by default and rejects invalid retention', async () => {
    const library = await makeLibrary()
    await library.createBook({ title: '长夜' })
    await library.createBackup({})
    await library.createBackup({ keepLatest: 0 })
    expect(await library.listBackups()).toHaveLength(2)

    await expect(library.createBackup({ keepLatest: -1 })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createBackup({ keepLatest: 101 })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.createBackup({ keepLatest: 1.5 })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await library.listBackups()).toHaveLength(2)
  })
})

describe('restored draft revision identity', () => {
  async function fixture() {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '源作品' })
    const { id: original } = await library.createChapter(id, { title: '一' })
    await library.writeChapter(id, original, { content: 'r2', baseRevision: 1, source: 'author' })
    const stale = await library.proposeDraft(id, original, { content: '过期', baseRevision: 2 })
    const used = await library.proposeDraft(id, original, { content: 'r3', baseRevision: 2 })
    await library.applyDraft(id, used.id, original, 2, used.content)
    await library.proposeDraft(id, original, { content: '最新建议', baseRevision: 3 })
    return { library, id, original, stale }
  }

  it.each([false, true])('maps only a verifiable baseline, including after another backup (history %s)', async includeHistory => {
    const { library, id, original, stale } = await fixture()
    const backup = await library.createBackup({ includeDrafts: true, includeHistory })
    const { chapter } = await library.restoreBackupChapter(backup.name, { bookId: id, bookIndex: 1, chapterIndex: 1 })
    const current = includeHistory ? 3 : 2
    expect(chapter).toMatchObject({ revision: current, content: 'r3' })
    const next = await library.createBackup({ includeDrafts: true, includeHistory: true, chapterIds: [chapter.id] })
    const dir = join(library.root, 'second-library')
    await library.restoreBackup(next.name, dir)
    const copy = await NovelLibrary.open(dir)
    const [book] = await copy.listBooks()
    const [other] = await copy.listChapters(book!.id)
    for (const [lib, target] of [[library, chapter], [copy, other!]] as const) {
      const b = target.bookId
      const c = target.id
      const rows = (await lib.readDraftReviews(b, c)).drafts
      const old = rows.find(row => row.content === stale.content)!
      const accepted = rows.find(row => row.status === 'applied')!
      const fresh = rows.find(row => row.content === '最新建议')!
      expect(accepted.appliedRevision).toBe(3)
      expect(fresh.baseRevision).toBe(current)
      if (!includeHistory) {
        expect(old.revisionScope).toBe('source')
        expect(accepted.revisionScope).toBe('source')
        await expect(lib.discardDraft(b, old.id, c, old.baseRevision, old.content)).rejects.toThrow()
      }
      await expect(lib.applyDraft(b, old.id, c, old.baseRevision, old.content)).rejects.toThrow()
      await expect(lib.applyDraft(b, accepted.id, c, accepted.baseRevision, accepted.content)).rejects.toThrow()
      expect((await lib.readChapter(b, c)).content).toBe('r3')
      await lib.applyDraft(b, fresh.id, c, current, fresh.content)
      const local = await lib.proposeDraft(b, c, { baseRevision: current + 1, content: '本地新稿' })
      await lib.applyDraft(b, local.id, c, current + 1, local.content)
      const result = await (await NovelLibrary.open(lib.root)).readDraftReviews(b, c)
      expect(result.chapter).toMatchObject({ revision: current + 2, content: local.content })
      expect(result.drafts.find(d => d.id === old.id)?.status).toBe('proposed')
      expect(result.drafts.filter(d => d.status === 'applied')).toHaveLength(3)
    }
    expect((await library.readChapter(id, original)).content).toBe('r3')
  })

  it.each([true, false])('checks the saved chapter binding on a blank r1 despite an earlier timestamp (bound %s)', async bound => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '旧作品' })
    const chapter = await library.createChapter(id, { title: '第一章' })
    const draft = await library.proposeDraft(id, chapter.id, { content: '确认过的旧稿', baseRevision: 1 })
    const file = join(library.root, 'books', id, 'drafts', draft.id + '.json')
    // The public proposal omits both the chapter binding and the content digest.
    const record = bound ? JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown> : draft
    const bytes = JSON.stringify({ ...record, createdAt: '2020-01-01T00:00:00.000Z' })
    await writeFile(file, bytes)
    const reopened = await NovelLibrary.open(library.root)
    const [review] = (await reopened.readDraftReviews(id, chapter.id)).drafts
    expect(review?.content).toBe(draft.content)
    if (!bound) {
      expect(review?.revisionScope).toBe('source')
      const args = [id, draft.id, chapter.id, 1, draft.content] as const
      await expect(reopened.applyDraft(...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
      await expect(reopened.discardDraft(...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
      expect(await reopened.readChapter(id, chapter.id)).toEqual(chapter)
      expect(await readFile(file, 'utf8')).toBe(bytes)
      return
    }
    expect(review?.revisionScope).not.toBe('source')
    await reopened.applyDraft(id, draft.id, chapter.id, 1, draft.content)
    expect((await reopened.readChapter(id, chapter.id)).content).toBe(draft.content)
  })

  it('retains exact whitespace and refuses a contradictory head before publishing a chapter', async () => {
    const library = await makeLibrary()
    const { id } = await library.createBook({ title: '空白' })
    const chapter = await library.createChapter(id, { title: '一' })
    const content = '  \n\t'
    await library.writeChapter(id, chapter.id, { content, baseRevision: 1, source: 'author' })
    for (const includeHistory of [false, true]) {
      const backup = await library.createBackup({ includeHistory, chapterIds: [chapter.id] })
      const input = { bookId: id, bookIndex: 1, chapterIndex: 1 }
      const restored = await library.restoreBackupChapter(backup.name, input)
      expect((await library.readDraftReviews(id, restored.chapter.id)).chapter.content).toBe(content)
      if (includeHistory) {
        const path = join(library.backupRoot, backup.name)
        const text = await readFile(path, 'utf8')
        await writeFile(path, text.replace(JSON.stringify(content), '"corrupt"'))
        const before = await library.listChapters(id)
        await expect(library.restoreBackupChapter(backup.name, input)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
        expect(await library.listChapters(id)).toEqual(before)
      }
    }
  })

  it('keeps a proposal with no source version read-only even on a numerical match', async () => {
    const { library, id } = await fixture()
    const backup = await library.createBackup({ includeDrafts: true })
    const file = join(library.backupRoot, backup.name)
    const raw = await readFile(file, 'utf8')
    await writeFile(file, raw.replace(/"sourceRevision": 3,/, ''))
    const { chapter } = await library.restoreBackupChapter(backup.name, { bookId: id, bookIndex: 1, chapterIndex: 1 })
    const rows = (await library.readDraftReviews(id, chapter.id)).drafts
    expect(rows.every(row => row.revisionScope === 'source')).toBe(true)
    const stale = rows.find(row => row.baseRevision === chapter.revision && row.status === 'proposed')!
    await expect(library.applyDraft(id, stale.id, chapter.id, stale.baseRevision, stale.content)).rejects.toThrow()
    const next = await library.proposeDraft(id, chapter.id, { content: '有效', baseRevision: chapter.revision })
    await library.applyDraft(id, next.id, chapter.id, next.baseRevision, next.content)
    const state = await (await NovelLibrary.open(library.root)).readDraftReviews(id, chapter.id)
    expect(state.chapter.content).toBe(next.content)
    expect(state.drafts.find(d => d.id === stale.id)?.revisionScope).toBe('source')
  })
})
