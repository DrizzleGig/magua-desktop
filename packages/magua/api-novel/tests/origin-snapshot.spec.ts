/** The read-only origin snapshot Remote forwards to the Host service and maps errors. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NovelError, NovelNotFoundError } from '@magua/novel-core'
import { NovelService } from '@magua/novel-host'
import { NovelController } from '../src/index.ts'
import type { OriginSnapshot } from '../src/types.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function createController(service: object): NovelController {
  const ctx = new Context()
  ctx.provide('novel', service)
  return new NovelController(ctx)
}

const SNAPSHOT: OriginSnapshot = {
  version: 1,
  sourceName: '斗罗大陆.txt',
  sourceHash: 'a'.repeat(64),
  capturedAt: '2026-12-16T10:00:00.000Z',
  chars: 4,
  textHash: 'b'.repeat(64),
  text: '原文正文',
}

describe('NovelController origin snapshot Remote method', () => {
  it('forwards getOriginSnapshot without changing the result', async () => {
    const getOriginSnapshot = vi.fn(async (bookId: string): Promise<OriginSnapshot | null> => (
      bookId === 'book-without-snapshot' ? null : SNAPSHOT
    ))
    const controller = createController({ getOriginSnapshot })

    expect(await controller.getOriginSnapshot('book-1')).toBe(SNAPSHOT)
    expect(getOriginSnapshot).toHaveBeenCalledWith('book-1')

    expect(await controller.getOriginSnapshot('book-without-snapshot')).toBeNull()
  })

  it('maps missing books, corrupt snapshots, and unknown failures to stable Remote errors', async () => {
    const controller = createController({
      getOriginSnapshot: vi.fn()
        .mockRejectedValueOnce(new NovelNotFoundError('BOOK_NOT_FOUND', 'Book missing does not exist'))
        .mockRejectedValueOnce(new NovelError('INVALID_INPUT', '原文来源快照已损坏'))
        .mockRejectedValueOnce(new Error('disk offline')),
    })

    await expect(controller.getOriginSnapshot('missing')).rejects.toMatchObject({
      isDSHRemoteError: true,
      code: 'novel/rejected',
      message: 'Book missing does not exist',
      details: { code: 'BOOK_NOT_FOUND' },
    })
    await expect(controller.getOriginSnapshot('book-1')).rejects.toMatchObject({
      isDSHRemoteError: true,
      code: 'novel/rejected',
      message: '原文来源快照已损坏',
      details: { code: 'INVALID_INPUT' },
    })
    await expect(controller.getOriginSnapshot('book-1')).rejects.toMatchObject({
      isDSHRemoteError: true,
      code: 'gateway/internal',
      message: 'disk offline',
    })
  })

  it('reads the snapshot captured by a real import and rejects a corrupt file without writing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-api-origin-snapshot-'))
    roots.push(root)
    const service = new NovelService()
    await service.open(root)
    const controller = createController(service)
    const source = join(root, '斗罗大陆.txt')
    await writeFile(source, '斗罗大陆\n第1章 开始\n正文第一句。\n', 'utf8')
    const preview = await service.previewTextBook(source)
    const imported = await service.importTextBook({ path: source, sourceHash: preview.sourceHash })

    const snapshot = await controller.getOriginSnapshot(imported.book.id)
    expect(snapshot).toMatchObject({
      version: 1,
      sourceName: '斗罗大陆.txt',
      sourceHash: preview.sourceHash,
      text: '斗罗大陆\n第1章 开始\n正文第一句。\n',
    })
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot)
    const handMade = await controller.createBook({ title: '手写书' })
    expect(await controller.getOriginSnapshot(handMade.id)).toBeNull()
    expect(await controller.getOriginSnapshot(imported.book.id)).toEqual(snapshot)

    const file = join(root, 'books', imported.book.id, 'origin-snapshot.json')
    const original = await readFile(file, 'utf8')
    const altered = JSON.stringify({ ...JSON.parse(original) as OriginSnapshot, text: '被篡改的原文。' })
    await writeFile(file, altered, 'utf8')
    await expect(controller.getOriginSnapshot(imported.book.id)).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
    })
    expect(await readFile(file, 'utf8')).toBe(altered)

    await expect(controller.getOriginSnapshot('missing-book')).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'BOOK_NOT_FOUND' },
    })
    await expect(controller.getOriginSnapshot('../escape')).rejects.toMatchObject({
      code: 'novel/rejected', details: { code: 'INVALID_INPUT' },
    })
  })
})
