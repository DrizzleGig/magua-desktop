import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { countWords, hashContent } from '../src/store.ts'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const fault = vi.hoisted(() => ({ root: '', renameFull: false, keepJournal: false, noReplace: false, proposalReads: 0, blockReads: 0, blockFull: false, busy: 0, renames: 0, noSpace: false, cut: 0, reads: 0 }))
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  const full = () => Object.assign(new Error('no space'), { code: 'ENOSPC' })
  return {
    ...fs,
    async readFile(path: string, options: 'utf8') {
      if (typeof path === 'string' && path.startsWith(fault.root) && path.includes(join('books', '')) &&
          path.includes('chapters') && path.endsWith('.json')) fault.reads++
      if (typeof path === 'string' && path.startsWith(fault.root) && path.includes('blocks') &&
          /\.[ab]$/.test(path)) fault.blockReads++
      if (typeof path === 'string' && path.startsWith(fault.root) && path.includes('drafts') && path.endsWith('.json')) fault.proposalReads++
      return fs.readFile(path, options)
    },
    async open(path: string, flags: string) {
      if (fault.noReplace && path.startsWith(fault.root) && flags === 'wx') throw full()
      const handle = await fs.open(path, flags)
      if (path.startsWith(fault.root) && ((fault.noSpace && path.includes('.commit.json.')) ||
          (fault.blockFull && path.includes('.b.') && path.includes('blocks')))) {
        const write = handle.writeFile.bind(handle)
        handle.writeFile = async () => {
          await write('incomplete')
          throw full()
        }
      }
      return handle
    },
    async rm(path: string, options: { force: boolean }) {
      if (fault.keepJournal && typeof path === 'string' && path.startsWith(fault.root) && path.endsWith('.commit.json')) throw full()
      return fs.rm(path, options)
    },
    async rename(from: string, to: string) {
      if (fault.renameFull && to.startsWith(fault.root) && to.endsWith('.commit.json')) throw full()
      if (to.startsWith(fault.root) && to.endsWith('.commit.json')) {
        fault.renames++
        if (fault.busy > 0) {
          fault.busy--
          throw Object.assign(new Error('busy'), { code: 'EBUSY' })
        }
      }
      return fs.rename(from, to)
    },
    async appendFile(path: string, value: string | Buffer, options: { flush: boolean }) {
      if (fault.cut && path.startsWith(fault.root)) {
        if (fault.cut > 0) {
          await fs.appendFile(path, Buffer.from(value).subarray(0, fault.cut), options)
          fault.cut = -1
        }
        throw full()
      }
      return fs.appendFile(path, value, options)
    },
  }
})

async function setup() {
  const root = fault.root = await mkdtemp(join(tmpdir(), 'novel-atomic-'))
  const library = await NovelLibrary.open(root)
  const book = await library.createBook({ title: '渡口' })
  const chapter = await library.createChapter(book.id, { title: '归舟' })
  const dir = join(root, 'books', book.id)
  const put = () => library.writeChapter(book.id, chapter.id, {
    content: '江流入海🌊', baseRevision: 1, source: 'author',
  })
  const file = join(dir, 'revisions', chapter.id + '.jsonl')
  return { library, book, chapter, root, dir, file, put }
}

afterEach(async () => {
  if (fault.root) await rm(fault.root, { recursive: true, force: true })
  Object.assign(fault, { root: '', renameFull: false, keepJournal: false, noReplace: false, proposalReads: 0, blockReads: 0, blockFull: false, busy: 0, renames: 0, noSpace: false, cut: 0 })
})

it('retries only transient Windows rename failures under the original commit', async () => {
  const { library, book, chapter, put } = await setup()
  fault.busy = 2
  if (process.platform !== 'win32') {
    await expect(put()).rejects.toMatchObject({ code: 'EBUSY' })
    expect(fault.renames).toBe(1)
    return
  }
  await put()
  expect(fault.renames).toBe(3)
  expect((await library.listRevisions(book.id, chapter.id)).filter(r => r.revision === 2)).toHaveLength(1)
})

it('leaves the committed chapter intact on a short journal write and allows retry', async () => {
  const { dir, put, chapter } = await setup()
  const path = join(dir, 'chapters', chapter.id + '.json')
  const before = await readFile(path)
  fault.noSpace = true
  await expect(put()).rejects.toMatchObject({ code: 'ENOSPC' })
  expect(fault.renames).toBe(0)
  expect(await readFile(path)).toEqual(before)
  expect((await readdir(dir)).filter(p => p.startsWith('.commit.json'))).toEqual([])
  fault.noSpace = false
  await put()
  expect(JSON.parse(await readFile(path, 'utf8')).content).toBe('江流入海🌊')
})

it.each([false, true])('only finishes a matching partial revision on restart, divergent=%s', async divergent => {
  const { dir, put, file, root, book, chapter } = await setup()
  fault.cut = 37
  await expect(put()).rejects.toMatchObject({ code: 'ENOSPC' })
  fault.cut = 0
  const journal = join(dir, '.commit.json')
  const pending = await readFile(journal)
  const partial = await readFile(file)
  if (divergent) {
    const different = Buffer.concat([partial, Buffer.from('!')])
    await writeFile(file, different)
    await expect(NovelLibrary.open(root)).rejects.toBeTruthy()
    expect(await readFile(file)).toEqual(different)
    expect(await readFile(journal)).toEqual(pending)
    return
  }
  const reopened = await NovelLibrary.open(root)
  const chapterFile = join(dir, 'chapters', chapter.id + '.json')
  expect(JSON.parse(await readFile(chapterFile, 'utf8')).content).toBe('江流入海🌊')
  expect(await reopened.recover(book.id)).toBeUndefined()
  expect((await reopened.listRevisions(book.id, chapter.id)).filter(r => r.revision === 2)).toHaveLength(1)
  expect((await readFile(file)).subarray(0, partial.length)).toEqual(partial)
})

