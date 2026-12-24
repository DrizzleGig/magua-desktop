import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'
import type { Draft } from '../src/types.ts'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'magua-old-copy-'))
  roots.push(root)
  const library = await NovelLibrary.open(root)
  const { id: book } = await library.createBook({ title: '长夜' })
  const { id: chapter } = await library.createChapter(book, { title: '渡口' })
  const dir = join(root, 'books', book, 'drafts')
  await mkdir(dir, { recursive: true })
  const writeLegacy = async (createdAt: string, baseRevision: number, revisionScope?: 'local') => {
    const draft: Draft = {
      id: 'old', chapterId: chapter, bookId: book, content: '旧稿', status: 'proposed', createdAt, baseRevision,
      ...(revisionScope ? { revisionScope } : {}),
    }
    const file = join(dir, 'old.json')
    await writeFile(file, JSON.stringify(draft))
    return { draft, file }
  }
  return { root, library, book, chapter, writeLegacy }
}

async function expectReadOnly(library: NovelLibrary, book: string, chapter: string) {
  const { drafts, originals } = await library.readDraftReviews(book, chapter)
  const [draft] = drafts
  expect(draft).toMatchObject({ content: '旧稿', revisionScope: 'source', status: 'proposed' })
  expect(originals).toEqual([])
  const before = await library.readChapter(book, chapter)
  const history = await library.listRevisions(book, chapter)
  const args = [book, draft!.id, chapter, draft!.baseRevision, draft!.content] as const
  await expect(library.applyDraft(...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  await expect(library.discardDraft(...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  expect(await library.readChapter(book, chapter)).toEqual(before)
  expect(await library.listRevisions(book, chapter)).toEqual(history)
}

const early = '2000-01-01T00:00:00.000Z'

it('keeps a carried-over proposal read-only before and after the author reaches its number', async () => {
  const { root, library, book, chapter, writeLegacy } = await setup()
  const { file, draft } = await writeLegacy(early, 2)
  await expectReadOnly(library, book, chapter)
  const reopened = await NovelLibrary.open(root)
  await reopened.writeChapter(book, chapter, { content: '新手稿', source: 'author', baseRevision: 1 })
  await expectReadOnly(await NovelLibrary.open(root), book, chapter)
  expect(await readFile(file, 'utf8')).toBe(JSON.stringify(draft))
  const fresh = await reopened.proposeDraft(book, chapter, { content: '新建议', baseRevision: 2 })
  const args = [book, fresh.id, chapter, 2, fresh.content] as const
  await reopened.applyDraft(...args)
  await expect(reopened.applyDraft(...args)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
  expect((await reopened.readChapter(book, chapter)).revision).toBe(3)
})

it.each([false, true])('preserves the source flag on chapter and library restore with history %s', async (includeHistory) => {
  const { root, library, book, chapter, writeLegacy } = await setup()
  await writeLegacy(early, 2)
  await library.writeChapter(book, chapter, { content: '南方', source: 'author', baseRevision: 1 })
  const backup = await library.createBackup({ includeDrafts: true, includeHistory })
  const copy = await library.restoreBackupChapter(backup.name, { bookId: book, bookIndex: 1, chapterIndex: 1 })
  await expectReadOnly(await NovelLibrary.open(root), book, copy.chapter.id)
  const dir = join(root, 'restored')
  await library.restoreBackup(backup.name, dir)
  const restored = await NovelLibrary.open(dir)
  const [other] = await restored.listBooks()
  const [part] = await restored.listChapters(other!.id)
  await expectReadOnly(restored, other!.id, part!.id)
})

it('rejects a proposal made after chapter creation but before the local revision, even after an old remap', async () => {
  const { library, book, chapter, writeLegacy } = await setup()
  await library.writeChapter(book, chapter, { content: '甲', source: 'author', baseRevision: 1 })
  const first = (await library.listRevisions(book, chapter))[0]!
  await library.writeChapter(book, chapter, { content: '乙', source: 'author', baseRevision: 2 })
  await writeLegacy(first.at, 3)
  await expectReadOnly(library, book, chapter)
  await writeLegacy(first.at, 3, 'local')
  await expectReadOnly(library, book, chapter)
})

it.each([true, false])('checks the old file digest before remapping or discarding a proposal (digest %s)', async verified => {
  const { library, book, chapter, writeLegacy } = await setup()
  const saved = await library.writeChapter(book, chapter, { content: '甲', source: 'author', baseRevision: 1 })
  const { draft, file } = await writeLegacy(new Date(Date.parse(saved.updatedAt) + 1).toISOString(), 2)
  if (verified) {
    const baseContentHash = createHash('sha256').update(saved.content).digest('hex')
    await writeFile(file, JSON.stringify({ ...draft, baseContentHash }))
  }
  const { name } = await library.createBackup({ includeDrafts: true })
  const { chapter: other } = await library.restoreBackupChapter(name, { bookId: book, bookIndex: 1, chapterIndex: 1 })
  if (!verified) {
    await expectReadOnly(library, book, other.id)
    await library.writeChapter(book, chapter, { content: '乙', source: 'author', baseRevision: 2 })
    await expectReadOnly(library, book, chapter)
    return
  }
  const [fresh] = (await library.readDraftReviews(book, other.id)).drafts
  await library.applyDraft(book, fresh!.id, other.id, 2, draft.content)
  await library.writeChapter(book, chapter, { content: '乙', source: 'author', baseRevision: 2 })
  await expect(library.discardDraft(book, draft.id, chapter, 2, draft.content)).resolves.toMatchObject({ status: 'discarded' })
})

it('does not trust the exported revision number after the backup prose changes without history', async () => {
  const { library, book, chapter } = await setup()
  await library.writeChapter(book, chapter, { content: '北方', source: 'author', baseRevision: 1 })
  await library.proposeDraft(book, chapter, { content: '旧稿', baseRevision: 2 })
  const { name } = await library.createBackup({ includeDrafts: true })
  const path = join(library.backupRoot, name)
  const raw = await readFile(path, 'utf8')
  expect(raw).toContain('北方')
  await writeFile(path, raw.replace('北方', '南方'))
  const copy = await library.restoreBackupChapter(name, { bookId: book, bookIndex: 1, chapterIndex: 1 })
  expect(copy.chapter.content).toBe('南方')
  await expectReadOnly(library, book, copy.chapter.id)
})
