/** Deterministic generation policy for one writing stage. */
import type { WritingStage } from './writing-context.ts'

/** Model-facing generation policy resolved before a writing call. */
export interface WritingRoutePolicy {
  /** Stage this policy applies to. */
  readonly stage: WritingStage
  /** Workspace mode copied from the task. */
  readonly mode: string
  /** Sampling temperature; review is deliberately less random. */
  readonly temperature: number
  /** Maximum output tokens the caller should request. */
  readonly maxOutputTokens: number
  /** Wall-clock timeout for one generation attempt. */
  readonly timeoutMs: number
}

const STAGE_POLICY: Readonly<Record<WritingStage, Pick<WritingRoutePolicy, 'temperature' | 'maxOutputTokens' | 'timeoutMs'>>> = {
  draft: { temperature: 0.8, maxOutputTokens: 6000, timeoutMs: 180_000 },
  revise: { temperature: 0.3, maxOutputTokens: 4000, timeoutMs: 120_000 },
  review: { temperature: 0.1, maxOutputTokens: 1200, timeoutMs: 60_000 },
}

/**
 * Resolve the generation policy for a stage and workspace mode.
 * @param stage - draft, revise, or review.
 * @param mode - workspace mode copied into the policy.
 * @returns deterministic temperature, output budget, and timeout.
 */
export function resolveWritingRoute(stage: WritingStage, mode: string): WritingRoutePolicy {
  return { stage, mode, ...STAGE_POLICY[stage] }
}