it('shares one short inspection across the chapter screen, never serving an old or mutable view', async () => {
  const { library, book, chapter, dir, put } = await setup()
  await put()
  const b = book.id
  const c = chapter.id
  const file = join(dir, 'chapters', c + '.json')
  fault.reads = 0
  const [left, right] = await Promise.all([library.readChapter(b, c), library.readChapter(b, c),
    library.undoInfo(b, c), library.redoInfo(b, c), library.listRevisions(b, c), library.getContextOverrides(b, c)])
  expect(left).not.toBe(right)
  Object.assign(left, { content: '污染' })
  expect(right.content).toBe('江流入海🌊')
  expect((await library.readChapter(b, c)).content).toBe('江流入海🌊')
  const reads = fault.reads
  const original = await readFile(file, 'utf8')
  const updated = original.replace('江流入海🌊', '星河入梦🌙')
  expect(updated).not.toBe(original)
  expect(Buffer.byteLength(updated)).toBe(Buffer.byteLength(original))
  await writeFile(file, updated)
  expect((await library.readChapter(b, c)).content).toBe('星河入梦🌙')
  await writeFile(file, '{')
  await expect(library.readChapter(b, c)).rejects.toThrow()
  await writeFile(file, original)
  expect((await library.readChapter(b, c)).content).toBe('江流入海🌊')
  await rm(file)
  await expect(library.readChapter(b, c)).rejects.toMatchObject({ code: 'CHAPTER_NOT_FOUND' })
  expect(reads).toBe(1)
})

it('keeps only a small journal when a middle edit is interrupted after publishing large prose', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const content = '舟😀\r\n'.repeat(90000)
  const next = content.slice(0, 200000) + '渡口🌙' + content.slice(200002)
  await library.writeChapter(book.id, chapter.id, { content, baseRevision: 1, source: 'author' })
  fault.cut = 17
  await expect(library.writeChapter(book.id, chapter.id, {
    content: next, baseRevision: 2, source: 'author',
  })).rejects.toThrow()
  const path = join(dir, '.commit.json')
  const raw = await readFile(path, 'utf8')
  expect(raw.length).toBeLessThan(8192)
  const journal = JSON.parse(raw)
  expect(journal.version).toBe(2)
  fault.cut = 0
  await writeFile(path, JSON.stringify({ ...journal, edit: { ...journal.edit, start: -1 } }))
  await expect(library.recover(book.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  await writeFile(path, raw)
  const reopened = await NovelLibrary.open(root)
  expect((await reopened.readChapter(book.id, chapter.id)).content === next).toBe(true)
  expect((await reopened.listRevisions(book.id, chapter.id)).filter(r => r.revision === 3)).toHaveLength(1)
  expect(await reopened.recover(book.id)).toBeUndefined()
  const saved = JSON.parse(await readFile(join(dir, 'snapshots', chapter.id, 'author-3.json'), 'utf8'))
  expect(saved.content === content).toBe(true)
})

const longText = Array.from({ length: 9 }, (_, i) => String.fromCharCode(0x4e00 + i).repeat(131072)).join('') + '🌊\r\n'
const insert = (text: string, at: number) => text.slice(0, at) + '潮落😀\r\n' + text.slice(at)

it('reuses durable chapter blocks across middle edits, backup, trash and undo', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  const one = insert(longText, 131071)
  const two = insert(one, 500001)
  await save(longText, 1)
  await save(one, 2)
  const head = join(dir, 'chapters', chapter.id + '.json')
  const history = join(dir, 'snapshots', chapter.id)
  const blocks = join(history, 'blocks')
  expect((await readFile(head)).length).toBeLessThan(8192)
  const before = await readdir(blocks)
  expect(before.length).toBeGreaterThan(8)
  await save(two, 3)
  const added = (await readdir(blocks)).filter(n => !before.includes(n))
  expect(added.length).toBeGreaterThan(0)
  expect(added.length).toBeLessThanOrEqual(6)
  expect((await readFile(join(history, 'author-4.json'))).length).toBeLessThan(8192)
  expect((await library.searchBook(book.id, '潮落😀')).total).toBe(2)
  expect(await readdir(dir)).not.toContain('.search-corpus.json')
  await library.renameChapter(book.id, chapter.id, '次日')
  expect((await readFile(head)).length).toBeLessThan(8192)
  const info = await library.createBackup({ includeHistory: true, includeSnapshots: true })
  const target = join(root, 'recovered')
  await library.restoreBackup(info.name, target)
  const restored = await NovelLibrary.open(target)
  const [copy] = await restored.listBooks()
  assert.ok(copy)
  const [item] = await restored.listChapters(copy.id)
  assert.ok(item)
  expect((await restored.readChapter(copy.id, item.id)).content === two).toBe(true)
  await restored.undoAuthorChange(copy.id, item.id, 4)
  expect((await restored.readChapter(copy.id, item.id)).content === one).toBe(true)
  await library.createChapter(book.id, { title: '后记' })
  await library.moveChapter(book.id, chapter.id, 1)
  await library.deleteChapter(book.id, chapter.id)
  expect((await library.readChapterTrash(book.id, chapter.id)).content === two).toBe(true)
  await library.restoreChapter(book.id, chapter.id)
  const reopened = await NovelLibrary.open(root)
  await reopened.undoAuthorChange(book.id, chapter.id, 4)
  expect((await reopened.readChapter(book.id, chapter.id)).content === one).toBe(true)
  await reopened.undoAuthorChange(book.id, chapter.id, 5)
  expect((await reopened.readChapter(book.id, chapter.id)).content === longText).toBe(true)
}, 60000)

