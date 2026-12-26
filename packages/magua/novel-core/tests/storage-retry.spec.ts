import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const fault = vi.hoisted(() => ({ root: '', busy: 0, renames: 0, noSpace: false, cut: 0 }))
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  const full = () => Object.assign(new Error('no space'), { code: 'ENOSPC' })
  return {
    ...fs,
    async open(path: string, flags: string) {
      const handle = await fs.open(path, flags)
      if (fault.noSpace && path.startsWith(fault.root) && path.includes('.commit.json.')) {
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
  Object.assign(fault, { root: '', busy: 0, renames: 0, noSpace: false, cut: 0 })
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
