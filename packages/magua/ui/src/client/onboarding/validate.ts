/** Format rules for the first-run API key step. */

/** Which provider the author picked on the setup page. */
export type KeyProvider = 'deepseek' | 'custom'

/** What the setup form holds before it is saved. */
export interface KeyDraft {
  provider: KeyProvider
  apiKey: string
  baseURL?: string
  model?: string
}

/** Why a draft cannot be saved. */
export type KeyDraftProblem = 'empty' | 'format' | 'base-url' | 'model' | 'base-url-format'

/** The validation outcome. */
export type KeyDraftResult = { ok: true } | { ok: false; problem: KeyDraftProblem }

/** DeepSeek keys are `sk-` followed by at least 16 URL-safe characters. */
const DEEPSEEK_KEY = /^sk-[A-Za-z0-9_-]{16,}$/u

/**
 * Validate a key draft before saving it.
 * @param draft - the form values.
 * @returns ok, or the first problem the page should explain inline.
 */
export function validateKeyDraft(draft: KeyDraft): KeyDraftResult {
  const key = draft.apiKey.trim()
  if (key === '') return { ok: false, problem: 'empty' }
  if (draft.provider === 'deepseek') {
    return DEEPSEEK_KEY.test(key) ? { ok: true } : { ok: false, problem: 'format' }
  }
  const baseURL = draft.baseURL?.trim() ?? ''
  if (baseURL === '') return { ok: false, problem: 'base-url' }
  if (!/^https?:\/\/\S+$/u.test(baseURL)) return { ok: false, problem: 'base-url-format' }
  if ((draft.model ?? '').trim() === '') return { ok: false, problem: 'model' }
  return { ok: true }
}

/** @param provider - the selected provider. @returns whether the page shows the advanced fields. */
export function needsCustomFields(provider: KeyProvider): boolean {
  return provider === 'custom'
}
