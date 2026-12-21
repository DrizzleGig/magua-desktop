/** Complete review shared by the conversation and the chapter editor. */
import { useState } from 'react'
import type { Chapter, Draft, DraftReviewSnapshot } from '@magua/novel-core/types'
import type { zh } from '../locales.ts'
import { DraftDiff } from '../DraftDiff.tsx'
import { draftImpact } from '../draft-diff.ts'
import { reviewEligibility } from './draftReviews.ts'
import css from '../HomePage.module.css'
import card from '../NovelDraftRow.module.css'

interface ComparisonProps {
  readonly chapter: Chapter
  readonly draft: Draft
  readonly originals?: DraftReviewSnapshot['originals'] | undefined
  readonly compact?: boolean
  readonly t: (key: keyof typeof zh, params?: Record<string, string | number>) => string
}

/**
 * Compare against the actual base when available. The current text stays accessible on conflicts.
 * @param props - chapter, candidate, optional earlier prose and display mode.
 * @returns complete prose, impact and a line comparison.
 */
export function DraftComparison({ chapter, draft, originals, compact, t }: ComparisonProps) {
  const [full, setFull] = useState(false)
  const { owned, stale } = reviewEligibility(chapter, draft)
  if (!owned) return <p className={css.warning}>{t('chapterTargetChanged')}</p>
  const baseline = stale ? originals?.find(item => item.revision === draft.baseRevision)?.content : chapter.content
  const impact = draftImpact(chapter.content, draft.content)
  const prose = compact ? card.preview : css.draftProse
  const text = <>
    {stale && baseline !== undefined && <>
      <p className={css.meta}>{t('draftBaseline')} · {t('draftRevision', { revision: draft.baseRevision })}</p>
      <pre className={prose}>{baseline || t('draftEmpty')}</pre>
    </>}
    <p className={css.meta}>{t('draftOriginal')} · {t('draftRevision', { revision: chapter.revision })}</p>
    <pre className={prose}>{chapter.content || t('draftEmpty')}</pre>
    <p className={css.meta}>{t('drafts')}</p>
    <pre className={prose}>{draft.content || t('draftEmpty')}</pre>
  </>
  const diff = <>
    {stale && <p className={css.meta}>{baseline === undefined ? t('draftBaselineMissing') : t('draftBaseline')}</p>}
    <DraftDiff
      before={baseline ?? chapter.content}
      after={draft.content}
      labels={{ added: t('diffAdded'), removed: t('diffRemoved'), empty: t('diffEmpty') }}
    />
  </>
  return <>
    {stale && draft.status === 'proposed' && <p className={compact ? card.warning : css.warning}>{t('draftStale')}</p>}
    {draft.status === 'applied' && draft.appliedRevision !== undefined && (
      <p className={css.meta}>{t('draftApplied')} · {t('draftRevision', { revision: draft.appliedRevision })}</p>
    )}
    <p className={compact ? card.impact : css.muted}>
      {t('draftNextWords')} {impact.after} · {t('draftCurrentWords')} {impact.before} ·{' '}
      {t('draftDelta')} {impact.delta >= 0 ? '+' : ''}{impact.delta}
    </p>
    {compact ? <>
      <div className={card.tabs}>
        <button type="button" aria-pressed={!full} className={full ? card.tab : card.tabActive} onClick={() => { setFull(false) }}>
          {t('diff')}
        </button>
        <button type="button" aria-pressed={full} className={full ? card.tabActive : card.tab} onClick={() => { setFull(true) }}>
          {t('fullText')}
        </button>
      </div>
      {full ? text : diff}
    </> : <>
      <details className={css.draftDiff}>
        <summary className={css.historySummary}>{t('fullText')}</summary>
        {text}
      </details>
      <details className={css.draftDiff}>
        <summary className={css.historySummary}>{t('diff')}</summary>
        {diff}
      </details>
    </>}
  </>
}
