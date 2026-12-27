import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const fault = vi.hoisted(() => ({ root: '', blockReads: 0, blockFull: false, busy: 0, renames: 0, noSpace: false, cut: 0, reads: 0 }))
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
      return fs.readFile(path, options)
    },
    async open(path: string, flags: string) {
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
    async rename(from: string, to: string) {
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
  Object.assign(fault, { root: '', blockReads: 0, blockFull: false, busy: 0, renames: 0, noSpace: false, cut: 0 })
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
