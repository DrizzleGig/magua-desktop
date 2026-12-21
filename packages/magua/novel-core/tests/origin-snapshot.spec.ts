import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decodeNovelText, hashContent, NovelLibrary, parseNovelText } from '../src/index.ts'
import type { ImportTextBookInput, OriginSnapshot } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-origin-snapshot-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

async function makeTargetRoot(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'magua-origin-restore-'))
  roots.push(parent)
  return join(parent, 'library')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

const SOURCE_TEXT = '斗罗大陆\r\n作者：唐家三少\r\n\r\n第1章 开始\r\n正文第一句。\r\n第二句。\r\n'
const SOURCE_BYTES = Buffer.from(SOURCE_TEXT, 'utf8')
const SOURCE_HASH = createHash('sha256').update(SOURCE_BYTES).digest('hex')
const DECODED = decodeNovelText(new Uint8Array(SOURCE_BYTES)).text
const SOURCE_NAME = '斗罗大陆.txt'

function baseInput(): ImportTextBookInput {
  return {
    ...parseNovelText(DECODED, SOURCE_NAME),
    sourceHash: SOURCE_HASH,
    sourceName: SOURCE_NAME,
    sourceText: DECODED,
  }
}

function snapshotPath(library: NovelLibrary, bookId: string): string {
  return join(library.root, 'books', bookId, 'origin-snapshot.json')
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value }
  delete copy[key]
  return copy
}

