/** Recent revision history and one-click restore for the open chapter. */
import type { Chapter, RevisionRecord } from '@magua/novel-core/types'
import type { zh } from '../locales.ts'
import css from '../HomePage.module.css'

/** Props for the revision history panel. */
export interface RevisionPanelProps {
  readonly chapter: Chapter
  readonly revisions: readonly RevisionRecord[]
  readonly busy: string | null
  readonly t: (key: keyof typeof zh) => string
  revisionSourceLabel(source: RevisionRecord['source']): string
  onRestoreRevision(revision: RevisionRecord): void
}

/**
 * Render the latest eight revisions with restore actions.
 * @param props - chapter head, revisions, and author action.
 * @returns the revision history block.
 */
export function RevisionPanel(props: RevisionPanelProps) {
  const { chapter, revisions, busy, t, revisionSourceLabel, onRestoreRevision } = props
  return (
    <div className={css.historyArea}>
      <details>
        <summary className={css.historySummary}>
          {t('revisions')} ({revisions.length})
        </summary>
        {revisions.length === 0
          ? <p className={css.muted}>{t('noRevisions')}</p>
          : (
            <ul className={css.historyList}>
              {revisions.slice().reverse().slice(0, 8).map(item => (
                <li key={`${item.revision}-${item.at}`} className={css.historyItem}>
                  <span>r{item.revision}</span>
                  <span className={css.meta}>
                    {revisionSourceLabel(item.source)}
                    {item.undoneCount === undefined ? '' : ` ×${String(item.undoneCount)}`}
                  </span>
                  <span className={css.meta}>{new Date(item.at).toLocaleString()}</span>
                  <span className={css.hash}>{item.contentHash.slice(0, 8)}</span>
                  {item.revision < chapter.revision && (
                    <button
                      type="button"
                      className={css.buttonSecondary}
                      disabled={busy !== null}
                      onClick={() => { onRestoreRevision(item) }}
                    >
                      {t('restoreRevision')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
      </details>
    </div>
  )
}
