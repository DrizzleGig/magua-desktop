/** Controlled chapter editor: prose, local checks, candidate drafts, and revision history. */
import type { RefObject } from 'react'
import type { Chapter, Draft, DraftReviewSnapshot, RevisionRecord } from '@magua/novel-core/types'
import type { WritingTaskRecord } from '@magua/api-novel'
import type { ProseIssue, ProseRule } from '../proseChecks.ts'
import { editorFontFamilyCss } from '../editor-typography.ts'
import type { zh } from '../locales.ts'
import { DraftPanel } from './DraftPanel.tsx'
import { RevisionPanel } from './RevisionPanel.tsx'
import css from '../HomePage.module.css'

/** Props for the controlled chapter editor. */
export interface ChapterEditorProps {
  readonly heading?: string
  readonly chapter: Chapter
  readonly bookTitle?: string
  readonly projection?: DraftReviewSnapshot | null
  readonly reviewId?: string | null
  readonly unverified?: ReadonlySet<string>
  readonly content: string
  readonly editorRef: RefObject<HTMLTextAreaElement | null>
  readonly editorStyle: { readonly fontSize: number; readonly lineHeight: number; readonly fontFamily?: string }
  readonly checkIssues: readonly ProseIssue[] | null
  readonly draftsUnavailable?: boolean
  readonly historyUnavailable?: boolean
  readonly drafts: readonly Draft[]
  readonly tasks: readonly WritingTaskRecord[]
  readonly revisions: readonly RevisionRecord[]
  readonly busy: string | null
  readonly t: (key: keyof typeof zh) => string
  checkRuleLabel(rule: ProseRule): string
  revisionSourceLabel(source: RevisionRecord['source']): string
  onContentChange(value: string): void
  onCloseCheck(): void
  onApplyDraft(draft: Draft): void
  onDiscardDraft(draft: Draft): void
  onGenerateDraft(stage: 'draft' | 'revise', instruction: string): void
  onRestoreRevision(revision: RevisionRecord): void
}

/**
 * Render the editor body without owning chapter persistence.
 * @param props - chapter snapshot, editor state, and author actions.
 * @returns the write pane.
 */
export function ChapterEditor(props: ChapterEditorProps) {
  const {
    chapter, content, editorRef, editorStyle, checkIssues, drafts, tasks, revisions, busy, t,
    checkRuleLabel, revisionSourceLabel, onContentChange, onCloseCheck, onApplyDraft, onDiscardDraft,
    onGenerateDraft, onRestoreRevision,
  } = props
  return (
    <div className={css.writePane}>
      {props.heading && <h2 className={css.pageHeading}>{props.heading}</h2>}
      <textarea
        ref={editorRef}
        className={css.editor}
        style={{
          fontSize: `${editorStyle.fontSize}px`,
          lineHeight: editorStyle.lineHeight,
          fontFamily: editorFontFamilyCss(editorStyle.fontFamily),
        }}
        readOnly={busy === 'delete-chapter'}
        value={content}
        placeholder={t('emptyChapter')}
        onChange={(event) => { onContentChange(event.target.value) }}
      />
      {checkIssues !== null && (
        <div className={css.checkArea}>
          <div className={css.checkHeader}>
            <h3 className={css.sectionTitle}>
              {checkIssues.length === 0
                ? t('checkClean')
                : `${t('checkFound')} ${checkIssues.length} ${t('checkIssues')}`}
            </h3>
            <button type="button" className={css.buttonSecondary} onClick={onCloseCheck}>
              {t('close')}
            </button>
          </div>
          {checkIssues.length > 0 && (
            <ul className={css.checkList}>
              {checkIssues.map((issue, index) => (
                <li key={`${issue.rule}-${issue.line}-${index}`} className={css.checkItem}>
                  <span className={css.checkLine}>L{issue.line}</span>
                  <span>{checkRuleLabel(issue.rule)}</span>
                  {issue.excerpt !== '' && <span className={css.meta}>{issue.excerpt}</span>}
                </li>
              ))}
            </ul>
          )}
          <p className={css.muted}>{t('checkHint')}</p>
        </div>
      )}
      <DraftPanel
        key={JSON.stringify([chapter.bookId, chapter.id])}
        bookTitle={props.bookTitle ?? ''}
        projection={props.projection ?? null}
        reviewId={props.reviewId ?? null}
        unverified={props.unverified ?? null}
        dirty={content !== chapter.content}
        chapter={chapter}
        draftsUnavailable={Boolean(props.draftsUnavailable)}
        drafts={drafts}
        tasks={tasks}
        busy={busy}
        t={t}
        onApplyDraft={onApplyDraft}
        onDiscardDraft={onDiscardDraft}
        onGenerateDraft={onGenerateDraft}
      />
      {!props.historyUnavailable && (
        <RevisionPanel
          chapter={chapter}
          revisions={revisions}
          busy={busy}
          t={t}
          revisionSourceLabel={revisionSourceLabel}
          onRestoreRevision={onRestoreRevision}
        />
      )}
    </div>
  )
}
