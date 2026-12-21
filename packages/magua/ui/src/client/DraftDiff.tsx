/** Rendered line diff for a proposed novel draft. */
import { useMemo } from 'react'
import type { DraftReviewSnapshot } from '@magua/novel-core/types'
import type { zh } from './locales.ts'
import { diffProse } from './draft-diff.ts'
import css from './DraftDiff.module.css'

/** Copy the diff renderer needs from its host page. */
export interface DraftDiffLabels {
  /** Label for added lines. */
  added: string
  /** Label for removed lines. */
  removed: string
  /** Shown when both sides are empty. */
  empty: string
}

/** Props for one rendered draft diff. */
export interface DraftDiffProps {
  /** Current committed prose. */
  before: string
  /** Proposed draft prose. */
  after: string
  /** Localized labels. */
  labels: DraftDiffLabels
}

/**
 * Render the line difference between committed prose and a draft.
 * @param props - both prose versions and localized labels.
 * @returns the diff block.
 */
export function DraftDiff({ before, after, labels }: DraftDiffProps) {
  const diff = useMemo(() => diffProse(before, after), [before, after])
  if (diff.lines.length === 0) return <p className={css.empty}>{labels.empty}</p>
  return (
    <div className={css.diff}>
      <p className={css.summary}>
        <span className={css.addedCount}>{labels.added} {diff.added}</span>
        <span className={css.removedCount}>{labels.removed} {diff.removed}</span>
      </p>
      <div className={css.lines}>
        {diff.lines.map((line, index) => (
          <span key={index} className={`${css.line} ${css[line.kind]}`}>
            <span className={css.marker} aria-hidden="true">
              {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
            </span>
            <span className={css.text}>{line.text === '' ? '\u00a0' : line.text}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Explain the current chapter's origin separately from a candidate's terminal decision.
 * @param props - latest verified review and localized text.
 * @returns the revision restored by the most recent undo or redo, if any.
 */
export function DraftRestoration({ snapshot, t }: {
  readonly snapshot: DraftReviewSnapshot
  readonly t: (key: keyof typeof zh, params?: Record<string, string | number>) => string
}) {
  const from = snapshot.restoration
  if (!from) return null
  const action = t(from.source === 'undo' ? 'revisionSourceUndo' : 'revisionSourceRedo')
  return <div>{t('draftRestoredFrom', { action, revision: from.revision })}</div>
}
