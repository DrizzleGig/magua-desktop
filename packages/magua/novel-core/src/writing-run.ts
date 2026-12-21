/**
 * Single-agent writing attempts with one timeout and distinguishable failures.
 *
 * The runner never writes prose. It returns either normalized text plus its
 * route, or a failure classified as timeout, caller abort, empty output, or
 * provider failure, so callers can offer retry or revise without conflating
 * those states.
 */
import { resolveWritingRoute, type WritingRoutePolicy } from './writing-route.ts'
import type { WritingStage } from './writing-context.ts'

/** Failure classes a writing attempt exposes to its caller. */
export type WritingFailureKind = 'timeout' | 'aborted' | 'empty' | 'failed'

/** One failed writing attempt. */
export interface WritingAttemptFailure {
  readonly kind: WritingFailureKind
  readonly message: string
  readonly stage: WritingStage
  readonly elapsedMs: number
  readonly timeoutMs: number
}

/** Discriminated result of one generation attempt. */
export type WritingAttemptResult =
  | {
    readonly ok: true
    readonly stage: WritingStage
    readonly text: string
    readonly elapsedMs: number
    readonly route: WritingRoutePolicy
  }
  | {
    readonly ok: false
    readonly stage: WritingStage
    readonly elapsedMs: number
    readonly route: WritingRoutePolicy
    readonly error: WritingAttemptFailure
  }

/** Inputs for one attempt. */
export interface WritingAttemptOptions {
  readonly stage: WritingStage
  readonly mode: string
  readonly generate: (signal: AbortSignal) => Promise<string>
  /** Overrides the route timeout; primarily for tests and explicit operations. */
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly now?: () => number
}

class AttemptTimeout extends Error {
  constructor() {
    super('写作生成超时')
    this.name = 'AttemptTimeout'
  }
}

class AttemptAborted extends Error {
  constructor() {
    super('写作生成已取消')
    this.name = 'AttemptAborted'
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Run one draft, revise, or review generation under its route timeout.
 * @param options - stage, mode, generator, optional caller signal and timeout.
 * @returns normalized text or a classified failure; this function does not throw.
 */
export async function runWritingAttempt(options: WritingAttemptOptions): Promise<WritingAttemptResult> {
  const route = resolveWritingRoute(options.stage, options.mode)
  const timeoutMs = options.timeoutMs ?? route.timeoutMs
  const now = options.now ?? Date.now
  const startedAt = now()
  if (options.signal?.aborted === true) {
    return {
      ok: false,
      stage: options.stage,
      elapsedMs: 0,
      route,
      error: { kind: 'aborted', message: '写作生成已取消', stage: options.stage, elapsedMs: 0, timeoutMs },
    }
  }
  const controller = new AbortController()
  let timedOut = false
  let aborted = false
  const onAbort = (): void => {
    aborted = true
    controller.abort()
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
      reject(new AttemptTimeout())
    }, timeoutMs)
  })
  let abortListener: (() => void) | undefined
  const abort = new Promise<never>((_, reject) => {
    if (options.signal === undefined) return
    abortListener = () => { reject(new AttemptAborted()) }
    options.signal.addEventListener('abort', abortListener, { once: true })
  })
  let text: string
  try {
    const generation = options.generate(controller.signal)
    text = await Promise.race([generation, timeout, abort])
  } catch (error: unknown) {
    const elapsedMs = Math.max(0, now() - startedAt)
    const kind: WritingFailureKind = timedOut
      ? 'timeout'
      : aborted || error instanceof AttemptAborted
        ? 'aborted'
        : 'failed'
    return {
      ok: false,
      stage: options.stage,
      elapsedMs,
      route,
      error: {
        kind,
        message: kind === 'timeout' ? '写作生成超时' : errorMessage(error),
        stage: options.stage,
        elapsedMs,
        timeoutMs,
      },
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
    if (options.signal !== undefined && abortListener !== undefined) {
      options.signal.removeEventListener('abort', abortListener)
    }
  }
  const elapsedMs = Math.max(0, now() - startedAt)
  const trimmed = text.trim()
  if (trimmed === '') {
    return {
      ok: false,
      stage: options.stage,
      elapsedMs,
      route,
      error: { kind: 'empty', message: '模型没有返回正文', stage: options.stage, elapsedMs, timeoutMs },
    }
  }
  return { ok: true, stage: options.stage, text: trimmed, elapsedMs, route }
}

/** Inputs for a draft followed by a revise attempt. */
export interface DraftReviseOptions {
  readonly mode: string
  readonly draft: (signal: AbortSignal) => Promise<string>
  readonly revise: (draftText: string, signal: AbortSignal) => Promise<string>
  readonly signal?: AbortSignal
  readonly now?: () => number
  readonly draftTimeoutMs?: number
  readonly reviseTimeoutMs?: number
}

/** Outcome of a draft/revise sequence. */
export interface DraftReviseResult {
  readonly draft: WritingAttemptResult
  readonly revise?: WritingAttemptResult
}

/**
 * Run a draft, then revise only from a successful draft.
 * @param options - mode, both generators, optional shared signal and timeouts.
 * @returns draft result and, when drafting succeeded, the revise result.
 */
export async function runDraftRevise(options: DraftReviseOptions): Promise<DraftReviseResult> {
  const draft = await runWritingAttempt({
    stage: 'draft',
    mode: options.mode,
    generate: options.draft,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.draftTimeoutMs === undefined ? {} : { timeoutMs: options.draftTimeoutMs }),
  })
  if (!draft.ok) return { draft }
  const revise = await runWritingAttempt({
    stage: 'revise',
    mode: options.mode,
    generate: signal => options.revise(draft.text, signal),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.reviseTimeoutMs === undefined ? {} : { timeoutMs: options.reviseTimeoutMs }),
  })
  return { draft, revise }
}

/** A randomized pair that hides which side is the baseline. */
export interface BlindPair<Value> {
  readonly left: Value
  readonly right: Value
  readonly reveal: () => 'baseline-left' | 'baseline-right'
}

/**
 * Randomize two candidates for a blind comparison without inventing a score.
 * @param baseline - current or baseline candidate.
 * @param candidate - new candidate.
 * @param random - injectable RNG; values below 0.5 put the baseline left.
 * @returns display order plus the unblinding function.
 */
export function blindPair<Value>(baseline: Value, candidate: Value, random: () => number = Math.random): BlindPair<Value> {
  const baselineLeft = random() < 0.5
  return {
    left: baselineLeft ? baseline : candidate,
    right: baselineLeft ? candidate : baseline,
    reveal: () => baselineLeft ? 'baseline-left' : 'baseline-right',
  }
}

/**
 * Map a blind side choice to the original candidate.
 * @param pair - pair returned by {@link blindPair}.
 * @param choice - chosen display side.
 * @returns which original value the reader preferred.
 */
export function resolveBlindChoice<Value>(pair: BlindPair<Value>, choice: 'left' | 'right'): 'baseline' | 'candidate' {
  const baselineSide = pair.reveal() === 'baseline-left' ? 'left' : 'right'
  return baselineSide === choice ? 'baseline' : 'candidate'
}