it('checks both copies and refuses corrupt or redirected blocks without saving blank prose', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  const next = insert(longText, 131071)
  await save(longText, 1)
  await save(next, 2)
  const head = join(dir, 'chapters', chapter.id + '.json')
  const raw = await readFile(head, 'utf8')
  const doc = JSON.parse(raw)
  const pair = doc.content.pieces.at(-1)
  const path = join(dir, 'snapshots', chapter.id, 'blocks', pair.hash)
  const read = () => library.readChapter(book.id, chapter.id)
  await writeFile(path + '.a', 'broken')
  expect((await read()).content === next).toBe(true)
  await rm(path + '.b')
  await expect(read()).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  await expect(save('不应落盘', 3)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  expect((await readFile(head, 'utf8')) === raw).toBe(true)
  pair.hash = '../../outside'
  await writeFile(head, JSON.stringify(doc))
  await expect((await NovelLibrary.open(root)).readChapter(book.id, chapter.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
}, 30000)

it('retains the exact v3 journal on bad manifests and repairs only a matching revision tail', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  await save(longText, 1)
  const next = insert(longText, 520000)
  fault.cut = 23
  await expect(save(next, 2)).rejects.toThrow()
  fault.cut = 0
  const path = join(dir, '.commit.json')
  const raw = await readFile(path, 'utf8')
  expect(raw.length).toBeLessThan(8192)
  const pending = JSON.parse(raw)
  expect(pending.version).toBe(3)
  pending.chapter.content.pieces[0].size++
  await writeFile(path, JSON.stringify(pending))
  await expect(library.recover(book.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  await writeFile(path, raw)
  const reopened = await NovelLibrary.open(root)
  expect((await reopened.readChapter(book.id, chapter.id)).content === next).toBe(true)
  expect((await reopened.listRevisions(book.id, chapter.id)).filter(r => r.revision === 3)).toHaveLength(1)
  expect(await reopened.recover(book.id)).toBeUndefined()
}, 30000)

it('retries disk-full before switching formats and heals a damaged copy only on a later save', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  const next = insert(longText, 5)
  const last = insert(next, 50)
  await save(longText, 1)
  const head = join(dir, 'chapters', chapter.id + '.json')
  const raw = await readFile(head, 'utf8')
  fault.blockFull = true
  await expect(save(next, 2)).rejects.toMatchObject({ code: 'ENOSPC' })
  fault.blockFull = false
  expect(await readdir(dir)).not.toContain('.commit.json')
  expect((await readFile(head, 'utf8')) === raw).toBe(true)
  await save(next, 2)
  const pair = JSON.parse(await readFile(head, 'utf8')).content.pieces.at(-1)
  const path = join(dir, 'snapshots', chapter.id, 'blocks', pair.hash)
  const first = await readFile(path + '.a')
  await writeFile(path + '.a', 'broken')
  expect((await library.readChapter(book.id, chapter.id)).content === next).toBe(true)
  expect(await readFile(path + '.a', 'utf8')).toBe('broken')
  await save(last, 3)
  expect((await readFile(path + '.a')).equals(first)).toBe(true)
  await rm(path + '.b')
  const reopened = await NovelLibrary.open(root)
  expect((await reopened.readChapter(book.id, chapter.id)).content === last).toBe(true)
  await reopened.undoAuthorChange(book.id, chapter.id, 4)
  expect((await reopened.readChapter(book.id, chapter.id)).content === next).toBe(true)
}, 30000)

it('keeps the hot editing span small and portable without rewriting the rest of the chapter', async () => {
  const { library, dir, book, chapter, root } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  await save(longText, 1)
  const path = join(dir, 'chapters', chapter.id + '.json')
  let text = insert(longText, 505000)
  await save(text, 2)
  const versions = [text]
  type Entry = { size: number; hash: string }
  const layout = async (): Promise<Entry[]> => JSON.parse(await readFile(path, 'utf8')).content.pieces
  for (let i = 0; i < 7; i++) {
    const before = new Set((await layout()).map(part => part.hash))
    text = insert(text, 505000 + 7 * i)
    await save(text, 3 + i)
    const parts = await layout()
    const added = parts.filter(part => !before.has(part.hash))
    expect(added.reduce((n, part) => n + part.size, 0)).toBeLessThanOrEqual(24576)
    expect(parts.length).toBeLessThan(20)
    versions.push(text)
  }
  const fresh = await NovelLibrary.open(root)
  for (let i = 0; i < 7; i++) {
    await fresh.undoAuthorChange(book.id, chapter.id, 10 + i)
    expect((await fresh.readChapter(book.id, chapter.id)).content === versions[6 - i]).toBe(true)
  }
}, 60000)

it('previews and reclaims only abandoned blocks, refusing obsolete plans, interrupted or unreadable history', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  await save(longText, 1)
  const one = insert(longText, 503000)
  const two = insert(one, 503004)
  await save(one, 2)
  fault.noSpace = true
  await expect(save(insert(one, 20000), 3)).rejects.toMatchObject({ code: 'ENOSPC' })
  fault.noSpace = false
  const preview = () => library.chapterStoragePlan(book.id, chapter.id)
  const initial = await preview()
  expect(initial.unreferencedBytes).toBeGreaterThan(0)
  expect(initial.sharedBlocks).toBeGreaterThan(0)
  const directory = join(dir, 'snapshots', chapter.id)
  const blocks = join(directory, 'blocks')
  const names = async () => (await readdir(blocks)).sort()
  const original = await names()
  await writeFile(join(dir, '.commit.json'), '{}')
  await expect(library.reclaimChapterStorage(book.id, chapter.id, initial.token)).rejects.toThrow()
  expect(await names()).toEqual(original)
  await rm(join(dir, '.commit.json'))
  await save(two, 3)
  await expect(library.reclaimChapterStorage(book.id, chapter.id, initial.token)).rejects.toThrow()
  const current = await preview()
  const old = join(directory, 'author-3.json')
  const saved = await readFile(old)
  const before = await names()
  await writeFile(old, '{}')
  await expect(library.reclaimChapterStorage(book.id, chapter.id, current.token)).rejects.toThrow()
  expect(await names()).toEqual(before)
  await rm(old)
  await expect(preview()).rejects.toThrow()
  await writeFile(old, saved)
  await writeFile(join(blocks, 'unknown.a'), 'keep')
  const verified = await preview()
  expect(verified.unreferencedFiles).toBeGreaterThan(0)
  const removed = await library.reclaimChapterStorage(book.id, chapter.id, verified.token)
  expect(removed).toBe(verified.unreferencedBytes)
  expect((await preview()).unreferencedBytes).toBe(0)
  expect(await readFile(join(blocks, 'unknown.a'), 'utf8')).toBe('keep')
  const reopened = await NovelLibrary.open(root)
  expect((await reopened.readChapter(book.id, chapter.id)).content === two).toBe(true)
  await reopened.undoAuthorChange(book.id, chapter.id, 4)
  expect((await reopened.readChapter(book.id, chapter.id)).content === one).toBe(true)
  expect((await preview()).unreferencedBytes).toBe(0)
  const undoPath = join(directory, '4.json')
  const undo = await readFile(undoPath)
  await rm(undoPath)
  await expect(preview()).rejects.toThrow()
  await writeFile(undoPath, undo)
  await reopened.undoAuthorChange(book.id, chapter.id, 5)
  expect((await reopened.readChapter(book.id, chapter.id)).content === longText).toBe(true)
}, 60000)

it('avoids negative reads during conversion and rereads only unverified blocks on a warm save', async () => {
  const { library, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  const head = join(dir, 'chapters', chapter.id + '.json')
  await save(longText, 1)
  fault.blockReads = 0
  const first = insert(longText, 502000)
  await save(first, 2)
  expect(fault.blockReads).toBeLessThanOrEqual(6)
  const second = insert(first, 502001)
  await save(second, 3)
  fault.blockReads = 0
  const third = insert(second, 502002)
  const returned = await save(third, 4)
  expect(fault.blockReads).toBeLessThanOrEqual(4)
  // A caller can change its DTO, never the baseline used by the next save.
  returned.content = '外部改动'
  const before = await readFile(head)
  const hash = JSON.parse(before.toString()).content.pieces.at(-1).hash
  const path = join(dir, 'snapshots', chapter.id, 'blocks', hash)
  const good = await readFile(path + '.a')
  const bad = Buffer.from(good)
  bad[4] = bad[4] === 65 ? 66 : 65
  await writeFile(path + '.a', bad)
  await writeFile(path + '.b', bad)
  await expect(save(third + '新', 5)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  expect((await readFile(head)).equals(before)).toBe(true)
  await writeFile(path + '.b', good)
  const retry = await save(third + '新', 5)
  expect(retry.content === third + '新').toBe(true)
  expect((await readFile(path + '.a')).equals(good)).toBe(true)
}, 60000)

it('counts split surrogate pairs, whitespace and unpaired halves exactly after warm and cold updates', async () => {
  const { library, root, dir, book, chapter } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  const count = (text: string) => text.replace(/\s|[\uD800-\uDBFF][\uDC00-\uDFFF]/g, m => m.length === 2 ? '字' : '').length
  let text = ('\uDE00' + '风'.repeat(131070) + '\uD83D').repeat(9)
  await save(text, 1)
  const versions = [text]
  for (const [i, pos] of [400000, 400001, 131072, 0, text.length, 393216].entries()) {
    text = text.slice(0, pos) + (i % 2 ? '🌊\r\n\t甲' : '\uD83D潮\uDE00') + text.slice(pos + i)
    const saved = await save(text, i + 2)
    expect(saved.wordCount).toBe(count(text))
    versions.push(text)
  }
  const head = join(dir, 'chapters', chapter.id + '.json')
  const bytes = await readFile(head)
  const raw = JSON.parse(bytes.toString())
  raw.content.hash = '0'.repeat(64)
  await writeFile(head, JSON.stringify(raw))
  await expect(save(text + '新', 8)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  await writeFile(head, bytes)
  const fresh = await NovelLibrary.open(root)
  for (let i = 0; i < 6; i++) {
    await fresh.undoAuthorChange(book.id, chapter.id, 8 + i)
    const row = await fresh.readChapter(book.id, chapter.id)
    expect(row.content === versions[5 - i]).toBe(true)
    expect(row.wordCount).toBe(count(row.content))
  }
}, 60000)

it('prepares legacy text only in memory, cancels on switch and never borrows another chapter or stale bytes', async () => {
  const { library, dir, root, book, chapter } = await setup()
  const other = await library.createChapter(book.id, { title: '另一章' })
  const save = (id: string, content: string, baseRevision: number) =>
    library.writeChapter(book.id, id, { content, baseRevision, source: 'author' })
  await save(chapter.id, longText, 1)
  const second = longText.replaceAll('一', '水')
  await save(other.id, second, 1)
  const file = join(dir, 'chapters', chapter.id + '.json')
  const snapshot = join(dir, 'snapshots', chapter.id)
  const original = await readFile(file)
  const before = await readdir(snapshot)
  const preparation = () => Reflect.get(library, 'conversion') as { file: string; encoded: Map<string, string> } | undefined
  await library.readChapter(book.id, chapter.id)
  await library.readChapter(book.id, other.id)
  await vi.waitFor(() => expect(preparation()?.encoded.size).toBeGreaterThan(1), { timeout: 15000 })
  expect(preparation()?.file.endsWith(other.id + '.json')).toBe(true)
  expect((await readFile(file)).equals(original)).toBe(true)
  expect(await readdir(snapshot)).toEqual(before)
  await library.readChapter(book.id, chapter.id)
  await vi.waitFor(() => expect(preparation()?.encoded.size).toBeGreaterThan(1), { timeout: 15000 })
  expect((await readFile(file)).equals(original)).toBe(true)
  expect(await readdir(snapshot)).toEqual(before)
  // A same-revision replacement while preparation was running. Blocks must
  // be selected by current text, never by revision or offsets alone.
  const replacement = longText.replaceAll('一', '舟')
  const disk = JSON.parse(original.toString())
  await writeFile(file, JSON.stringify({ ...disk, content: replacement }))
  const next = insert(replacement, 431012)
  fault.blockFull = true
  await expect(save(chapter.id, next, 2)).rejects.toMatchObject({ code: 'ENOSPC' })
  fault.blockFull = false
  expect(preparation()).toBeUndefined()
  expect(JSON.parse(await readFile(file, 'utf8')).content === replacement).toBe(true)
  await library.readChapter(book.id, chapter.id)
  await vi.waitFor(() => expect(preparation()?.encoded.size).toBeGreaterThan(1), { timeout: 15000 })
  await save(chapter.id, next, 2)
  expect(preparation()).toBeUndefined()
  const cold = await NovelLibrary.open(root)
  expect((await cold.readChapter(book.id, chapter.id)).content === next).toBe(true)
  expect((await cold.readChapter(book.id, other.id)).content === second).toBe(true)
  await cold.undoAuthorChange(book.id, chapter.id, 3)
  expect((await cold.readChapter(book.id, chapter.id)).content === replacement).toBe(true)
}, 60000)

it('joins only overlapping history inspections on packed heads and rechecks both copies after completion', async () => {
  const { library, book, chapter, dir } = await setup()
  const text = '风'.repeat(1100000)
  const put = (baseRevision: number, content: string) => library.writeChapter(book.id, chapter.id, { baseRevision, content, source: 'author' })
  await put(1, text)
  const current = await put(2, '晨' + text.slice(1))
  const path = join(dir, 'chapters', chapter.id + '.json')
  const data = JSON.parse(await readFile(path, 'utf8'))
  const check = () => library.listRevisions(book.id, chapter.id)
  fault.blockReads = 0
  await Promise.all([check(), check(), check()])
  expect(fault.blockReads).toBe(data.content.pieces.length)
  expect((await library.readChapter(book.id, chapter.id)).content === current.content).toBe(true)
  const stem = join(dir, 'snapshots', chapter.id, 'blocks', data.content.pieces[0].hash)
  const valid = await readFile(stem + '.a')
  for (const side of ['.a', '.b']) await writeFile(stem + side, Buffer.alloc(valid.length, 32))
  await expect(check()).rejects.toThrow()
  await expect(library.readChapter(book.id, chapter.id)).rejects.toThrow()
  await writeFile(stem + '.a', valid)
  expect((await check()).length).toBeGreaterThan(0)
})

it('captures an autosave before waiting and refuses damaged just-written blocks', async () => {
  const { library, book, chapter, dir, root } = await setup()
  const text = '春雨🌊\r\n'.repeat(200000)
  const input = { source: 'author' as const, baseRevision: 1, content: text }
  const pending = library.writeChapter(book.id, chapter.id, input)
  input.baseRevision++
  input.content = '已开始下一条'
  expect((await pending).content === text).toBe(true)
  const updated = text + '还有一行'
  const put = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { source: 'author', baseRevision, content })
  await put(updated, 2)
  const file = join(dir, 'chapters', chapter.id + '.json')
  const before = await readFile(file)
  const hash = JSON.parse(before.toString()).content.pieces.at(-1).hash
  const base = join(dir, 'snapshots', chapter.id, 'blocks', hash)
  const good = await readFile(base + '.b')
  await writeFile(base + '.a', '"AA=="')
  await writeFile(base + '.b', '"AA=="')
  await expect(put(updated + '末', 3)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  expect((await readFile(file)).equals(before)).toBe(true)
  await writeFile(base + '.b', good)
  await put(updated + '末', 3)
  const cold = await NovelLibrary.open(root)
  expect((await cold.readChapter(book.id, chapter.id)).content === updated + '末').toBe(true)
  await cold.undoAuthorChange(book.id, chapter.id, 4)
  expect((await cold.readChapter(book.id, chapter.id)).content === updated).toBe(true)
}, 60000)

it('spreads periodic disk checks across long writing sessions and enforces expiry', async () => {
  const { library, book, chapter, root } = await setup()
  let text = Array.from({ length: 16 }, (_, i) => String.fromCharCode(21000 + i).repeat(131072)).join('')
  let rev = 1
  const save = async () => {
    await library.writeChapter(book.id, chapter.id, { source: 'author', baseRevision: rev++, content: text })
    text += '初晴'
  }
  await save()
  await save()
  await save()
  const ages = () => (Reflect.get(library, 'editHead') as { stamps: Map<string, { checked: number }> }).stamps
  expect(ages().size).toBeGreaterThan(10)
  for (const value of ages().values()) value.checked -= 16000
  fault.blockReads = 0
  await save()
  expect(fault.blockReads).toBeLessThan(10)
  expect([...ages().values()].some(v => performance.now() - v.checked >= 15000)).toBe(true)
  for (const value of ages().values()) value.checked -= 31000
  fault.blockReads = 0
  await save()
  expect(fault.blockReads).toBeGreaterThanOrEqual(16)
  const cold = await NovelLibrary.open(root)
  expect((await cold.readChapter(book.id, chapter.id)).content === text.slice(0, -2)).toBe(true)
}, 60000)

it('reuses only verified primary copies on an immediate edit after reopening a packed chapter', async () => {
  const { library, book, chapter, root, dir } = await setup()
  const text = Array.from({ length: 16 }, (_, i) => String.fromCharCode(21000 + i).repeat(131072)).join('')
  await library.writeChapter(book.id, chapter.id, { source: 'author', baseRevision: 1, content: text })
  await library.writeChapter(book.id, chapter.id, { source: 'author', baseRevision: 2, content: text + '一' })
  const opened = await NovelLibrary.open(root)
  const current = await opened.readChapter(book.id, chapter.id)
  current.content = '外部改了返回对象'
  const update = (content: string, baseRevision: number) =>
    opened.writeChapter(book.id, chapter.id, { source: 'author', baseRevision, content })
  fault.blockReads = 0
  await update(text + '一二', 3)
  expect(fault.blockReads).toBeLessThanOrEqual(6)
  await opened.readChapter(book.id, chapter.id)
  const head = join(dir, 'chapters', chapter.id + '.json')
  const saved = await readFile(head)
  const hash = JSON.parse(saved.toString()).content.pieces[0].hash
  const base = join(dir, 'snapshots', chapter.id, 'blocks', hash)
  const good = await readFile(base + '.b')
  for (const side of ['.a', '.b']) await writeFile(base + side, Buffer.alloc(good.length, 32))
  await expect(update(text + '一二三', 4)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  expect((await readFile(head)).equals(saved)).toBe(true)
  await writeFile(base + '.b', good)
  expect((await opened.readChapter(book.id, chapter.id)).content === text + '一二').toBe(true)
  await update(text + '一二三', 4)
  expect((await readFile(base + '.a')).equals(good)).toBe(true)
  const cold = await NovelLibrary.open(root)
  await cold.undoAuthorChange(book.id, chapter.id, 5)
  expect((await cold.readChapter(book.id, chapter.id)).content === text + '一二').toBe(true)
}, 60000)

it('keeps exact revision bytes at both sides of a digest boundary', () => {
  for (const middle of ['🌊', '\ud800🌊', '\udc00\ud800\r\n', '\udfff', '\r\n']) {
    const text = ('舟'.repeat(65535) + middle).repeat(3)
    expect(hashContent(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'))
  }
})

it('reuses checked interior pieces after distant edits and restores the exact previous version', async () => {
  const { library, dir, book, chapter, root } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  await save(longText, 1)
  const before = insert(longText, 700000)
  await save(before, 2)
  const file = join(dir, 'chapters', chapter.id + '.json')
  const packed = async () => JSON.parse(await readFile(file, 'utf8')).content as {
    hash: string; pieces: { size: number; hash: string }[]
  }
  const old = await packed()
  const text = insert(before.slice(0, -7000) + '\udc00🌊' + before.slice(-7011), 17)
  const next = await save(text, 3)
  const changed = await packed()
  expect(changed.hash).toBe(createHash('sha256').update(text, 'utf16le').digest('hex'))
  const kept = new Set(changed.pieces.map(p => p.hash))
  expect(old.pieces.slice(1, -1).every(p => kept.has(p.hash))).toBe(true)
  const fresh = await NovelLibrary.open(root)
  const read = () => fresh.readChapter(book.id, chapter.id)
  expect((await read()).content === text).toBe(true)
  await fresh.undoAuthorChange(book.id, chapter.id, next.revision)
  expect((await read()).content === before).toBe(true)
}, 60000)

it('reads only requested pieces, rejoins pages exactly and refuses a broken distant piece on full edit', async () => {
  const { library, dir, book, chapter, root } = await setup()
  const text = longText.slice(0, 32767) + '👨‍👩‍👦e\u0301' + longText.slice(32767)
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  await save(text, 1)
  await save(text + '！', 2)
  const cold = await NovelLibrary.open(root)
  const read = (page: number) => cold.readChapterPage(book.id, chapter.id, 3, page)
  fault.blockReads = 0
  const first = await read(0)
  expect(fault.blockReads).toBe(1)
  expect(first.end).toBe(32767)
  expect('content' in first).toBe(false)
  let joined = first.text
  for (let i = 1; i <= first.last; i++) {
    const part = await read(i)
    expect(part.start).toBe(joined.length)
    joined += part.text
  }
  expect(joined === text + '！').toBe(true)
  await expect(read(-2)).rejects.toThrow()
  await expect(read(first.last + 1)).rejects.toThrow()
  await expect(cold.readChapterPage(book.id, chapter.id, 2, 0)).rejects.toThrow()
  const doc = JSON.parse(await readFile(join(dir, 'chapters', chapter.id + '.json'), 'utf8'))
  const path = join(dir, 'snapshots', chapter.id, 'blocks', doc.content.pieces.at(-1).hash)
  await writeFile(path + '.a', 'broken')
  expect((await read(-1)).text.endsWith('！')).toBe(true)
  await writeFile(path + '.b', 'broken')
  expect((await read(0)).text === first.text).toBe(true)
  await expect(read(-1)).rejects.toThrow()
  await expect(cold.readChapter(book.id, chapter.id)).rejects.toThrow()
  await expect(save(first.text, 3)).rejects.toThrow()
})

it('verifies all base units under the writer lock and never publishes malformed or replayed offsets', async () => {
  const { library, book, chapter, root } = await setup()
  await library.writeChapter(book.id, chapter.id, { content: longText, baseRevision: 1, source: 'author' })
  const blocks: string[] = []
  for (let i = 0; i < longText.length; i += 131072) {
    blocks.push(createHash('sha256').update(longText.slice(i, i + 131072), 'utf16le').digest('hex'))
  }
  const change = { start: 1, end: 2, text: '甲' }
  const edits = { size: longText.length, baseRevision: 2, blocks,
    changes: [change, { start: longText.length, end: longText.length, text: '乙' }] }
  const put = (data: typeof edits) => library.writeChapterEdit(book.id, chapter.id, data)
  for (const bad of [{ blocks: [...blocks.slice(0, -1), '0'.repeat(64)] }, { size: 0 },
    { changes: [] }, { changes: [change, change] }, { changes: [{ ...change, start: -1 }] },
    { changes: [{ ...change, text: '界'.repeat(65537) }] }]) {
    await expect(put({ ...edits, ...bad })).rejects.toThrow()
  }
  fault.noSpace = true
  await expect(put(edits)).rejects.toThrow()
  fault.noSpace = false
  expect((await library.readChapter(book.id, chapter.id)).revision).toBe(2)
  const queued = put(edits)
  edits.changes[0]!.text = '错'
  const saved = await queued
  await expect(put(edits)).rejects.toThrow()
  const cold = await NovelLibrary.open(root)
  expect(saved.content === longText.slice(0, 1) + '甲' + longText.slice(2) + '乙').toBe(true)
  expect((await cold.readChapter(book.id, chapter.id)).content === saved.content).toBe(true)
  expect((await cold.undoAuthorChange(book.id, chapter.id, 3)).chapter.content === longText).toBe(true)
})

it('commits only a pinned page, rejects shifted bounds and reads old pages without expanding the chapter', async () => {
  const { library, book, chapter, root } = await setup()
  const text = longText.slice(0, 32767) + '🌊\r\n' + longText.slice(32767)
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  await save(text, 1)
  await save(text + '原尾', 2)
  const cold = await NovelLibrary.open(root)
  fault.blockReads = 0
  const part = await cold.inspectPage(book.id, chapter.id, 3, 1, 0)
  expect(fault.blockReads).toBe(1)
  expect(part.text.startsWith('🌊\r\n')).toBe(true)
  const edit = { baseRevision: 3, tag: part.tag, start: part.start, end: part.end, index: part.index, text: part.text + '补写' }
  const put = (args: typeof edit) => cold.writeChapterPage(book.id, chapter.id, args)
  for (const args of [{ start: 0 }, { end: part.end + 1 }, { tag: 'bad' }, { index: 7 }, { text: '长'.repeat(65537) }]) {
    await expect(put({ ...edit, ...args })).rejects.toThrow()
  }
  fault.noSpace = true
  await expect(put(edit)).rejects.toThrow()
  fault.noSpace = false
  const saved = await put(edit)
  expect(saved.chapter.revision).toBe(4)
  expect('content' in saved.chapter).toBe(false)
  expect(saved.text === edit.text).toBe(true)
  await expect(put(edit)).rejects.toThrow()
  const fresh = await NovelLibrary.open(root)
  fault.blockReads = 0
  const old = await fresh.inspectPage(book.id, chapter.id, 4, 1, 3)
  expect(fault.blockReads).toBe(1)
  expect(old.tag).toBe('')
  expect(old.text === part.text).toBe(true)
  expect((await fresh.readChapter(book.id, chapter.id)).content === text.slice(0, part.end) + '补写' + text.slice(part.end) + '原尾').toBe(true)
  const restored = await fresh.restoreRevision(book.id, chapter.id, 3, 4)
  expect(restored.chapter.content === text + '原尾').toBe(true)
  expect(restored.chapter.revision).toBe(5)
}, 90000)

it('rejects an internally consistent substitute for a recorded author snapshot without replacing the head', async () => {
  const { library, book, chapter, dir, put } = await setup()
  await put()
  const head = await library.writeChapter(book.id, chapter.id, { content: '当前稿', baseRevision: 2, source: 'author' })
  const file = join(dir, 'snapshots', chapter.id, 'author-3.json')
  const data = JSON.parse(await readFile(file, 'utf8'))
  data.content = '错误的其他稿件'
  data.contentHash = hashContent(data.content)
  await writeFile(file, JSON.stringify(data))
  await expect(library.inspectPage(book.id, chapter.id, 3, 0, 2)).rejects.toThrow()
  await expect(library.restoreRevision(book.id, chapter.id, 2, 3)).rejects.toThrow()
  await expect(library.undoAuthorChange(book.id, chapter.id, 3)).rejects.toThrow()
  expect(await library.readChapter(book.id, chapter.id)).toEqual(head)
})

it('streams page saves, keeps prefix blocks intact and preserves mixed UTF-16 cuts after cold restart', async () => {
  const { library, book, chapter, root } = await setup()
  let text = Array.from({length:18},(_,i) => '🌙' + String.fromCharCode(20000+i).repeat(131070)).join('')
  text = text.slice(1) + '\r\n\ud800尾'
  const save = (content:string,baseRevision:number) => library.writeChapter(book.id,chapter.id,{content,baseRevision,source:'author'})
  await save(text,1)
  text += '尾'
  await save(text,2)
  const cold = await NovelLibrary.open(root)
  const original = text
  for (let rev=3; rev<=7; rev++) {
    const p = await cold.inspectPage(book.id,chapter.id,rev,rev===7?0:-1,0)
    const patch = rev===7 ? '开头\r\n'+p.text : p.text + '新🌙\ud800'
    const edit = { baseRevision:rev, index:p.index, start:p.start, end:p.end, text:patch, tag:p.tag }
    if (rev===4) {
      fault.noSpace=true
      await expect(cold.writeChapterPage(book.id,chapter.id,edit)).rejects.toThrow()
      fault.noSpace=false
    }
    const result = await cold.writeChapterPage(book.id,chapter.id,edit)
    text = text.slice(0,p.start)+patch+text.slice(p.end)
    expect(result.chapter.wordCount).toBe(countWords(text))
    expect(result.text===patch).toBe(true)
    const checked = await (await NovelLibrary.open(root)).readChapter(book.id,chapter.id)
    expect(checked.content===text).toBe(true)
    const history = await cold.listRevisions(book.id,chapter.id)
    expect(history.find(r=>r.revision===rev+1)?.contentHash).toBe(hashContent(text))
  }
  const undo = await cold.restoreRevision(book.id,chapter.id,3,8)
  expect(undo.chapter.content===original).toBe(true)
},90000)

it('rechecks verified chunks when moving from the tail to the first page after external damage', async () => {
  const { library, book, chapter, dir, root } = await setup()
  const save = (content: string, baseRevision: number) =>
    library.writeChapter(book.id, chapter.id, { content, baseRevision, source: 'author' })
  const content = Array.from({length: 18}, (_,i) => String.fromCharCode(20050+i).repeat(131072)).join('')
  await save(content, 1)
  await save(content + '尾', 2)
  const edit = async (baseRevision: number, index: number) => {
    const page = await library.inspectPage(book.id, chapter.id, baseRevision, index, 0)
    return { baseRevision, index: page.index, start: page.start, end: page.end, tag: page.tag, text: page.text + '新' }
  }
  await library.writeChapterPage(book.id, chapter.id, await edit(3, -1))
  const start = await edit(4, 0)
  const head = join(dir, 'chapters', chapter.id + '.json')
  const before = await readFile(head)
  const hash = JSON.parse(before.toString()).content.pieces[9].hash
  const stem = join(dir, 'snapshots', chapter.id, 'blocks', hash)
  const valid = await readFile(stem + '.b')
  for (const side of ['.a', '.b']) await writeFile(stem + side, '"AA=="')
  await expect(library.writeChapterPage(book.id, chapter.id, start)).rejects.toMatchObject({code:'INVALID_INPUT'})
  expect((await readFile(head)).equals(before)).toBe(true)
  await writeFile(stem + '.b', valid)
  await library.writeChapterPage(book.id, chapter.id, start)
  expect((await readFile(stem + '.a')).equals(valid)).toBe(true)
  const reopened = await (await NovelLibrary.open(root)).readChapter(book.id, chapter.id)
  expect(reopened.content === start.text + content.slice(start.end) + '尾新').toBe(true)
}, 90000)

it('reads escaped proposal ranges after restart, never treating offsets as adoption authority', async () => {
  const {library, dir, root, book, chapter} = await setup()
  const b = book.id, c = chapter.id
  const content = '船'.repeat(32767) + '🌊\r\n' + '引号"\\\u0000\t\ud800尾\r\ne\u0301🎬'.repeat(36000)
  const draft = await library.proposeDraft(b,c,{baseRevision:1,content})
  const file = join(dir,'drafts',draft.id+'.json')
  const original = await readFile(file)
  const offsets = file+'.ranges'
  const table = await readFile(offsets,'utf8')
  expect(table.includes('引号')).toBe(false)
  const cold = await NovelLibrary.open(root)
  fault.proposalReads=0
  const [row] = await cold.proposalIndex(b,c,1)
  expect(row!.size).toBe(content.length)
  const page = (i:number) => cold.readProposalPage(b,c,draft.id,1,i,row!.tag)
  let joined=''
  for (let i=0; i<Math.ceil(content.length/32768); i++) {
    const p = await page(i)
    expect(p.start).toBe(joined.length)
    joined+=p.text
  }
  expect(joined===content).toBe(true)
  expect(fault.proposalReads).toBe(0)
  await expect(page(-1)).rejects.toThrow()
  await expect(page(999)).rejects.toThrow()
  await writeFile(offsets,'{truncated')
  expect((await page(1)).text===content.slice((await page(1)).start,(await page(1)).end)).toBe(true)
  expect(fault.proposalReads).toBeGreaterThan(0)
  expect((await cold.proposalIndex(b,c,1))[0]!.tag).toBe(row!.tag)
  expect((await readFile(file)).equals(original)).toBe(true)
  await writeFile(offsets,table)
  const oldClient=JSON.parse(original.toString('utf8'))
  oldClient.content='改'+content.slice(1)
  await writeFile(file,JSON.stringify(oldClient,null,2)+'\n')
  await expect(page(0)).rejects.toThrow()
  expect((await cold.proposalIndex(b,c,1))[0]!.tag===row!.tag).toBe(false)
  expect((await cold.readChapter(b,c)).content).toBe('')
},90000)

it('coalesces overlapping editor reads without serving a mutable or already finished packed head', async () => {
  const {library,book,chapter,root}=await setup()
  const b=book.id,c=chapter.id
  const text=Array.from({length:20},(_,i)=>String.fromCharCode(21000+i).repeat(131072)).join('')
  await library.writeChapter(b,c,{content:text,baseRevision:1,source:'author'})
  await library.writeChapter(b,c,{content:text+'尾',baseRevision:2,source:'author'})
  const cold=await NovelLibrary.open(root)
  fault.blockReads=0
  const [first,second,third]=await Promise.all([cold.readChapter(b,c),cold.readChapter(b,c),cold.readChapter(b,c)])
  const count=fault.blockReads
  first.content='意外修改'
  expect(second.content===text+'尾' && third.content===text+'尾').toBe(true)
  expect(count).toBeGreaterThan(10)
  expect(count).toBeLessThan(30)
  await cold.readChapter(b,c)
  expect(fault.blockReads).toBeGreaterThan(count)
},90000)

it('converts the live inline page under one lock and rechecks changes when returning to the whole chapter', async () => {
  const { library, book, chapter, dir, root } = await setup()
  const b = book.id, c = chapter.id
  const source = Array.from({ length: 21 }, (_, i) => String.fromCharCode(22000 + i).repeat(131072)).join('')
  await library.writeChapter(b, c, { baseRevision: 1, source: 'author', content: source })
  const update = async (baseRevision: number) => {
    const p = await library.inspectPage(b, c, baseRevision, -1, 0)
    return { baseRevision, index: p.index, tag: p.tag, start: p.start, end: p.end, text: p.text + '雨🌊\r\n' }
  }
  const initial = await update(2)
  const file = join(dir, 'chapters', c + '.json')
  const original = await readFile(file, 'utf8')
  await writeFile(file, original.replace(source[0]!, '夜'))
  await expect(library.writeChapterPage(b, c, initial)).rejects.toThrow()
  await writeFile(file, original)
  fault.reads = 0
  await library.writeChapterPage(b, c, initial)
  expect(fault.reads).toBe(1)
  const edit = await update(3)
  fault.blockReads = 0
  await library.writeChapterPage(b, c, edit)
  const nextReads = fault.blockReads
  const expected = source + '雨🌊\r\n'.repeat(2)
  fault.blockReads = 0
  const view = await library.readChapter(b, c)
  expect(view.content === expected).toBe(true)
  view.content = '外部修改'
  if (nextReads < 10) expect(fault.blockReads).toBeLessThan(10)
  const block = JSON.parse(await readFile(file, 'utf8')).content.pieces[4]
  const path = join(dir, 'snapshots', c, 'blocks', block.hash)
  const intact = await readFile(path + '.b')
  for (const side of ['.a', '.b']) await writeFile(path + side, '"AA=="')
  await expect(library.readChapter(b, c)).rejects.toThrow()
  await writeFile(path + '.b', intact)
  expect((await library.readChapter(b, c)).content === expected).toBe(true)
  expect((await (await NovelLibrary.open(root)).readChapter(b, c)).content === expected).toBe(true)
}, 90000)

it('discards just the failed rename on ENOSPC and preserves the previous chapter for retry', async () => {
  const { library, book, chapter, dir, root, put } = await setup()
  fault.renameFull = true
  await expect(put()).rejects.toMatchObject({ code: 'ENOSPC' })
  fault.renameFull = false
  expect((await readdir(dir)).filter(name => name.endsWith('.tmp'))).toEqual([])
  const reopened = await NovelLibrary.open(root)
  expect((await reopened.readChapter(book.id, chapter.id)).revision).toBe(1)
  await put()
  expect((await library.readChapter(book.id, chapter.id)).content).toBe('江流入海🌊')
})

it('settles a fully published page without allocating a replacement file when the drive fills', async () => {
  const { library, book, chapter, root } = await setup()
  const b = book.id, c = chapter.id
  const text = '空山'.repeat(1150000)
  await library.writeChapter(b, c, { baseRevision: 1, source: 'author', content: text })
  const p = await library.inspectPage(b, c, 2, -1, 0)
  fault.keepJournal = true
  await expect(library.writeChapterPage(b, c, { baseRevision: 2, index: p.index, start: p.start, end: p.end,
    tag: p.tag, text: p.text + '余音' })).rejects.toMatchObject({ code: 'ENOSPC' })
  fault.keepJournal = false
  fault.noReplace = true
  const reopened = await NovelLibrary.open(root)
  await reopened.recover(b)
  expect((await reopened.readChapter(b, c)).content === text + '余音').toBe(true)
  expect((await reopened.listRevisions(b, c)).filter(r => r.revision === 3)).toHaveLength(1)
  fault.noReplace = false
  expect((await (await NovelLibrary.open(root)).readChapter(b, c)).revision).toBe(3)
}, 90000)
