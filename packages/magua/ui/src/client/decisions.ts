/** Decision-gate view: the latest record, the record for the open revision, and expiry. */
import type { ChapterDecision } from '@magua/novel-core/types'

/** What the workbench card shows for the open chapter. */
export interface DecisionView {
  /** Record made against the currently open revision. */
  readonly current?: ChapterDecision
  /** Newest record of any revision. */
  readonly latest?: ChapterDecision
  /** The newest record targets an older revision than the open chapter. */
  readonly stale: boolean
}

/**
 * Resolve the decision card state.
 * @param decisions - newest-first records for one chapter.
 * @param revision - open chapter revision, or undefined before a chapter is loaded.
 * @returns current record, newest record, and whether the newest is stale.
 */
export function decisionView(
  decisions: readonly ChapterDecision[],
  revision: number | undefined,
): DecisionView {
  const latest = decisions[0]
  const current = revision === undefined ? undefined : decisions.find(item => item.revision === revision)
  return {
    ...(current === undefined ? {} : { current }),
    ...(latest === undefined ? {} : { latest }),
    stale: current === undefined && latest !== undefined,
  }
}
