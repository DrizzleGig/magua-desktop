// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useDesktopAccount } from '../src/client/desk/DesktopAccount.tsx'
import { syncBooks } from '../src/client/desk/book-sync.ts'
import { WindowsBookWatch } from '../src/client/desk/windows-book-sync.ts'
import { manuscriptWords } from '../src/client/desk/manuscript-preview.ts'
import { authorWords } from '../src/client/desk/words.ts'
import type { DeskProps } from '../src/client/desk/Foundation.tsx'

vi.mock('../src/client/desk/book-sync.ts', () => ({ syncBooks: vi.fn() }))
vi.mock('../src/client/workspace/leave-guard.ts', () => ({ runLeaveGuard: async () => true }))

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.platform
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const step = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const words = authorWords('zh')

function openAccount(platform: string, mode: DeskProps['mode'] = 'novel') {
  vi.useFakeTimers()
  document.documentElement.dataset.platform = platform
  const account = vi.fn(async (command: string, _data?: unknown) =>
    command === 'state' ? { name: 'test' } : { checkedRevision: 3 })
  vi.stubGlobal('dshDesktopWorkspace', { account })
  const sync = vi.mocked(syncBooks).mockResolvedValue('synced')
  const api = { mode, books: {}, files: {} } as DeskProps
  const hook = renderHook(() => useDesktopAccount(api, 'home', words, vi.fn()))
  return { account, sync, hook }
}

it('a real save bypasses a warm check, including when it arrives during a read', async () => {
  const { account, sync, hook } = openAccount('win32')
  await step(0)
  const first = sync.mock.calls[0]?.[0].windows
  expect(first?.allowProbe).toBe(true)
  expect(await first?.probe(3)).toBe(3)
  expect(account).toHaveBeenCalledWith('sync', { mode: 'novel', windowsCheck: 3 })
  const gate = Promise.withResolvers<'synced'>()
  sync.mockReturnValueOnce(gate.promise)
  await step(15000)
  await act(async () => { window.dispatchEvent(new Event('magua:chapter-saved')) })
  await act(async () => gate.resolve('synced'))
  await step(210)
  expect(sync.mock.calls[2]?.[0].windows?.allowProbe).toBe(false)
  expect(hook.result.current.status).toBe(words.textSynced)
})

it('a revoked check pauses background activity and never retries as an upload', async () => {
  const { account, sync, hook } = openAccount('win32')
  await step(0)
  account.mockImplementation(async () => ({ checkedRevision: 3, reauthRequired: true }))
  sync.mockImplementationOnce(async ({ windows }) => {
    await windows?.probe(3)
    return 'synced'
  })
  await step(15000)
  expect(hook.result.current.status).toBe(words.signAgain)
  await step(60000)
  expect(sync).toHaveBeenCalledTimes(2)
})

it('keeps automatic checks within the Windows long-form workspace', async () => {
  const mac = openAccount('darwin')
  await step(0)
  expect(mac.sync.mock.calls[0]?.[0].windows).toBeUndefined()
  expect(mac.hook.result.current.status).toBe(words.inSync)
  mac.hook.unmount()
  for (const mode of ['fanfic', 'roleplay', 'creative'] as const) {
    const other = openAccount('win32', mode)
    other.sync.mockClear()
    await step(30000)
    expect(other.sync).not.toHaveBeenCalled()
    other.hook.unmount()
  }
})

it('limits reuse to the same confirmed version and expires it after one minute', () => {
  vi.useFakeTimers()
  const watch = new WindowsBookWatch()
  watch.confirm('before', 3)
  expect(watch.matches('before', 3)).toBe(true)
  expect(watch.matches('after', 3)).toBe(false)
  expect(watch.matches('before', 4)).toBe(false)
  vi.advanceTimersByTime(60000)
  expect(watch.matches('before', 3)).toBe(false)
  watch.confirm('after', 4)
  watch.invalidate()
  expect(watch.matches('after', 4)).toBe(false)
})

it('counts Chinese, emoji and whitespace like the persisted word count', () => {
  for (const text of ['', '中文　 🌉\t见\r\n', 'a\u0301', '\uD800x\uDC00', '灯'.repeat(1_100_000) + '🌉']) {
    expect(manuscriptWords(text)).toBe([...text.replace(/\s/gu, '')].length)
  }
})
