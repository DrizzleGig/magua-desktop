// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reportWindowsStartup } from '../src/windows-startup.ts'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN')
  document.body.innerHTML = '<div data-dsh-boot><div data-dsh-boot-spinner></div><div>Loading Magua…</div></div>'
})

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('preserves the request and follows real Host readiness even beyond the old test deadline', async () => {
  const gate = Promise.withResolvers<number>()
  expect(reportWindowsStartup(gate.promise)).toBe(gate.promise)
  await vi.advanceTimersByTimeAsync(900)
  expect(document.body.textContent).toBe('正在启动本机服务…')
  await vi.advanceTimersByTimeAsync(180000)
  expect(document.body.textContent).toContain('180 秒')
  gate.resolve(42)
  expect(await gate.promise).toBe(42)
  expect(document.body.textContent).toContain('正在打开工作区')
  document.body.textContent = '创作首页'
  await vi.advanceTimersByTimeAsync(1500)
  expect(document.body.textContent).toBe('创作首页')
  expect(vi.getTimerCount()).toBe(0)
})

it('leaves a fast launch and the actual failure message alone', async () => {
  const gate = Promise.withResolvers<number>()
  reportWindowsStartup(gate.promise)
  await vi.advanceTimersByTimeAsync(300)
  expect(document.body.textContent).toBe('Loading Magua…')
  document.body.textContent = 'Failed to load plugins'
  gate.reject(new Error('Host unavailable'))
  await expect(gate.promise).rejects.toThrow('Host unavailable')
  await vi.advanceTimersByTimeAsync(12000)
  expect(document.body.textContent).toBe('Failed to load plugins')
  expect(vi.getTimerCount()).toBe(0)
})

it('stops on pagehide even if the old Host responds later', async () => {
  const gate = Promise.withResolvers<void>()
  reportWindowsStartup(gate.promise)
  await vi.advanceTimersByTimeAsync(900)
  window.dispatchEvent(new Event('pagehide'))
  const hint = document.querySelector('[data-dsh-boot-spinner]')?.nextElementSibling
  if (!hint) throw new Error('Missing boot fixture')
  hint.textContent = 'next document'
  gate.resolve()
  await vi.advanceTimersByTimeAsync(5000)
  expect(hint.textContent).toBe('next document')
  expect(vi.getTimerCount()).toBe(0)
})
