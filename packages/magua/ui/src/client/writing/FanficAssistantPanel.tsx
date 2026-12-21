/** Fan-fiction assistant cards: OOC findings, branch exceptions, characters, timeline anchors, and synopsis search. */
import { useState, type ReactNode } from 'react'
import type { CanonEntry } from '@magua/novel-core/types'
import type {
  CanonException, CanonExceptionDecision, CanonExceptionMatch, CanonIssue, CanonIssueKind,
} from '@magua/api-novel/types'
import { isMainFanficBranch } from '../fanficBranches.ts'
import type { SynopsisHit } from '../fanficPanel.ts'
import type { zh } from '../locales.ts'
import css from '../HomePage.module.css'

/** One character and the OOC findings attributed to it. */
export interface FanficOocGroup {
  readonly entry: CanonEntry
  readonly warnings: readonly CanonIssue[]
}

/** Props for the fan-fiction assistant pane. */
export interface FanficAssistantPanelProps {
  readonly t: (key: keyof typeof zh) => string
  readonly checkDisabled: boolean
  /** Identity of the live check for which the author may enter a decision. */
  readonly reviewId?: string | null
  readonly canonChecking: boolean
  readonly ooc: readonly FanficOocGroup[]
  readonly oocCount: number | null
  readonly exempted: readonly CanonExceptionMatch[]
  readonly unmatched?: readonly CanonException[]
  /** Available branch ids for the selected book; always includes `main` first. */
  readonly branches: readonly string[]
  /** Optional display labels keyed by branch id (real FanficBranch ids). */
  readonly branchLabels?: Readonly<Record<string, string>>
  /** Branch whose findings and exceptions are currently shown. */
  readonly branchId: string
  /** Display label of the current branch (`main` localized, others the id). */
  readonly branchLabel: string
  readonly characters: readonly CanonEntry[]
  readonly timeline: readonly CanonEntry[]
  readonly query: string
  readonly hits: readonly SynopsisHit[]
  issueKindLabel(kind: CanonIssueKind): string
  onCheckCanon(): void
  onBranchChange(id: string): void
  onDecideException(issue: CanonIssue, reason: string, decision: CanonExceptionDecision): Promise<boolean>
  onRevokeException(id: string): Promise<boolean>
  onQueryChange(value: string): void
  /** Optional branch text workbench rendered below the branch controls. */
  readonly branchWorkbench?: ReactNode
}

function warningDraftKey(entryId: string, warning: CanonIssue, index: number): string {
  return [
    entryId,
    warning.kind,
    warning.message,
    warning.evidence ?? '',
    warning.chapterId ?? '',
    String(index),
  ].join(':')
}

function withoutDraft(current: Readonly<Record<string, string>>, key: string): Record<string, string> {
  const next = { ...current }
  delete next[key]
  return next
}

/**
 * Render the fan-fiction-only cards in the assistant column.
 * @param props - canon findings, branch exceptions, inputs, and author actions.
 * @returns the fan-fiction assistant panel.
 */
