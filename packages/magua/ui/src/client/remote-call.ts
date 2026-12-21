/** Await one Remote result while keeping its failure code and structured details. */
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { RemoteCallError } from './remote-error.ts'

/**
 * Resolve a Remote result or throw its structured error; a timeout remains a plain Error.
 * @param answer - pending Remote result.
 * @param timeoutMs - maximum wait in milliseconds before the timeout error.
 * @returns the successful value.
 */
export async function callWithTimeout<T>(answer: Promise<RemoteResult<T>>, timeoutMs: number): Promise<T> {
  const result = await Promise.race([
    answer,
    new Promise<never>((_, reject) => {
      setTimeout(() => { reject(new Error('Remote call timed out')) }, timeoutMs)
    }),
  ])
  if (!result.ok) {
    const details: Record<string, unknown> = { ...result.error.details }
    throw new RemoteCallError(result.error.code, result.error.message, details)
  }
  return result.value
}
