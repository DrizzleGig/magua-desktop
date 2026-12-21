import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-backup-incremental-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function makeTarget(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'magua-backup-incremental-target-'))
  roots.push(parent)
  return join(parent, 'library')
}

/** Keep file timestamps strictly after the previous backup. */
async function settle(): Promise<void> {
  // NTFS file times can advance on the Windows system clock's ~15ms tick.
  await new Promise(resolve => setTimeout(resolve, 30))
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('incremental backup', () => {
  it('falls back to a full backup when no previous backup exists', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '甲' })
    await library.createChapter(first.id, { title: '第一章' })
    const second = await library.createBook({ title: '乙' })
    await library.createChapter(second.id, { title: '第一章' })

    const info = await library.createBackup({ incremental: true })

    expect(info.books).toBe(2)
    expect(info.skippedBooks).toBe(0)
    expect((await library.listBackupContents(info.name)).map(item => item.title).sort()).toEqual(['甲', '乙'].sort())
  })

  it('backs up only changed books and keeps each changed book complete', async () => {
    const library = await makeLibrary()
    const changed = await library.createBook({ title: '改动书' })
    const first = await library.createChapter(changed.id, { title: '第一章' })
    await library.createChapter(changed.id, { title: '第二章' })
    const stable = await library.createBook({ title: '稳定书' })
    await library.createChapter(stable.id, { title: '第一章' })
    await library.writeChapter(changed.id, first.id, { content: '旧。', baseRevision: 1, source: 'author' })
    await library.createBackup({})
    await settle()
    await library.writeChapter(changed.id, first.id, { content: '新。', baseRevision: 2, source: 'author' })

    const delta = await library.createBackup({ incremental: true })

    expect(delta.books).toBe(1)
    expect(delta.skippedBooks).toBe(1)
    expect((await library.listBackupContents(delta.name)).map(item => item.title)).toEqual(['改动书'])
    expect((await library.listBackupChapters(delta.name, 1)).map(item => item.title)).toEqual(['第一章', '第二章'])

    const restored = await library.restoreBackup(delta.name, await makeTarget())
    expect(restored.books).toBe(1)
    expect(restored.chapters).toBe(2)
  })

  it('writes an empty backup when nothing changed', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '安静书' })
    await library.createChapter(book.id, { title: '第一章' })
    await library.createBackup({})
    await settle()

    const delta = await library.createBackup({ incremental: true })

    expect(delta.books).toBe(0)
    expect(delta.skippedBooks).toBe(1)
    expect(await library.listBackupContents(delta.name)).toEqual([])
    const restored = await library.restoreBackup(delta.name, await makeTarget())
    expect(restored.books).toBe(0)
    expect(restored.chapters).toBe(0)
  })
})
