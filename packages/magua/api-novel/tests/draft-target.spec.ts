/* Draft decisions pass through the controller, real Host service and a reopened library. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { NovelLibrary } from '@magua/novel-core'
import { NovelService } from '@magua/novel-host'
import { afterEach, expect, it } from 'vitest'
import { NovelController } from '../src/index.ts'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function sample() {
  const root = await mkdtemp(join(tmpdir(), 'magua-review-'))
  roots.push(root)
  const service = new NovelService()
  await service.open(root)
  const ctx = new Context()
  ctx.provide('novel', service)
  const api = new NovelController(ctx)
  const book = await service.createBook({ title: '长夜' })
  const other = await service.createBook({ title: '长夜' })
  const a = await service.createChapter(book.id, { title: '序' })
  const b = await service.createChapter(book.id, { title: '序' })
  const content = '雪'.repeat(601) + '唯一尾标'
  const draft = await service.proposeDraft(book.id, a.id, { baseRevision: a.revision, content })
  return { api, service, root, book, other, a, b, draft }
}

it.each(['applyDraft', 'discardDraft'] as const)('rejects missing and mismatched targets for %s', async action => {
  const { api, service, root, book, other, a, b, draft } = await sample()
  const library = await NovelLibrary.open(root)
  for (const args of [
    [book.id, draft.id, b.id, a.revision, draft.content],
    [book.id, draft.id, a.id, a.revision],
    [book.id, draft.id, a.id, a.revision, draft.content.slice(0, 600)],
    [book.id, draft.id, a.id, a.revision, draft.content + ' '],
    [book.id, draft.id],
    [book.id, draft.id, a.id],
    [book.id, draft.id, a.id, a.revision + 1, draft.content],
    [book.id, draft.id, '', a.revision, draft.content],
    [other.id, draft.id, a.id, a.revision, draft.content],
  ]) {
    await expect(Reflect.apply(api[action], api, args)).rejects.toMatchObject({ code: 'novel/rejected' })
    for (const owner of [service, library]) {
      await expect(Reflect.apply(owner[action], owner, args)).rejects.toThrow()
    }
  }
  const reopened = await NovelLibrary.open(root)
  for (const chapter of [a, b]) {
    expect(await reopened.readChapter(book.id, chapter.id)).toEqual(chapter)
    expect(await reopened.listRevisions(book.id, chapter.id)).toEqual([])
  }
  expect(await reopened.listDrafts(book.id, a.id)).toEqual([draft])
})

it('serializes competing decisions and recovers the empty original from history', async () => {
  const { api, root, book, a, b, draft } = await sample()
  const target = [book.id, draft.id, a.id, a.revision, draft.content] as const
  const results = await Promise.allSettled([api.applyDraft(...target), api.applyDraft(...target), api.discardDraft(...target)])
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected', 'rejected'])
  let reopened = await NovelLibrary.open(root)
  expect(await reopened.readChapter(book.id, a.id)).toMatchObject({ content: draft.content, revision: 2 })
  expect(await reopened.listRevisions(book.id, a.id)).toHaveLength(1)
  expect(await reopened.listDrafts(book.id, a.id)).toMatchObject([{ status: 'applied', appliedRevision: 2 }])
  expect(await reopened.readChapter(book.id, b.id)).toEqual(b)
  await api.undoAgentChange(book.id, a.id, 2)
  reopened = await NovelLibrary.open(root)
  expect(await reopened.readChapter(book.id, a.id)).toMatchObject({ content: '', revision: 3 })
  expect(await reopened.listRevisions(book.id, a.id)).toHaveLength(2)
})

it('keeps both versions on conflict and discards only the reviewed stale draft', async () => {
  const { api, root, book, a, draft } = await sample()
  const target = [book.id, draft.id, a.id, a.revision, draft.content] as const
  const saved = await api.writeChapter(book.id, a.id, { content: '手稿', baseRevision: 1, source: 'author' })
  await expect(api.applyDraft(...target)).rejects.toMatchObject({ code: 'novel/conflict' })
  expect(await api.listDrafts(book.id, a.id)).toEqual([draft])
  expect((await api.discardDraft(...target)).status).toBe('discarded')
  await expect(api.discardDraft(...target)).rejects.toMatchObject({ code: 'novel/rejected' })
  const reopened = await NovelLibrary.open(root)
  expect(await reopened.readChapter(book.id, a.id)).toEqual(saved)
  expect(await reopened.listRevisions(book.id, a.id)).toHaveLength(1)
  expect(await reopened.listDrafts(book.id, a.id)).toMatchObject([{ status: 'discarded', content: draft.content }])
})

it('accepts a legacy record without evidence after explicit review and rejects a swapped draft file', async () => {
  const { api, root, book, a, draft } = await sample()
  const legacy = { ...draft, id: 'legacy' }
  const path = join(root, 'books', book.id, 'drafts', 'legacy.json')
  await writeFile(path, JSON.stringify(legacy))
  expect((await api.listDrafts(book.id, a.id)).find(row => row.id === 'legacy')).toEqual(legacy)
  await writeFile(path, JSON.stringify(draft))
  await expect(api.applyDraft(book.id, 'legacy', a.id, 1, legacy.content)).rejects.toMatchObject({ code: 'novel/rejected' })
  await writeFile(path, JSON.stringify(legacy))
  const result = await api.applyDraft(book.id, 'legacy', a.id, 1, legacy.content)
  expect(result.draft).toEqual({ ...legacy, status: 'applied', appliedRevision: 2 })
  expect((await (await NovelLibrary.open(root)).readChapter(book.id, a.id)).content).toBe(draft.content)
})

it.each(['applyDraft', 'discardDraft'] as const)('rejects changed content under the same draft identity for %s', async action => {
  const { api, root, book, a, b, draft } = await sample()
  const [seen] = await api.listDrafts(book.id, a.id)
  expect(seen).toEqual(draft)
  const path = join(root, 'books', book.id, 'drafts', draft.id + '.json')
  const changed = { ...draft, content: '雪'.repeat(601) + '另一个尾标' }
  await writeFile(path, JSON.stringify(changed))
  await expect(api[action](book.id, draft.id, a.id, a.revision, draft.content)).rejects.toMatchObject({ code: 'novel/rejected' })
  const reopened = await NovelLibrary.open(root)
  expect(await reopened.readChapter(book.id, a.id)).toEqual(a)
  expect(await reopened.readChapter(book.id, b.id)).toEqual(b)
  expect(await reopened.listRevisions(book.id, a.id)).toEqual([])
  expect(await reopened.listDrafts(book.id, a.id)).toEqual([changed])
  const reviewed = await api[action](book.id, draft.id, a.id, a.revision, changed.content)
  expect('draft' in reviewed ? reviewed.draft.status : reviewed.status).toBe(action === 'applyDraft' ? 'applied' : 'discarded')
})
