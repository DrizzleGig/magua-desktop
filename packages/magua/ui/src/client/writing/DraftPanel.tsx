/** Candidate drafts for the open chapter, including stale-base warning and diff preview. */
import { useEffect, useRef, useState } from 'react'
import type { Chapter, Draft, DraftEvidence, DraftReviewSnapshot } from '@magua/novel-core/types'
import type { WritingTaskRecord } from '@magua/api-novel'
import type { zh } from '../locales.ts'
import { DraftRestoration } from '../DraftDiff.tsx'
import { DraftReviewBody } from './DraftReviewBody.tsx'
import { reviewEligibility } from './draftReviews.ts'
import css from '../HomePage.module.css'

/** Props for the candidate-draft list. */
export interface DraftPanelProps {
  readonly chapter: Chapter
  readonly bookTitle?: string
  readonly projection?: DraftReviewSnapshot | null
  readonly reviewId?: string | null
  readonly unverified?: ReadonlySet<string> | null
  readonly draftsUnavailable?: boolean
  readonly drafts: readonly Draft[]
  readonly tasks: readonly WritingTaskRecord[]
  readonly dirty?: boolean
  readonly busy: string | null
  readonly t: (key: keyof typeof zh, params?: Record<string, string | number>) => string
  onApplyDraft(draft: Draft): void
  onDiscardDraft(draft: Draft): void
  onGenerateDraft(stage: 'draft' | 'revise', instruction: string): void
}

/** Collapsible provenance shown only for candidates that carry generation evidence. */
function DraftEvidenceDetails({ evidence, t }: { evidence: DraftEvidence; t: DraftPanelProps['t'] }) {
  const stage = evidence.stage === 'revise' ? t('draftEvidenceStageRevise') : t('draftEvidenceStageDraft')
  const effort = evidence.model.reasoningEffort === undefined
    ? ''
    : ` · ${t('draftEvidenceEffort')}: ${evidence.model.reasoningEffort}`
  return (
    <details className={css.draftEvidence}>
      <summary>{t('draftEvidence')}</summary>
      <dl className={css.draftEvidenceBody}>
        <div className={css.draftEvidenceRow}>
          <dt>{t('draftEvidenceStage')}</dt>
          <dd>{stage}</dd>
        </div>
        <div className={css.draftEvidenceRow}>
          <dt>{t('draftEvidenceModel')}</dt>
          <dd>{evidence.model.provider} / {evidence.model.model}{effort}</dd>
        </div>
        {evidence.instruction !== '' && (
          <div className={css.draftEvidenceRow}>
            <dt>{t('draftEvidenceInstruction')}</dt>
            <dd>
              {evidence.instruction}
              {evidence.instructionTruncated === true ? ` · ${t('draftEvidenceInstructionTruncated')}` : ''}
            </dd>
          </div>
        )}
        <div className={css.draftEvidenceRow}>
          <dt>{t('draftEvidenceContext')}</dt>
          <dd>
            {t('draftEvidenceSections')}: {evidence.context.sectionCount}
            {evidence.context.sectionKinds.length === 0 ? '' : ` (${evidence.context.sectionKinds.join(', ')})`}
            {' · '}
            {t('draftEvidenceCitations')}: {evidence.context.citationCount}
            {evidence.textTruncated ? ` · ${t('draftEvidenceTextTruncated')}` : ''}
          </dd>
        </div>
        {evidence.gaps.length > 0 && (
          <div className={css.draftEvidenceRow}>
            <dt>{t('draftEvidenceGaps')}</dt>
            <dd>
              {evidence.gaps.join(' · ')}
              {evidence.gapsTruncated === true ? ` · ${t('draftEvidenceGapsTruncated')}` : ''}
            </dd>
          </div>
        )}
        {evidence.citations.length > 0 && (
          <div className={css.draftEvidenceRow}>
            <dt>{t('draftEvidenceCitationSources')}</dt>
            <dd>
              <ul className={css.draftEvidenceCitations}>
                {evidence.citations.map((citation, index) => (
                  <li key={`${citation.section}:${citation.sourceKind}:${citation.sourceId}:${String(index)}`}>
                    {citation.section} · {citation.sourceKind}
                    {citation.title === undefined ? '' : ` · ${citation.title}`}
                    {' · '}
                    {citation.sourceId}
                    {citation.revision === undefined ? '' : ` · ${t('draftRevision', { revision: citation.revision })}`}
                    {citation.freshness === undefined ? '' : ` · ${citation.freshness}`}
                    {citation.chapterId === undefined ? '' : ` · ${citation.chapterId}`}
                  </li>
                ))}
              </ul>
              {evidence.citationsTruncated === true && (
                <span>{t('draftEvidenceCitationsTruncated')}</span>
              )}
            </dd>
          </div>
        )}
      </dl>
    </details>
  )
}

