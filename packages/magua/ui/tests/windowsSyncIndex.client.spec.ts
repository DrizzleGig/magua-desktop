// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { syncBooks, type Exchange } from '../src/client/desk/book-sync.ts'
import { windowsSyncIndex } from '../src/client/desk/windows-sync-index.ts'

vi.mock('../src/client/desk/windows-sync-index.ts', () => ({ windowsSyncIndex: vi.fn() }))
const key = 'magua.author.sync.v1'
const encode = (rev: number) => JSON.stringify({ version: 1, titles: {}, units: {}, online: { rev, hashes: {} } })
const unexpected = async (): Promise<never> => { throw Error('unexpected book change') }

function run(exchange: Exchange) {
  return syncBooks({
    store: localStorage, exchange, canApply: () => true, rename: unexpected,
    books: {
      listBooks: async () => [], createBook: unexpected, listChapters: unexpected,
      readChapter: unexpected, createChapter: unexpected, writeChapter: unexpected, renameChapter: unexpected,
    },
  })
}

afterEach(() => {
  localStorage.removeItem(key)
  vi.resetAllMocks()
})

it('recovers the confirmed base even if Chromium lost multiple Local Storage writes', async () => {
  localStorage.setItem(key, encode(1))
  const write = vi.fn(async () => {})
  vi.mocked(windowsSyncIndex).mockResolvedValue({ initial: encode(3), write })
  const result = await run(async data => {
    expect(data.online?.rev).toBe(3)
    expect(localStorage.getItem(key)).toBe(encode(3))
    return { next: { ...data, online: { rev: 4, hashes: {} } }, updated: false, conflict: false }
  })
  expect(result).toBe('synced')
  expect(write).toHaveBeenLastCalledWith(encode(4))
  expect(localStorage.getItem(key)).toBe(encode(4))
})

it('waits for a legacy import to commit before sending anything', async () => {
  localStorage.setItem(key, encode(6))
  const started = Promise.withResolvers<void>()
  const flush = Promise.withResolvers<void>()
  vi.mocked(windowsSyncIndex).mockResolvedValue({
    initial: encode(2),
    write: value => {
      expect(value).toBe(encode(6))
      started.resolve()
      return flush.promise
    },
  })
  const send = vi.fn(async () => null)
  const pending = run(send)
  await started.promise
  expect(send).not.toHaveBeenCalled()
  flush.resolve()
  await pending
  expect(send).toHaveBeenCalledTimes(1)
})

it('leaves the old receipt and the network untouched if the checkpoint cannot commit', async () => {
  localStorage.setItem(key, encode(3))
  vi.mocked(windowsSyncIndex).mockResolvedValue({ initial: null, write: async () => { throw Error('quota') } })
  const send = vi.fn(async () => null)
  await expect(run(send)).rejects.toThrow('quota')
  expect(send).not.toHaveBeenCalled()
  expect(localStorage.getItem(key)).toBe(encode(3))
})

it('preserves the existing storage adapter outside Windows', async () => {
  vi.mocked(windowsSyncIndex).mockResolvedValue(undefined)
  localStorage.setItem(key, encode(7))
  await run(async data => {
    expect(data.online?.rev).toBe(7)
    return null
  })
})
