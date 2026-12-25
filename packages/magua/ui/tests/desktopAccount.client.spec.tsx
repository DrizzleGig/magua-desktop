// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useDesktopAccount } from '../src/client/desk/DesktopAccount.tsx'
import { syncBooks } from '../src/client/desk/book-sync.ts'
import { authorWords } from '../src/client/desk/words.ts'
import { DeskContext, type Navigation, type DeskProps } from '../src/client/desk/Foundation.tsx'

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

it('retries transient failures without another save, and pauses for a password when a device is revoked',async()=>{
  vi.useFakeTimers()
  const bridge=vi.fn(async(verb:string,_data?:unknown)=>{
    if(verb==='sync')return {reauthRequired:true,error:'账号登录已过期，请重新登录'}
    if(verb==='login')return {restart:true}
    return {name:'demo'}
  })
  vi.stubGlobal('dshDesktopWorkspace',{account:bridge})
  const sync=vi.mocked(syncBooks).mockRejectedValueOnce(Error('network')).mockRejectedValueOnce(Error('network'))
    .mockResolvedValueOnce('synced').mockImplementationOnce(async({exchange})=>{
      await exchange({} as Parameters<typeof exchange>[0])
      return 'synced'
    })
  const api={mode:'novel',books:{},files:{}} as DeskProps
  const words=authorWords('zh')
  const {result}=renderHook(()=>useDesktopAccount(api,'home',words,vi.fn()))
  const step=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)})
  await step(0)
  expect(result.current.status).toBe(words.syncLater)
  await step(1499)
  expect(sync).toHaveBeenCalledTimes(1)
  await step(1)
  expect(sync).toHaveBeenCalledTimes(2)
  await step(3000)
  expect(result.current.status).toBe(words.inSync)
  await act(async()=>{window.dispatchEvent(new Event('online'))})
  expect(result.current.status).toBe(words.signAgain)
  await step(65000)
  await act(async()=>{window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('magua:chapter-saved'))})
  await step(2000)
  expect(sync).toHaveBeenCalledTimes(4)
  const view=render(result.current.button!)
  await act(async()=>{fireEvent.click(screen.getByRole('button'))})
  // jsdom lacks native modal methods. Render the real account dialog and form.
  const prototype=HTMLDialogElement.prototype
  const show=Object.getOwnPropertyDescriptor(prototype,'showModal')
  const close=Object.getOwnPropertyDescriptor(prototype,'close')
  Object.defineProperties(prototype,{
    showModal:{configurable:true,value(this:HTMLDialogElement){this.open=true}},
    close:{configurable:true,value(this:HTMLDialogElement){this.open=false}},
  })
  try{
    view.rerender(<DeskContext.Provider value={{w:words} as Navigation}>{result.current.popup}</DeskContext.Provider>)
    const pass=screen.getByLabelText(words.passwordLabel) as HTMLInputElement
    expect(screen.queryByLabelText(words.userName)).toBeNull()
    fireEvent.change(pass,{target:{value:'temporary-test-only'}})
    await act(async()=>{fireEvent.click(screen.getByText(words.loginAccount))})
    expect(bridge).toHaveBeenCalledWith('login',{name:'demo',password:'temporary-test-only'})
    expect(pass.value).toBe('')
    expect(bridge).not.toHaveBeenCalledWith('logout',undefined)
  }finally{
    view.unmount()
    if(show)Object.defineProperty(prototype,'showModal',show)
    else Reflect.deleteProperty(prototype,'showModal')
    if(close)Object.defineProperty(prototype,'close',close)
    else Reflect.deleteProperty(prototype,'close')
  }
})