describe('NovelLibrary origin snapshot', () => {
  it('captures decoded text, source name, and source-byte hash in the import transaction', async () => {
    const library = await makeLibrary()
    const book = await library.importTextBook(baseInput())
    const snapshot = await library.getOriginSnapshot(book.id)
    expect(snapshot).not.toBeNull()
    const value = snapshot as OriginSnapshot
    expect(value.version).toBe(1)
    expect(value.sourceName).toBe(SOURCE_NAME)
    expect(value.sourceHash).toBe(SOURCE_HASH)
    expect(value.text).toBe(DECODED)
    expect(value.text).not.toContain('\r')
    expect(value.chars).toBe([...DECODED.replace(/\s/gu, '')].length)
    expect(value.textHash).toBe(hashContent(DECODED))
    expect(value.textHash).not.toBe(value.sourceHash)
    expect(new Date(value.capturedAt).toISOString()).toBe(value.capturedAt)
    expect(book.sourceHash).toBe(SOURCE_HASH)
    expect(book.sourceName).toBe(SOURCE_NAME)
    expect(JSON.parse(await readFile(snapshotPath(library, book.id), 'utf8'))).toEqual(value)
    expect(await readdir(join(library.root, '.imports'))).toEqual([])
  })

  it('returns null for books imported without source text and for hand-created books', async () => {
    const library = await makeLibrary()
    const legacy = await library.importTextBook(without(baseInput(), 'sourceText'))
    expect(await library.getOriginSnapshot(legacy.id)).toBeNull()
    expect(existsSync(snapshotPath(library, legacy.id))).toBe(false)
    const created = await library.createBook({ title: '手写书' })
    expect(await library.getOriginSnapshot(created.id)).toBeNull()
  })

  it('stays unchanged across repeated reads, chapter writes, and re-imports', async () => {
    const library = await makeLibrary()
    const book = await library.importTextBook(baseInput())
    const before = await readFile(snapshotPath(library, book.id), 'utf8')
    const chapters = await library.listChapters(book.id)
    const first = chapters[0]
    expect(first).toBeDefined()
    await library.writeChapter(book.id, first!.id, {
      content: '改写后的分支正文。',
      baseRevision: first!.revision,
      source: 'author',
    })
    const copy = await library.importTextBook(baseInput())
    expect(copy.id).not.toBe(book.id)
    expect(await readFile(snapshotPath(library, book.id), 'utf8')).toBe(before)
    expect(await library.getOriginSnapshot(book.id)).toEqual(JSON.parse(before))
    const copied = await library.getOriginSnapshot(copy.id)
    expect(copied?.text).toBe(DECODED)
    expect(copied?.sourceHash).toBe(SOURCE_HASH)
    expect(copied?.sourceName).toBe(SOURCE_NAME)
  })

  it('rejects corrupt, altered, foreign, and wrong-version snapshots with INVALID_INPUT', async () => {
    const library = await makeLibrary()
    const book = await library.importTextBook(baseInput())
    const path = snapshotPath(library, book.id)
    const original = JSON.parse(await readFile(path, 'utf8')) as OriginSnapshot
    const cases: Array<[string, string]> = [
      ['not json', '{'],
      ['wrong version', JSON.stringify({ ...original, version: 2 })],
      ['tampered text', JSON.stringify({ ...original, text: `${original.text}篡改` })],
      ['wrong chars', JSON.stringify({ ...original, chars: original.chars + 1 })],
      ['wrong source hash', JSON.stringify({ ...original, sourceHash: 'f'.repeat(64) })],
      ['wrong source name', JSON.stringify({ ...original, sourceName: '别的书.txt' })],
      ['missing text field', JSON.stringify(without(original, 'text'))],
      ['extra field', JSON.stringify({ ...original, editable: true })],
      ['empty text', JSON.stringify({ ...original, text: '', chars: 0, textHash: hashContent('') })],
      ['non-canonical capturedAt', JSON.stringify({ ...original, capturedAt: '2026-01-01' })],
    ]
    for (const [label, raw] of cases) {
      await writeFile(path, raw, 'utf8')
      await expect(library.getOriginSnapshot(book.id), label).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }
    await writeFile(path, JSON.stringify(original), 'utf8')
    expect(await library.getOriginSnapshot(book.id)).toEqual(original)

    const bookFile = join(library.root, 'books', book.id, 'book.json')
    const storedBook = JSON.parse(await readFile(bookFile, 'utf8')) as Record<string, unknown>
    await writeFile(bookFile, JSON.stringify({ ...storedBook, sourceName: '其他.txt' }), 'utf8')
    await expect(library.getOriginSnapshot(book.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await writeFile(bookFile, JSON.stringify(without(storedBook, 'sourceHash')), 'utf8')
    await expect(library.getOriginSnapshot(book.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await writeFile(bookFile, JSON.stringify(storedBook), 'utf8')
    expect(await library.getOriginSnapshot(book.id)).toEqual(original)

    const handMade = await library.createBook({ title: '没有来源的书' })
    await writeFile(snapshotPath(library, handMade.id), JSON.stringify(original), 'utf8')
    await expect(library.getOriginSnapshot(handMade.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })

    await expect(library.getOriginSnapshot('missing-book')).rejects.toMatchObject({ code: 'BOOK_NOT_FOUND' })
    await expect(library.getOriginSnapshot('../escape')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('requires valid provenance and non-empty, bounded text to capture a snapshot', async () => {
    const library = await makeLibrary()
    const base = baseInput()
    const tooLong = 'a'.repeat(64 * 1024 * 1024 + 1)
    const bad: Array<[string, ImportTextBookInput]> = [
      ['missing hash', without(base, 'sourceHash')],
      ['malformed hash', { ...base, sourceHash: 'not-sha256' }],
      ['uppercase hash', { ...base, sourceHash: SOURCE_HASH.toUpperCase() }],
      ['missing name', without(base, 'sourceName')],
      ['blank name', { ...base, sourceName: '   ' }],
      ['empty text', { ...base, sourceText: '' }],
      ['oversized text', { ...base, sourceText: tooLong }],
    ]
    for (const [label, input] of bad) {
      await expect(library.importTextBook(input), label).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }
    expect(await library.listBooks()).toEqual([])
    expect(await readdir(join(library.root, 'books'))).toEqual([])
    expect(await readdir(join(library.root, '.imports')).catch(() => [])).toEqual([])
  })

  it('preserves the snapshot through backup and restore and still accepts old backups', async () => {
    const library = await makeLibrary()
    const book = await library.importTextBook(baseInput())
    const before = await library.getOriginSnapshot(book.id)
    const backup = await library.createBackup({})
    const rawBackup = JSON.parse(
      await readFile(join(library.root, 'backups', backup.name), 'utf8'),
    ) as { books: Array<{ originSnapshot?: OriginSnapshot }> }
    expect(rawBackup.books[0]?.originSnapshot).toEqual(before)

    const target = await makeTargetRoot()
    const restored = await library.restoreBackup(backup.name, target)
    expect(restored.books).toBe(1)
    const reopened = await NovelLibrary.open(target)
    const [restoredBook] = await reopened.listBooks()
    expect(restoredBook?.sourceHash).toBe(SOURCE_HASH)
    expect(restoredBook?.sourceName).toBe(SOURCE_NAME)
    expect(await reopened.getOriginSnapshot(restoredBook!.id)).toEqual(before)

    const legacyLibrary = await makeLibrary()
    await mkdir(join(legacyLibrary.root, 'backups'), { recursive: true })
    const legacyName = 'backup-20200101-000000.json'
    await writeFile(join(legacyLibrary.root, 'backups', legacyName), JSON.stringify({
      schemaVersion: 1,
      createdAt: '2020-01-01T00:00:00.000Z',
      books: [{
        title: '旧备份书',
        author: '',
        description: '',
        status: 'writing',
        chapters: [{ title: '第一章', content: '旧正文。' }],
      }],
      materials: [],
    }), 'utf8')
    const legacyTarget = await makeTargetRoot()
    await legacyLibrary.restoreBackup(legacyName, legacyTarget)
    const restoredLegacy = await NovelLibrary.open(legacyTarget)
    const [legacyBook] = await restoredLegacy.listBooks()
    expect(await restoredLegacy.getOriginSnapshot(legacyBook!.id)).toBeNull()
  })

  it('rejects a backup whose origin snapshot was altered before restoring', async () => {
    const library = await makeLibrary()
    await library.importTextBook(baseInput())
    const backup = await library.createBackup({})
    const file = join(library.root, 'backups', backup.name)
    const raw = JSON.parse(await readFile(file, 'utf8')) as {
      books: Array<{ originSnapshot?: OriginSnapshot }>
    }
    const original = raw.books[0]?.originSnapshot
    expect(original).toBeDefined()
    const alteredName = 'backup-20200102-000000.json'
    await writeFile(join(library.root, 'backups', alteredName), JSON.stringify({
      ...raw,
      books: [{ ...raw.books[0], originSnapshot: { ...original!, text: '被篡改的原文。' } }],
    }), 'utf8')
    const target = await makeTargetRoot()
    await expect(library.restoreBackup(alteredName, target)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(existsSync(target)).toBe(false)
  })
})
