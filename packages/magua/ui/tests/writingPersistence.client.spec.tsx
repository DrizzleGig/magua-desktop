// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chapter } from '@magua/novel-core/types'
import { RemoteCallError } from '../src/client/remote-error.ts'
import { AUTOSAVE_KEY } from '../src/client/preferences.ts'
import {
  RevisionOperations,
  useWritingPersistence,
  type UseWritingPersistenceOptions,
} from '../src/client/writing/useWritingPersistence.ts'

function chapter(revision: number, content: string): Chapter {
  return {
    id: 'c1',
    bookId: 'b1',
    title: '第一章',
    order: 1,
    revision,
    content,
    wordCount: content.length,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (error: unknown) => void = () => {}
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

describe('RevisionOperations', () => {
  it('scopes a command to a workspace, library, book and chapter and ignores a stale receipt', async () => {
    const calls = new RevisionOperations()
    const old = chapter(2, '旧稿')
    const held = deferred<Chapter>()
    const first = calls.dispatch('library', old, () => held.promise, 'pending')
    expect(calls.baseline('library', 'b1', 'c1')).toBe(old)
    expect(calls.baseline('library', 'b2', 'c1')).toBeUndefined()
    expect(calls.baseline('library', 'b1', 'c2')).toBeUndefined()
    expect(calls.baseline('elsewhere', 'b1', 'c1')).toBeUndefined()
    expect(new RevisionOperations().baseline('library', 'b1', 'c1')).toBeUndefined()
    const duplicate = vi.fn(async () => old)
    await expect(calls.dispatch('library', old, duplicate, 'pending')).rejects.toThrow('pending')
    expect(duplicate).not.toHaveBeenCalled()
    const check = (head: Chapter) => calls.check('library', 'b1', 'c1', async () => head, 'pending')
    await expect(check(old)).rejects.toThrow('pending')
    await expect(check({ ...old, bookId: 'b2' })).rejects.toThrow('pending')
    const head = chapter(3, '已变更')
    expect((await check(head)).complete()).toBe(true)
    const next = await calls.dispatch('library', head, async () => chapter(4, '下一稿'), 'pending')
    held.resolve(head)
    expect((await first).complete()).toBe(false)
    expect(calls.baseline('library', 'b1', 'c1')).toBe(head)
    expect(next.complete()).toBe(true)
    expect(next.complete()).toBe(false)
  })

  it('retains an unknown result across old or invalid checks but releases a definite refusal', async () => {
    const calls = new RevisionOperations()
    const old = chapter(3, '旧稿')
    const send = (failure: Error) => calls.dispatch('library', old, async () => { throw failure }, 'pending')
    for (const code of ['novel/conflict', 'novel/rejected']) {
      await expect(send(new RemoteCallError(code, code))).rejects.toThrow(code)
      expect(calls.baseline('library', 'b1', 'c1')).toBeUndefined()
    }
    const result = deferred<Chapter>()
    const inFlight = calls.dispatch('library', old, () => result.promise, 'pending')
    const read = deferred<Chapter>()
    const earlier = calls.check('library', 'b1', 'c1', () => read.promise, 'pending')
    result.reject(new Error('timeout'))
    await expect(inFlight).rejects.toThrow('timeout')
    read.resolve(old)
    await expect(earlier).rejects.toThrow('pending')
    for (const invalid of [chapter(2, '旧稿'), chapter(3, '不同'), chapter(NaN, '旧稿')]) {
      await expect(calls.check('library', 'b1', 'c1', async () => invalid, 'pending')).rejects.toThrow('pending')
    }
    expect(calls.baseline('library', 'b1', 'c1')).toBe(old)
    const verified = await calls.check('library', 'b1', 'c1', async () => old, 'pending')
    expect(verified.complete()).toBe(true)
    expect(calls.baseline('library', 'b1', 'c1')).toBeUndefined()
  })
})

interface MutableDocument {
  bookId: string | null
  chapter: Chapter | null
  content: string
}

interface Harness {
  document: MutableDocument
  writes: Array<{ content: string; baseRevision: number; done: ReturnType<typeof deferred<Chapter>> }>
  refresh: ReturnType<typeof vi.fn>
  error: ReturnType<typeof vi.fn>
  options: UseWritingPersistenceOptions
}

function harness(): Harness {
  const document: MutableDocument = { bookId: 'b1', chapter: chapter(1, '旧稿'), content: '旧稿' }
  const writes: Harness['writes'] = []
  const refresh = vi.fn(async () => {})
  const error = vi.fn()
  const options: UseWritingPersistenceOptions = {
    snapshot: { bookId: document.bookId, chapter: document.chapter, content: document.content },
    settleChapter: async () => document.chapter!,
    readCurrent: () => document,
    writeChapter: async (_bookId, _chapterId, content, baseRevision) => {
      const done = deferred<Chapter>()
      writes.push({ content, baseRevision, done })
      return await done.promise
    },
    commitSaved: (saved) => { document.chapter = saved },
    refreshAfterSave: refresh,
    busy: null,
    reportError: error,
    clearError: () => {},
  }
  return { document, writes, refresh, error, options }
}

beforeEach(() => { localStorage.setItem(AUTOSAVE_KEY, '0') })
afterEach(() => {
  cleanup()
  localStorage.removeItem(AUTOSAVE_KEY)
  vi.restoreAllMocks()
})

describe('useWritingPersistence', () => {
  it('serializes saves and uses the new revision for a later edit', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))

    h.document.content = '第一稿'
    const first = result.current.persistCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.document.content = '第二稿'
    const second = result.current.persistCurrent()
    h.writes[0]?.done.resolve(chapter(2, '第一稿'))
    await vi.waitFor(() => { expect(h.writes).toHaveLength(2) })
    expect(h.writes[1]?.baseRevision).toBe(2)
    h.writes[1]?.done.resolve(chapter(3, '第二稿'))
    await act(async () => { await Promise.all([first, second]) })

    expect(h.writes.map(write => write.content)).toEqual(['第一稿', '第二稿'])
    expect(h.refresh).toHaveBeenCalledTimes(2)
  })

  it('freezes the queued text and keeps later input dirty until it has its own save', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))
    h.document.content = 'one'
    const first = result.current.persistCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.document.content = 'two'
    const second = result.current.persistCurrent()
    h.document.content = 'three'
    h.writes[0]?.done.resolve(chapter(2, 'one'))
    await vi.waitFor(() => { expect(h.writes).toHaveLength(2) })
    expect(h.writes[1]).toMatchObject({ content: 'two', baseRevision: 2 })
    h.writes[1]?.done.resolve(chapter(3, 'two'))
    await act(async () => { await Promise.all([first, second]) })
    expect(result.current.saveState).toBe('dirty')
    expect(h.document.content).toBe('three')
  })

  it('cannot redirect an old queued write to a replacement editor or reuse its receipt on return', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))
    h.document.content = 'one'
    const first = result.current.persistCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.document.content = 'two'
    const second = result.current.persistCurrent()
    act(() => { result.current.reset() })
    h.document.chapter = { ...chapter(8, 'another'), id: 'c2' }
    h.document.content = 'other draft'
    h.writes[0]?.done.resolve(chapter(2, 'one'))
    await act(async () => { await Promise.all([first, second]) })
    expect(h.writes).toHaveLength(1)
    expect(h.refresh).not.toHaveBeenCalled()
    expect(h.document.chapter.id).toBe('c2')
    expect(h.document.content).toBe('other draft')
  })

  it('waits for an in-flight save even if the author has typed the old baseline back', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))
    h.document.content = 'one'
    const first = result.current.persistCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.document.content = '旧稿'
    const drain = result.current.drain()
    h.writes[0]?.done.resolve(chapter(2, 'one'))
    await vi.waitFor(() => { expect(h.writes).toHaveLength(2) })
    expect(h.writes[1]).toMatchObject({ content: '旧稿', baseRevision: 2 })
    h.writes[1]?.done.resolve(chapter(3, '旧稿'))
    await act(async () => { await first; expect(await drain).toEqual({ ok: true, revision: 3 }) })
  })

  it('drains to the Host revision the final content was saved at', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))
    h.document.content = '待切换的稿子'
    const draining = result.current.drain()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.writes[0]?.done.resolve(chapter(9, '待切换的稿子'))
    await act(async () => { await draining })
    expect(await draining).toEqual({ ok: true, revision: 9 })
  })

  it('does not block unload when no chapter is open', () => {
    const h = harness()
    h.document.chapter = null
    h.document.content = ''
    renderHook(() => useWritingPersistence(h.options))
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  it('blocks unload while the editor has unsaved content', () => {
    const h = harness()
    h.document.content = '未保存的新内容'
    renderHook(() => useWritingPersistence(h.options))
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('keeps flushing while the author types during a save', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))
    h.document.content = '第一段'
    const flushing = result.current.flushCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })

    h.document.content = '第一段继续写'
    h.writes[0]?.done.resolve(chapter(2, '第一段'))
    await vi.waitFor(() => { expect(h.writes).toHaveLength(2) })
    expect(h.writes[1]?.baseRevision).toBe(2)
    h.writes[1]?.done.resolve(chapter(3, '第一段继续写'))
    await act(async () => { await flushing })

    expect(h.writes.map(write => write.content)).toEqual(['第一段', '第一段继续写'])
    expect(h.document.chapter?.content).toBe('第一段继续写')
  })

  it('keeps a failed autosave pending through a failed drain, then saves the last hand text once', async () => {
    vi.useFakeTimers()
    try {
      localStorage.setItem(AUTOSAVE_KEY, '1')
      const h = harness()
      h.document.content = '中间稿'
      const settle = vi.fn<UseWritingPersistenceOptions['settleChapter']>()
        .mockRejectedValueOnce(new Error('still writing'))
        .mockRejectedValueOnce(new Error('journal unavailable'))
        .mockResolvedValueOnce(chapter(2, '中间稿'))
      const { result, rerender } = renderHook(() => useWritingPersistence({
        ...h.options, settleChapter: settle, snapshot: { ...h.document },
      }))
      await act(async () => { await vi.advanceTimersByTimeAsync(1800) })
      expect(h.writes).toHaveLength(1)
      await act(async () => { h.writes[0]!.done.reject(new Error('timeout')) })
      h.document.content = '旧稿'
      rerender()
      expect(result.current.review?.latest).toBeNull()
      const warning = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(warning)
      expect(warning.defaultPrevented).toBe(true)
      await act(async () => { expect(await result.current.drain()).toEqual({ ok: false, revision: 1 }) })
      await act(async () => { await vi.advanceTimersByTimeAsync(5400) })
      expect(h.writes).toHaveLength(1)
      const retry = result.current.drain()
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(h.writes[1]).toMatchObject({ baseRevision: 2, content: '旧稿' })
      h.writes[1]!.done.resolve(chapter(3, '旧稿'))
      await act(async () => { expect(await retry).toEqual({ ok: true, revision: 3 }) })
      expect(await result.current.drain()).toEqual({ ok: true, revision: 3 })
      expect(settle).toHaveBeenCalledTimes(3)
      expect(h.writes).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves without an extra revision on a confirmed failure before the journal was created', async () => {
    const h = harness()
    const check = deferred<Chapter>()
    const { result } = renderHook(() => useWritingPersistence({ ...h.options, settleChapter: () => check.promise }))
    h.document.content = '中间稿'
    const save = result.current.flushCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.writes[0]!.done.reject(new Error('failed before commit'))
    h.document.content = '旧稿'
    const warning = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(warning)
    expect(warning.defaultPrevented).toBe(true)
    await act(async () => {
      check.resolve(chapter(1, '旧稿'))
      expect(await save).toBe(false)
    })
    expect(await result.current.drain()).toEqual({ ok: true, revision: 1 })
    expect(h.writes).toHaveLength(1)
  })

  it('reports a failed save and can retry it', async () => {
    const h = harness()
    const { result } = renderHook(() => useWritingPersistence(h.options))
    h.document.content = '会失败'
    const failed = result.current.flushCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(1) })
    h.writes[0]?.done.reject(new Error('network down'))
    await act(async () => { await failed })

    expect(h.error).toHaveBeenCalledWith('network down')
    expect(result.current.saveState).toBe('error')

    const retry = result.current.flushCurrent()
    await vi.waitFor(() => { expect(h.writes).toHaveLength(2) })
    h.writes[1]?.done.resolve(chapter(2, '会失败'))
    await act(async () => { await retry })
    expect(result.current.saveState).toBe('saved')
  })
})
