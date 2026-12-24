// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useDesktopAccount } from '../src/client/desk/DesktopAccount.tsx'
import { syncBooks } from '../src/client/desk/book-sync.ts'
import { authorWords } from '../src/client/desk/words.ts'
import type { DeskProps } from '../src/client/desk/Foundation.tsx'

vi.mock('../src/client/desk/book-sync.ts',()=>({ syncBooks:vi.fn() }))
vi.mock('../src/client/workspace/leave-guard.ts',()=>({ runLeaveGuard:async()=>true }))

afterEach(()=>{
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('coalesces saves during a slow exchange and sends the pending edit before the poll',async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('dshDesktopWorkspace',{account:async()=>({name:'demo'})})
  const first=Promise.withResolvers<'synced'>()
  const sync=vi.mocked(syncBooks).mockReturnValueOnce(first.promise).mockResolvedValue('synced')
  const api={mode:'novel',books:{},files:{}} as unknown as DeskProps
  const words=authorWords('zh')
  const {result,unmount}=renderHook(()=>useDesktopAccount(api,'home',words,vi.fn()))
  const step=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)})
  await step(0)
  expect(sync).toHaveBeenCalledTimes(1)
  await step(15000)
  const save=()=>act(()=>{ window.dispatchEvent(new Event('magua:chapter-saved')) })
  save()
  await step(1350)
  save()
  await step(1350)
  expect(sync).toHaveBeenCalledTimes(1)
  await act(async()=>{first.resolve('synced')})
  expect(result.current.status).toBe(words.syncPending)
  await step(220)
  expect(sync).toHaveBeenCalledTimes(2)
  expect(result.current.status).toBe(words.inSync)
  save()
  unmount()
  await step(16000)
  expect(sync).toHaveBeenCalledTimes(2)
})

it('opens the local desk while disconnected and confirms a fork only after the follow-up upload',async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('dshDesktopWorkspace',{ account:async()=>({name:'demo'}) })
  const offline=Promise.withResolvers<'synced'>()
  const upload=Promise.withResolvers<'synced'>()
  const sync=vi.mocked(syncBooks).mockReturnValueOnce(offline.promise)
    .mockResolvedValueOnce('conflict').mockReturnValueOnce(upload.promise)
  const api={mode:'novel',books:{},files:{}} as DeskProps
  const words=authorWords('zh')
  const fail=vi.fn()
  const {result}=renderHook(()=>useDesktopAccount(api,'home',words,fail))
  const step=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)})
  await step(0)
  expect(result.current.waiting).toBe(false)
  expect(result.current.status).toBe(words.syncing)
  await act(async()=>{offline.reject(Error('offline'))})
  expect(result.current.status).toBe(words.syncLater)
  await act(async()=>{window.dispatchEvent(new Event('online'))})
  expect(fail).toHaveBeenCalledWith(words.syncConflict)
  expect(result.current.status).toBe(words.syncPending)
  await step(230)
  expect(sync).toHaveBeenCalledTimes(3)
  expect(result.current.status).toBe(words.syncing)
  await act(async()=>{upload.resolve('synced')})
  expect(result.current.status).toBe(words.inSync)
})

it('keeps the mounted editor when an exchange completes after leaving home',async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('dshDesktopWorkspace',{ account:async()=>({name:'demo'}) })
  const delayed=Promise.withResolvers<'updated'>()
  const sync=vi.mocked(syncBooks).mockReturnValueOnce(delayed.promise)
  const api={mode:'novel',books:{},files:{}} as DeskProps
  const words=authorWords('zh')
  const {result,rerender}=renderHook((page:'room'|'home')=>useDesktopAccount(api,page,words,vi.fn()),{initialProps:'home' as 'room'|'home'})
  await act(async()=>{await vi.advanceTimersByTimeAsync(0)})
  rerender('room')
  expect(sync.mock.calls[0]?.[0].canApply()).toBe(false)
  await act(async()=>{delayed.resolve('updated')})
  expect(result.current.epoch).toBe(0)
  expect(result.current.waiting).toBe(false)
})