/**
 * Render proposed drafts against the current chapter revision.
 * @param props - chapter baseline, drafts, and author decisions.
 * @returns the draft area.
 */
export function DraftPanel(props: DraftPanelProps) {
  const { chapter, drafts, tasks, busy, t, onApplyDraft, onDiscardDraft, onGenerateDraft } = props
  const source = props.projection
  const latest = source && source.chapter.bookId === chapter.bookId && source.chapter.id === chapter.id
    && source.chapter.revision >= chapter.revision ? source.chapter : chapter
  const different = latest.revision !== chapter.revision || latest.content !== chapter.content
  const [instruction, setInstruction] = useState('')
  const [decision, setDecision] = useState<{ chapter: Chapter; draft: Draft; action: 'apply' | 'discard' } | null>(null)
  const highlighted = useRef<HTMLLIElement>(null)
  const focusAction = useRef<HTMLButtonElement>(null)
  const returning = useRef<typeof decision>(null)
  const active = decision && decision.chapter === chapter && drafts.includes(decision.draft)
    && !props.dirty && !different && !props.draftsUnavailable && busy === null ? decision : null
  const opening = busy === 'review' || busy === 'reload-parts'
  const visibleReview = opening || props.draftsUnavailable ? null : drafts.find(draft => draft.id === props.reviewId)?.id
  useEffect(() => {
    if (visibleReview) highlighted.current?.focus()
  }, [visibleReview])
  useEffect(() => {
    if (decision && !active) setDecision(null)
    if (active || returning.current) focusAction.current?.focus()
    returning.current = null
  }, [active, decision])
  const cancel = (): void => {
    returning.current = active
    setDecision(null)
  }
  return (
    <div className={css.draftArea} data-draft-area="">
      <h3 className={css.sectionTitle}>{t('drafts')}</h3>
      {source && source.chapter === latest && !props.draftsUnavailable && <DraftRestoration snapshot={source} t={t} />}
      <div className={css.draftGenerate}>
        <input
          className={css.input}
          value={instruction}
          placeholder={t('draftInstruction')}
          aria-label={t('draftInstruction')}
          onChange={(event) => { setInstruction(event.target.value) }}
        />
        <button
          type="button"
          className={css.button}
          disabled={busy !== null}
          onClick={() => { onGenerateDraft('draft', instruction) }}
        >
          {t('draftGenerate')}
        </button>
        <button
          type="button"
          className={css.buttonSecondary}
          disabled={busy !== null || chapter.content.trim() === ''}
          onClick={() => { onGenerateDraft('revise', instruction) }}
        >
          {t('draftRevise')}
        </button>
      </div>
      {tasks.length > 0 && (
        <details className={css.draftTasks}>
          <summary>{t('draftTasks')} ({tasks.length})</summary>
          <ul className={css.list}>
            {tasks.map(task => {
              const parts = [t('draftTaskMeta', {
                stage: task.stage,
                status: task.status,
                seconds: Math.round(task.elapsedMs / 1000),
                chars: task.outputChars,
                temperature: Math.round(task.temperature * 100) / 100,
                maxTokens: task.maxOutputTokens,
              })]
              if (task.model !== undefined) {
                parts.push(`${task.model.provider}/${task.model.model}${task.model.reasoningEffort === undefined ? '' : `/${task.model.reasoningEffort}`}`)
              }
              if (task.error !== undefined) parts.push(task.error)
              if (task.contextSections !== undefined) {
                parts.push(t('draftTaskContext', { sections: task.contextSections, citations: task.contextCitations ?? 0 }))
                if (task.contextTextTruncated === true) parts.push(t('draftTaskTruncated'))
                if ((task.contextGaps?.length ?? 0) > 0) parts.push(t('draftTaskGaps', { count: task.contextGaps?.length ?? 0 }))
              }
              return <li key={task.id} className={css.meta}>{parts.join(' · ')}</li>
            })}
          </ul>
        </details>
      )}
      {different && <p className={css.warning}>{t('chapterTargetChanged')}</p>}
      {props.dirty && drafts.some(row => row.status === 'proposed') && <p className={css.warning}>{t('draftSaveFirst')}</p>}
      {props.draftsUnavailable ? null : drafts.length === 0
        ? <p className={css.muted}>{t('noDrafts')}</p>
        : (
          <ul className={css.list}>
            {drafts.map((draft) => {
              const allowed = reviewEligibility(latest, draft)
              const stale = !allowed.apply
              const blocked = different || draft.revisionScope === 'source' || !allowed.discard || busy !== null || props.dirty || props.unverified?.has(draft.id)
              const confirming = active?.draft === draft ? active.action : null
              const selected = draft.id === props.reviewId
              const confirm = (): void => {
                if (!confirming || blocked) return
                setDecision(null)
                if (confirming === 'discard') onDiscardDraft(draft)
                else if (!stale) onApplyDraft(draft)
              }
              return (
                <li
                  key={draft.id} className={css.draft} ref={selected ? highlighted : undefined}
                  tabIndex={selected ? -1 : undefined} data-review={selected}
                  onKeyDown={event => {
                    if (event.key === 'Escape' && confirming) {
                      event.stopPropagation()
                      cancel()
                    }
                  }}
                >
                  <div className={css.draftTarget}>
                    {props.bookTitle && `${props.bookTitle} · `}{latest.title} · {t('currentRevision')} {t('draftRevision', { revision: latest.revision })}
                  </div>
                  <div className={css.draftRow}>
                    <span className={css.meta}>{draft.status} · {t('draftRevision', { revision: draft.baseRevision })} → {draft.content.length}</span>
                    {confirming
                      ? (
                        <div className={css.row}>
                          <button ref={focusAction} type="button" className={css.button} disabled={blocked || (confirming === 'apply' && stale)} onClick={confirm}>
                            {t(confirming === 'apply' ? 'draftApplyConfirmAction' : 'draftDiscardConfirm')}
                          </button>
                          <button type="button" className={css.buttonSecondary} onClick={cancel}>
                            {t('draftApplyCancel')}
                          </button>
                        </div>
                      )
                      : draft.status === 'proposed' ? (
                        <div className={css.row}>
                          <button
                            type="button" className={css.button} disabled={blocked || stale}
                            ref={returning.current?.action === 'apply' && returning.current.draft === draft ? focusAction : undefined}
                            onClick={() => { setDecision({ chapter, draft, action: 'apply' }) }}
                          >{t('apply')}</button>
                          <button
                            type="button" className={css.buttonSecondary} disabled={blocked}
                            ref={returning.current?.action === 'discard' && returning.current.draft === draft ? focusAction : undefined}
                            onClick={() => { setDecision({ chapter, draft, action: 'discard' }) }}
                          >{t('discard')}</button>
                        </div>
                      ) : <span>{t(draft.status === 'applied' ? 'draftApplied' : 'draftDiscarded')}</span>}
                  </div>
                  {confirming && (
                    <p className={css.warning} role="alert">{t(confirming === 'apply' ? 'draftApplyConfirm' : 'draftDiscardNotice')}</p>
                  )}
                  {confirming === 'apply' && <span className={css.meta}>{t('draftUndoHint')}</span>}
                  <DraftReviewBody chapter={latest} draft={draft} originals={source?.originals} t={t} />
                  {draft.evidence !== undefined && <DraftEvidenceDetails evidence={draft.evidence} t={t} />}
                </li>
              )
            })}
          </ul>
        )}
    </div>
  )
}
