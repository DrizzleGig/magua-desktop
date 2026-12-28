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

it('keeps old chapter replies and sends proofs only after a confirmed large author write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'receipt-'))
  const ctx = new Context()
  try {
    const service = new NovelService()
    const controller = new NovelController(ctx)
    ctx.provide('novel', service)
    await service.open(root)
    expect(controller.status().chapterReceipt).toBe('utf16le-v1')
    const { id: book } = await service.createBook({ title: '合成稿' })
    const { id } = await service.createChapter(book, { title: '首章' })
    const content = '风'.repeat(131071) + '🌊\udc00' + '灯'.repeat(900000)
    const original = await controller.writeChapter(book, id, { content, baseRevision: 1, source: 'author' })
    expect('content' in original && original.content === content).toBe(true)
    const input = { content: content + '尾', baseRevision: 2, source: 'author', receipt: 'utf16le-v1' } as const
    const saved = await controller.writeChapter(book, id, input)
    expect('content' in saved).toBe(false)
    expect(JSON.stringify(saved).length).toBeLessThan(1500)
    expect(saved).toMatchObject({ chapter: { bookId: book, id, revision: 3 }, size: input.content.length })
    expect((await service.readChapter(book, id)).content === input.content).toBe(true)
    await expect(controller.writeChapter(book, id, input)).rejects.toThrow()
    if ('content' in saved) throw Error('expected proof')
    expect(controller.status().chapterPages).toBe('v1')
    const page = await controller.readChapterPage(book, id, 3, 0)
    expect(page.text === input.content.slice(0, page.end)).toBe(true)
    const delta = { baseRevision: 3, size: saved.size, blocks: saved.blocks, changes: [{ start: 1, end: 2, text: '舟' }] }
    expect(JSON.stringify(delta).length).toBeLessThan(1024)
    const reply = await controller.writeChapterEdit(book, id, delta)
    expect(reply).toMatchObject({ chapter: { revision: 4 }, size: saved.size })
    await expect(controller.writeChapterEdit(book, id, delta)).rejects.toThrow()
    await expect(controller.readChapterPage(book, id, 3, 0)).rejects.toThrow()
    expect((await service.readChapter(book, id)).content === '风舟' + input.content.slice(2)).toBe(true)
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
}, 60000)

it('checks a compact decision against stored draft content and returns no prose for either decision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'proof-'))
  const ctx = new Context()
  try {
    const service = new NovelService()
    const controller = new NovelController(ctx)
    ctx.provide('novel', service)
    await service.open(root)
    expect(controller.status().pageWriter).toBe('v1')
    const { id: book } = await service.createBook({ title: '复核' })
    const { id } = await service.createChapter(book, { title: '开篇' })
    expect(await controller.hasChapterDrafts(book, id)).toBe(false)
    const content = '风'.repeat(131071) + '🌊\udc00' + '灯'.repeat(1000000)
    const saved = await controller.writeChapter(book, id, { content, baseRevision: 1, source: 'author', receipt: 'utf16le-v1' })
    if ('content' in saved) throw Error('expected receipt')
    const page = await controller.inspectPage(book, id, 2, 0, 0)
    const result = await controller.writeChapterPage(book, id, { ...page, baseRevision: 2, text: '修改' + page.text })
    expect('content' in result.chapter).toBe(false)
    expect(result.chapter.revision).toBe(3)
    const add = () => service.proposeDraft(book, id, { content, baseRevision: 3 })
    const a = await add()
    const b = await add()
    expect(await controller.hasChapterDrafts(book, id)).toBe(true)
    const index = await controller.proposalIndex(book, id, 3)
    expect(index).toHaveLength(2)
    expect(JSON.stringify(index).length).toBeLessThan(1024)
    const header = index.find(item => item.id === a.id)!
    const first = await controller.readProposalPage(book, id, a.id, 3, 3, header.tag)
    const second = await controller.readProposalPage(book, id, a.id, 3, 4, header.tag)
    expect(first.end).toBe(second.start)
    expect(first.text + second.text === content.slice(first.start, second.end)).toBe(true)
    expect(first.text.endsWith('\ud83c')).toBe(false)
    await expect(controller.readProposalPage(book, id, a.id, 3, 0, 'bad')).rejects.toThrow()
    await expect(controller.readProposalPage(book, id, a.id, 3, 99, header.tag)).rejects.toThrow()
    const proof = { blocks: saved.blocks, size: saved.size }
    await expect(controller.decideDraftProof(book, a.id, id, 3, 'apply', { ...proof, blocks: [...saved.blocks.slice(1), 'bad'] })).rejects.toThrow()
    expect((await service.readChapter(book, id)).revision).toBe(3)
    const dropped = await controller.decideDraftProof(book, b.id, id, 3, 'discard', proof)
    expect(dropped.draft.status).toBe('discarded')
    const applied = await controller.decideDraftProof(book, a.id, id, 3, 'apply', proof)
    expect(applied.chapter?.revision).toBe(4)
    await expect(controller.readProposalPage(book, id, a.id, 3, 0, header.tag)).rejects.toThrow()
    expect(applied.draft.status).toBe('applied')
    expect(JSON.stringify([applied, dropped]).length).toBeLessThan(5000)
    expect((await service.readChapter(book, id)).content === content).toBe(true)
    await expect(controller.decideDraftProof(book, a.id, id, 3, 'apply', proof)).rejects.toThrow()
  } finally {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
}, 90000)
