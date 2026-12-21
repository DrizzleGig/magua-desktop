import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'
import type { BackupDraft, Draft, DraftEvidence } from '../src/types.ts'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const future = '2099-01-01T00:00:00.000Z'

async function setup(text = '') {
  const root = await mkdtemp(join(tmpdir(), 'proposal-'))
  roots.push(root)
  const lib = await NovelLibrary.open(root)
  const { id: b } = await lib.createBook({ title: '极昼' })
  const { id: c } = await lib.createChapter(b, { title: '北海' })
  if (text) await lib.writeChapter(b, c, { content: text, source: 'author', baseRevision: 1 })
  const draft = await lib.proposeDraft(b, c, { baseRevision: text ? 2 : 1, content: '破冰船到了。' })
  const path = join(root, 'books', b, 'drafts', draft.id + '.json')
  return { lib, b, c, draft, path }
}

async function readOnly(lib: NovelLibrary, b: string, c: string) {
  const before = await lib.readDraftReviews(b, c)
  const d = before.drafts[0]!
  expect(d).toMatchObject({ status: 'proposed', revisionScope: 'source', content: '破冰船到了。' })
  expect(before.originals).toEqual([])
  const args = [b, d.id, c, d.baseRevision, d.content] as const
  const history = await lib.listRevisions(b, c)
  await expect(lib.applyDraft(...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  await expect(lib.discardDraft(...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  const reopened = await NovelLibrary.open(lib.root)
  expect(await reopened.readDraftReviews(b, c)).toEqual(before)
  expect(await reopened.listRevisions(b, c)).toEqual(history)
}

it.each([false, true])('does not certify an ambiguous r1 or attach the copy’s empty snapshot, history %s', async (includeHistory) => {
  const { lib, b, c, draft, path } = await setup()
  const legacy = JSON.stringify({ ...draft, createdAt: '2000-01-01T00:00:00.000Z' })
  await writeFile(path, legacy)
  await readOnly(lib, b, c)
  const backup = await lib.createBackup({ includeHistory, includeDrafts: true })
  const raw = await readFile(join(lib.backupRoot, backup.name), 'utf8')
  expect(raw).not.toContain('baseContentHash')
  const { chapter } = await lib.restoreBackupChapter(backup.name, { bookId: b, bookIndex: 1, chapterIndex: 1 })
  await readOnly(lib, b, chapter.id)
  await lib.writeChapter(b, c, { baseRevision: 1, content: '南方', source: 'author' })
  await readOnly(lib, b, c)
  expect(await readFile(path, 'utf8')).toBe(legacy)
})

it('never grants a later matching revision to a carried proposal even under clock skew', async () => {
  const { lib, b, c, draft, path } = await setup()
  await writeFile(path, JSON.stringify({ ...draft, baseRevision: 2, createdAt: future }))
  await readOnly(lib, b, c)
  await lib.writeChapter(b, c, { baseRevision: 1, content: '南方', source: 'author' })
  await readOnly(lib, b, c)
  const fresh = await lib.proposeDraft(b, c, { baseRevision: 2, content: '南方有海。' })
  const args = [b, fresh.id, c, 2, fresh.content] as const
  await lib.applyDraft(...args)
  await expect(lib.applyDraft(...args)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
})

it.each([undefined, hash('')])('distrusts a mapped r1 with a legacy digest of %s', async (baseContentHash) => {
  const { lib, b, c, draft, path } = await setup()
  await writeFile(path, JSON.stringify({ ...draft, revisionScope: 'local', baseContentHash }))
  await readOnly(lib, b, c)
})

it('rejects earlier backup digests inferred from the destination even on an exact text match', async () => {
  const { lib, b } = await setup()
  const { name } = await lib.createBackup({ includeDrafts: true })
  const path = join(lib.backupRoot, name)
  const raw = JSON.parse(await readFile(path, 'utf8')) as { books: { chapters: { drafts: { baseChapterId?: string }[] }[] }[] }
  const item = raw.books[0]!.chapters[0]!.drafts[0]!
  for (const owner of [undefined, 'different-chapter']) {
    if (owner === undefined) delete item.baseChapterId
    else item.baseChapterId = owner
    await writeFile(path, JSON.stringify(raw))
    const { chapter } = await lib.restoreBackupChapter(name, { bookId: b, bookIndex: 1, chapterIndex: 1 })
    await readOnly(lib, b, chapter.id)
  }
})

it('keeps an original, unmapped local digest usable without generation evidence and remaps on verified export', async () => {
  const { lib, b, c, draft, path } = await setup('港口')
  await writeFile(path, JSON.stringify({ ...draft, baseContentHash: hash('港口') }))
  const { name } = await lib.createBackup({ includeDrafts: true })
  const { chapter } = await lib.restoreBackupChapter(name, { bookId: b, bookIndex: 1, chapterIndex: 1 })
  const view = await lib.readDraftReviews(b, chapter.id)
  const mapped = view.drafts[0]!
  expect(mapped.revisionScope).toBe('local')
  expect(mapped).not.toHaveProperty('baseChapterId')
  expect(mapped).not.toHaveProperty('baseContentHash')
  await lib.applyDraft(b, mapped.id, chapter.id, chapter.revision, mapped.content)
  await lib.writeChapter(b, c, { baseRevision: 2, content: '航船', source: 'author' })
  await lib.discardDraft(b, draft.id, c, 2, draft.content)
})

function cited(draft: Draft, sourceId: string): DraftEvidence {
  return {
    stage: 'revise', instruction: '修订', model: { provider: 'local', model: 'test' },
    context: { sectionKinds: ['current'], sectionCount: 1, citationCount: 1 },
    citations: [{ section: 'current', sourceKind: 'current', sourceId, revision: draft.baseRevision }],
    gaps: [], textTruncated: false,
  }
}

it.each([false, true])('keeps a conflicting legacy digest read-only across backup and restore, history %s', async (includeHistory) => {
  const { lib, b, c, draft, path } = await setup('南方')
  const legacy = JSON.stringify({ ...draft, baseContentHash: hash('南方'), evidence: cited(draft, 'north') })
  await writeFile(path, legacy)
  await readOnly(lib, b, c)
  const { name } = await lib.createBackup({ includeHistory, includeDrafts: true })
  const raw = await readFile(join(lib.backupRoot, name), 'utf8')
  expect(raw).not.toContain('baseChapterId')
  expect(raw).not.toContain('baseContentHash')
  const { chapter } = await lib.restoreBackupChapter(name, { bookId: b, bookIndex: 1, chapterIndex: 1 })
  await readOnly(lib, b, chapter.id)
  expect(await readFile(path, 'utf8')).toBe(legacy)
  const fresh = await lib.proposeDraft(b, c, { baseRevision: 2, content: '南方的渡船到了。' })
  await lib.applyDraft(b, fresh.id, c, 2, fresh.content)
  expect((await lib.readChapter(b, c)).content).toBe(fresh.content)
})

it('checks all current-text references before trusting a legacy digest and preserves verified remaps', async () => {
  const { lib, b, c, draft, path } = await setup('北海')
  const evidence = cited(draft, c)
  const current = evidence.citations[0]!
  const legacy = { ...draft, baseContentHash: hash('北海') }
  for (const citations of [
    [{ ...current, chapterId: 'other' }], [{ ...current, revision: 1 }],
    [{ ...current, sourceKind: 'chapter' as const }], [current, { ...current, sourceId: 'other' }],
  ]) {
    await writeFile(path, JSON.stringify({ ...legacy, evidence: { ...evidence, citations } }))
    await readOnly(lib, b, c)
  }
  await writeFile(path, JSON.stringify({ ...legacy, evidence }))
  const { name } = await lib.createBackup({ includeDrafts: true })
  const { chapter } = await lib.restoreBackupChapter(name, { bookId: b, bookIndex: 1, chapterIndex: 1 })
  const [mapped] = (await lib.readDraftReviews(b, chapter.id)).drafts
  expect(mapped).toMatchObject({ revisionScope: 'local', evidence })
  await lib.applyDraft(b, mapped!.id, chapter.id, chapter.revision, draft.content)
  await lib.applyDraft(b, draft.id, c, 2, draft.content)
  await expect(lib.applyDraft(b, draft.id, c, 2, draft.content)).rejects.toMatchObject({ code: 'DRAFT_NOT_PROPOSED' })
})

it('matches a legacy current-text citation to its own revision record, never another chapter at the same number', async () => {
  const { lib, b, c, draft, path } = await setup('北海')
  await writeFile(path, JSON.stringify({ ...draft, evidence: cited(draft, 'other') }))
  await readOnly(lib, b, c)
  await writeFile(path, JSON.stringify({ ...draft, evidence: cited(draft, c) }))
  const { chapter } = await lib.applyDraft(b, draft.id, c, 2, draft.content)
  expect(chapter.revision).toBe(3)
})

it.each(['applyDraft', 'discardDraft'] as const)('requires a new review when text changes but the base is intact for %s', async (action) => {
  const { lib, b, c, draft, path } = await setup()
  const stored = JSON.parse(await readFile(path, 'utf8')) as Draft & BackupDraft
  expect(stored).toMatchObject({ baseChapterId: c, baseContentHash: hash('') })
  const content = '手动核对过的新候选'
  await writeFile(path, JSON.stringify({ ...stored, content }))
  await expect(lib[action](b, draft.id, c, 1, draft.content)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  const [review] = (await lib.readDraftReviews(b, c)).drafts
  expect(review?.content).toBe(content)
  const result = await lib[action](b, draft.id, c, 1, content)
  expect('draft' in result ? result.draft.status : result.status).toBe(action === 'applyDraft' ? 'applied' : 'discarded')
})
