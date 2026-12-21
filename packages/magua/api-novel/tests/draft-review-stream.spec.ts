import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { NovelService } from '@magua/novel-host'
import { expect, it } from 'vitest'
import { NovelController } from '../src/index.ts'

it('signals only the watched manuscript, coalesces changes and stops on disconnect', async () => {
  const root = await mkdtemp(join(tmpdir(), 'review-'))
  const ctx = new Context()
  const stop = new AbortController()
  try {
    const service = new NovelService()
    const controller = new NovelController(ctx)
    ctx.provide('novel', service)
    await service.open(root)
    const book = await service.createBook({ title: '仅本书' })
    const chapter = await service.createChapter(book.id, { title: '目标' })
    const other = await service.createChapter(book.id, { title: '旁章' })
    const watch = () => controller.watchDraftReviews(book.id, chapter.id, stop.signal)[Symbol.asyncIterator]()
    const first = watch()
    const second = watch()
    const expectSignal = async () => {
      for (const iterator of [first, second]) expect(await iterator.next()).toMatchObject({ done: false, value: true })
    }
    await expectSignal()
    const draft = await service.proposeDraft(book.id, chapter.id, { content: '候选', baseRevision: 1 })
    await service.renameChapter(book.id, chapter.id, '新章名')
    await expectSignal()
    expect((await controller.readDraftReviews(book.id, chapter.id)).drafts).toEqual([draft])
    await controller.deleteChapter(book.id, chapter.id)
    await expectSignal()
    await expect(controller.readDraftReviews(book.id, chapter.id)).rejects.toThrow()
    await service.restoreChapterTrash(book.id)
    await expectSignal()
    await service.discardDraft(book.id, draft.id, chapter.id, 1, draft.content)
    await expectSignal()
    await service.proposeDraft(book.id, other.id, { content: '旁章候选', baseRevision: 1 })
    const pending = [first.next(), second.next()]
    await new Promise<void>(resolve => setImmediate(resolve))
    stop.abort()
    for (const result of pending) expect((await result).done).toBe(true)
  } finally {
    stop.abort()
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
