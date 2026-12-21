/** Failed Remote calls keep their server code and details without changing messages or timeout errors. */
import { describe, expect, it } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@magua/api-novel'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { callWithTimeout } from '../src/client/remote-call.ts'
import { RemoteCallError } from '../src/client/remote-error.ts'

describe('callWithTimeout failure metadata', () => {
  it('preserves code, details and the original message from a failed Remote result', async () => {
    const message = 'Draft d1 targets revision 1; chapter is at 3'
    const result: RemoteResult<{ id: string }> = {
      ok: false,
      error: new RemoteError('novel/conflict', message, { currentRevision: 3 }),
    }
    let failure: unknown
    try {
      await callWithTimeout(Promise.resolve(result), 1_000)
    } catch (caught) {
      failure = caught
    }
    expect(failure).toBeInstanceOf(RemoteCallError)
    expect(failure).toBeInstanceOf(Error)
    const remote = failure as RemoteCallError
    expect(remote.code).toBe('novel/conflict')
    expect(remote.details).toEqual({ currentRevision: 3 })
    expect(remote.message).toBe(message)
  })

  it('keeps another server failure code and details intact', async () => {
    const message = 'Draft d1 is discarded, not proposed'
    const result: RemoteResult<never> = {
      ok: false,
      error: new RemoteError('novel/rejected', message, { code: 'DRAFT_NOT_PROPOSED' }),
    }
    let failure: unknown
    try {
      await callWithTimeout(Promise.resolve(result), 1_000)
    } catch (caught) {
      failure = caught
    }
    expect(failure).toBeInstanceOf(RemoteCallError)
    const remote = failure as RemoteCallError
    expect(remote.code).toBe('novel/rejected')
    expect(remote.details).toEqual({ code: 'DRAFT_NOT_PROPOSED' })
    expect(remote.message).toBe(message)
  })

  it('returns the successful value unchanged', async () => {
    const result: RemoteResult<{ id: string }> = { ok: true, value: { id: 'chapter-1' } }
    await expect(callWithTimeout(Promise.resolve(result), 1_000)).resolves.toEqual({ id: 'chapter-1' })
  })

  it('keeps a timeout as a plain Error without remote metadata', async () => {
    const pending = new Promise<RemoteResult<string>>(() => {})
    let failure: unknown
    try {
      await callWithTimeout(pending, 5)
    } catch (caught) {
      failure = caught
    }
    expect(failure).toBeInstanceOf(Error)
    expect(failure).not.toBeInstanceOf(RemoteCallError)
    expect((failure as Error).message).toBe('Remote call timed out')
  })
})
