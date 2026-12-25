// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { syncBooks } from '../src/client/desk/book-sync.ts'
import { macSyncIndex } from '../src/client/desk/mac-sync-index.ts'

vi.mock('../src/client/desk/mac-sync-index.ts', () => ({ macSyncIndex: vi.fn() }))

const key = 'magua.author.sync.v1'
const book = 'a'.repeat(32)
const remoteId = 'b'.repeat(32)
const existing = 'c'.repeat(32)
const ticket = 'only-for-this-chapter'
const title = '渡口'
const text = '小船靠岸。'
const initial = (rev = 1) => ({
  version: 1, titles: { [book]: book }, units: {}, online: { rev, hashes: {} },
})

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  localStorage.setItem(key, JSON.stringify(initial()))
})
afterEach(() => {
  localStorage.removeItem(key)
  localStorage.removeItem('magua.author.chapter.' + book)
  delete document.documentElement.dataset.platform
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function fixture(hasChapter = false) {
  const row = { id: existing, title, bookId: book, content: '', revision: 1, syncReceipt: ticket }
  const createChapter = vi.fn(async () => row)
  const writeChapter = vi.fn(async () => ({ ...row, content: text, revision: 2 }))
  const books = {
    listBooks: async () => [{ id: book, title: '桥' }],
    listChapters: async () => hasChapter ? [row] : [],
    readChapter: async () => row,
    createChapter, writeChapter,
  } as unknown as Parameters<typeof syncBooks>[0]['books']
  const exchange = vi.fn(async () => ({
    next: {
      mode: 'novel' as const, online: { rev: 2, hashes: {} },
      records: [{ id: book, title: '桥', current: remoteId, units: [
        { id: remoteId, name: title, text, revision: 1, notes: '', history: [] },
      ] }],
    },
    updated: true, conflict: false,
  }))
  const run = (canApply = () => true) =>
    syncBooks({ books, rename: vi.fn(), exchange, canApply, store: localStorage })
  return { run, exchange, createChapter, writeChapter }
}

it('does not create a chapter if the native partition refuses to commit the receipt', async () => {
  const { run, createChapter } = fixture()
  const write = vi.fn(async (data: string) => {
    if (JSON.parse(data).creating) throw new Error('quota')
  })
  vi.mocked(macSyncIndex).mockResolvedValue({ initial: null, write })
  await expect(run()).rejects.toThrow('quota')
  expect(createChapter).not.toHaveBeenCalled()
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(initial())
})

it('rechecks the active editor after the durable transaction finishes', async () => {
  const { run, createChapter } = fixture()
  const pending = Promise.withResolvers<void>()
  const saving = Promise.withResolvers<void>()
  const write = async (data: string) => {
    if (JSON.parse(data).creating) { saving.resolve(); await pending.promise }
  }
  vi.mocked(macSyncIndex).mockResolvedValue({ initial: null, write })
  let active = true
  const result = run(() => active)
  await saving.promise
  expect(createChapter).not.toHaveBeenCalled()
  active = false
  pending.resolve()
  await expect(result).rejects.toThrow('changed')
  expect(createChapter).not.toHaveBeenCalled()
})

it('uses the durable intent on an equal revision even when localStorage lost the receipt', async () => {
  const { run, createChapter, writeChapter } = fixture(true)
  const link = { remote: remoteId, base: 1, notes: '', revision: 1, receiving: { title, fingerprint: 'pending', fork: false } }
  const saved = JSON.stringify({ ...initial(), creating: { book, ticket, link } })
  vi.mocked(macSyncIndex).mockResolvedValue({ initial: saved, write: vi.fn() })
  expect(await run()).toBe('updated')
  expect(createChapter).not.toHaveBeenCalled()
  expect(writeChapter).toHaveBeenCalledWith(book, existing, text, 1)
  const restored = JSON.parse(localStorage.getItem(key)!)
  expect(Object.keys(restored.units)).toEqual([existing])
  expect(restored.units[existing].remote).toBe(remoteId)
  expect(restored.creating).toBeUndefined()
})

it('preserves a newer legacy receipt and refuses unreadable checkpoints before an exchange', async () => {
  const { run, exchange } = fixture()
  const write = vi.fn(async (_value: string) => { throw new Error('stop after inspection') })
  vi.mocked(macSyncIndex).mockResolvedValue({ initial: JSON.stringify(initial(0)), write })
  await expect(run()).rejects.toThrow('stop after inspection')
  expect(write).toHaveBeenCalledWith(JSON.stringify(initial()))
  vi.mocked(macSyncIndex).mockResolvedValue({ initial: '{}', write })
  await expect(run()).rejects.toThrow('invalid-index')
  expect(exchange).not.toHaveBeenCalled()
})

it('only opens IndexedDB for the real Mac desktop storage partition', async () => {
  const real = await vi.importActual<typeof import('../src/client/desk/mac-sync-index.ts')>('../src/client/desk/mac-sync-index.ts')
  const open = vi.fn(() => { throw new Error('partition unavailable') })
  vi.stubGlobal('indexedDB', { open })
  document.documentElement.dataset.platform = 'win32'
  expect(await real.macSyncIndex(localStorage, key)).toBeUndefined()
  document.documentElement.dataset.platform = 'darwin'
  expect(await real.macSyncIndex({ getItem: () => null, setItem: vi.fn() }, key)).toBeUndefined()
  expect(open).not.toHaveBeenCalled()
  await expect(real.macSyncIndex(localStorage, key)).rejects.toThrow('partition unavailable')
})