export function FanficAssistantPanel(props: FanficAssistantPanelProps) {
  const {
    t, checkDisabled, canonChecking, ooc, oocCount, exempted, unmatched = [], branches, branchLabels = {}, branchId, branchLabel,
    characters, timeline, query, hits,
    issueKindLabel, onCheckCanon, onBranchChange, onDecideException, onRevokeException, onQueryChange,
    branchWorkbench,
  } = props
  const [reasonDrafts, setReasonDrafts] = useState<Readonly<Record<string, string>>>({})
  const [decisionDrafts, setDecisionDrafts] = useState<Readonly<Record<string, CanonExceptionDecision>>>({})
  const [pendingDecideKey, setPendingDecideKey] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const openReason = (key: string, decision: CanonExceptionDecision): void => {
    setReasonDrafts(current => Object.prototype.hasOwnProperty.call(current, key)
      ? current
      : { ...current, [key]: '' })
    setDecisionDrafts(current => current[key] === decision ? current : { ...current, [key]: decision })
  }

  const closeReason = (key: string): void => {
    setReasonDrafts(current => withoutDraft(current, key))
    setDecisionDrafts((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const submitDecision = async (key: string, warning: CanonIssue): Promise<void> => {
    const reason = (reasonDrafts[key] ?? '').trim()
    if (reason === '' || pendingDecideKey !== null) return
    const decision = decisionDrafts[key] ?? 'allow'
    setPendingDecideKey(key)
    try {
      const saved = await onDecideException(warning, reason, decision)
      if (saved) closeReason(key)
    } catch (failure: unknown) {
      // The page reports transport failures; keeping the draft lets the author retry.
      void failure
    } finally {
      setPendingDecideKey(current => (current === key ? null : current))
    }
  }

  const submitRevoke = async (id: string): Promise<void> => {
    if (revokingId !== null) return
    setRevokingId(id)
    try {
      await onRevokeException(id)
    } catch (failure: unknown) {
      // The page reports transport failures and keeps the exception visible for retry.
      void failure
    } finally {
      setRevokingId(null)
    }
  }

  return (
    <div className={css.fanficPanel}>
      <div className={css.fanficCard}>
        <div className={css.fanficBranchBar}>
          <label className={css.fieldLabel} htmlFor="fanfic-branch-select">{t('fanfic.branchSelect')}</label>
          <select
            id="fanfic-branch-select"
            className={css.fanficBranchSelect}
            aria-label={t('fanfic.branchSelect')}
            value={branchId}
            onChange={(event) => { onBranchChange(event.target.value) }}
          >
            {branches.map(branch => (
              <option key={branch} value={branch}>
                {isMainFanficBranch(branch) ? t('fanfic.exceptionBranchMain') : branchLabels[branch] ?? branch}
              </option>
            ))}
          </select>
        </div>
        <p className={css.meta}>{t('fanfic.branchSharedManuscript')}</p>
        {branchWorkbench}
        <div className={css.fanficCardHeader}>
          <span className={css.fieldLabel}>{t('fanfic.ooc')}</span>
          <button
            type="button"
            className={css.buttonSecondary}
            disabled={checkDisabled || canonChecking}
            onClick={onCheckCanon}
          >
            {t('fanfic.oocCheck')}
          </button>
        </div>
        <p className={css.meta}>
          {oocCount === null
            ? t('fanfic.oocUnchecked')
            : oocCount === 0
              ? t('fanfic.oocNone')
              : `${String(oocCount)} ${t('fanfic.oocCount')}`}
        </p>
        {ooc.map(group => (
          <div key={group.entry.id} className={css.fanficWarningGroup}>
            <span className={css.fanficWarningName}>{group.entry.name}</span>
            {group.warnings.map((warning, index) => {
              const key = JSON.stringify([props.reviewId, warningDraftKey(group.entry.id, warning, index)])
              const editing = Object.prototype.hasOwnProperty.call(reasonDrafts, key)
              const reason = reasonDrafts[key] ?? ''
              const decision = decisionDrafts[key] ?? 'allow'
              const deciding = pendingDecideKey === key
              return (
                <details key={key} className={css.fanficWarning}>
                  <summary className={css.fanficWarningSummary}>{warning.message}</summary>
                  <div className={css.fanficWarningBody}>
                    <span className={css.canonEvidence}>{issueKindLabel(warning.kind)}</span>
                    {warning.chapterTitle !== undefined && (
                      <span className={css.canonEvidence}>
                        {t('fanfic.oocChapter')}：{warning.chapterTitle}
                      </span>
                    )}
                    {warning.evidence !== undefined && (
                      <span className={css.canonEvidence}>
                        {t('fanfic.oocEvidence')}：{warning.evidence}
                      </span>
                    )}
                    <div className={css.fanficExceptionButtons}>
                      <button
                        type="button"
                        className={css.fanficExceptionAction}
                        aria-expanded={editing && decision === 'allow'}
                        disabled={props.reviewId === null || pendingDecideKey !== null}
                        onClick={() => { openReason(key, 'allow') }}
                      >
                        {t('fanfic.exceptionAllow')}
                      </button>
                      <button
                        type="button"
                        className={css.fanficExceptionAction}
                        aria-expanded={editing && decision === 'deviation'}
                        disabled={props.reviewId === null || pendingDecideKey !== null}
                        onClick={() => { openReason(key, 'deviation') }}
                      >
                        {t('fanfic.exceptionDeviation')}
                      </button>
                    </div>
                    {editing && (
                      <div className={css.fanficExceptionEditor}>
                        <span className={css.canonEvidence}>
                          {t(decision === 'deviation' ? 'fanfic.exceptionDecisionDeviation' : 'fanfic.exceptionDecisionAllow')}
                        </span>
                        <textarea
                          className={css.fanficExceptionInput}
                          aria-label={t('fanfic.exceptionReason')}
                          placeholder={t('fanfic.exceptionReasonPlaceholder')}
                          rows={2}
                          value={reason}
                          disabled={deciding}
                          onChange={(event) => {
                            const value = event.target.value
                            setReasonDrafts(current => ({ ...current, [key]: value }))
                          }}
                        />
                        <div className={css.fanficExceptionButtons}>
                          <button
                            type="button"
                            className={`${css.button} ${css.fanficExceptionButton}`}
                            disabled={props.reviewId === null || pendingDecideKey !== null || reason.trim() === ''}
                            onClick={() => { void submitDecision(key, warning) }}
                          >
                            {deciding
                              ? t('fanfic.exceptionSaving')
                              : t(decision === 'deviation' ? 'fanfic.exceptionDeviationConfirm' : 'fanfic.exceptionConfirm')}
                          </button>
                          <button
                            type="button"
                            className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
                            disabled={deciding}
                            onClick={() => { closeReason(key) }}
                          >
                            {t('fanfic.exceptionCancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              )
            })}
          </div>
        ))}
        {exempted.length > 0 && (
          <div className={css.fanficExceptionList}>
            <span className={css.fieldLabel}>{t('fanfic.exceptionListTitle')}</span>
            {exempted.map(({ issue, exception }) => (
              <div key={exception.id} className={css.fanficExceptionItem}>
                <span className={css.fanficExceptionMessage}>{issue.message}</span>
                <span className={css.meta}>
                  {issueKindLabel(issue.kind)} · {branchLabel} · {t(exception.decision === 'deviation'
                    ? 'fanfic.exceptionDecisionDeviation' : 'fanfic.exceptionDecisionAllow')}
                </span>
                <span className={css.fanficExceptionReason}>
                  {t('fanfic.exceptionReason')}：{exception.reason}
                </span>
                <div>
                  <button
                    type="button"
                    className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
                    disabled={revokingId !== null}
                    onClick={() => { void submitRevoke(exception.id) }}
                  >
                    {revokingId === exception.id ? t('fanfic.exceptionRevoking') : t('fanfic.exceptionRevoke')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {unmatched.length > 0 && (
          <div className={css.fanficExceptionList}>
            <span className={css.fieldLabel}>
              {t('fanfic.exceptionUnmatchedTitle')} ({unmatched.length})
            </span>
            <p className={css.meta}>{t('fanfic.exceptionUnmatchedHint')}</p>
            {unmatched.map(exception => (
              <div key={exception.id} className={css.fanficExceptionItem}>
                <span className={css.meta}>
                  {issueKindLabel(exception.issueKind)} · {exception.branchId} · {t(exception.decision === 'deviation'
                    ? 'fanfic.exceptionDecisionDeviation' : 'fanfic.exceptionDecisionAllow')}
                </span>
                <span className={css.fanficExceptionReason}>
                  {t('fanfic.exceptionReason')}：{exception.reason}
                </span>
                <div>
                  <button
                    type="button"
                    className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
                    disabled={revokingId !== null}
                    onClick={() => { void submitRevoke(exception.id) }}
                  >
                    {revokingId === exception.id ? t('fanfic.exceptionRevoking') : t('fanfic.exceptionRevoke')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={css.fanficCard}>
        <span className={css.fieldLabel}>{t('fanfic.characters')}</span>
        {characters.length === 0
          ? <p className={css.muted}>{t('fanfic.noCanon')}</p>
          : characters.map(entry => (
            <div key={entry.id} className={css.fanficCharacter}>
              <span className={css.fanficCharacterName}>{entry.name}</span>
              {entry.aliases !== undefined && entry.aliases.length > 0 && (
                <span className={css.meta}>{t('fanfic.aliases')}: {entry.aliases.join('、')}</span>
              )}
              <span className={css.fanficCharacterDetail}>{entry.detail}</span>
              {entry.constraints !== undefined && entry.constraints !== '' && (
                <span className={css.fanficCharacterConstraints}>
                  {t('canonConstraints')}：{entry.constraints}
                </span>
              )}
            </div>
          ))}
      </div>
      <div className={css.fanficCard}>
        <span className={css.fieldLabel}>{t('fanfic.timeline')}</span>
        {timeline.length === 0
          ? <p className={css.muted}>{t('fanfic.noCanon')}</p>
          : timeline.map(entry => (
            <p key={entry.id} className={css.fanficOriginRow}>
              <span className={css.fanficOriginName}>{entry.name}</span>
              <span className={css.meta}>{entry.detail}</span>
            </p>
          ))}
      </div>
      <div className={css.fanficCard}>
        <label className={css.fieldLabel} htmlFor="fanfic-synopsis">{t('fanfic.synopsis')}</label>
        <input
          id="fanfic-synopsis"
          className={css.input}
          value={query}
          placeholder={t('fanfic.synopsisPlaceholder')}
          onChange={(event) => { onQueryChange(event.target.value) }}
        />
        {query.trim() !== '' && (
          hits.length === 0
            ? <p className={css.muted}>{t('fanfic.synopsisEmpty')}</p>
            : hits.map(hit => (
              <p key={hit.id} className={css.fanficHit}>
                <span className={css.fanficHitTitle}>{hit.title}</span>
                <span className={css.meta}>{hit.detail}</span>
              </p>
            ))
        )}
      </div>
    </div>
  )
}
