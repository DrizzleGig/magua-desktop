/** Deleted-chapter trash with retention hints, preview, restore, and purge actions. */
import type { ChapterTrashEntry } from '@magua/novel-core/types'
import type { zh } from '../locales.ts'
import { trashExpiryLabel } from '../trashExpiry.ts'
import css from '../HomePage.module.css'

/** Props for the chapter trash panel. */
export interface ChapterTrashPanelProps {
  readonly t: (key: keyof typeof zh) => string
  readonly trash: readonly ChapterTrashEntry[]
  readonly trashAgeDays: number
  readonly trashAgeHint: string | null
  readonly trashKeepLimit: number
  readonly trashPreview: Readonly<Record<string, string>>
  readonly busy: string | null
  onTogglePreview(item: ChapterTrashEntry): void
  onRestoreChapter(item: ChapterTrashEntry): void
  onPurgeChapter(item: ChapterTrashEntry): void
  onRestoreAll(): void
  onPurgeAll(): void
}

/**
 * Render the chapter trash details block.
 * @param props - trash entries, retention settings, previews, and author actions.
 * @returns the trash panel.
 */
export function ChapterTrashPanel(props: ChapterTrashPanelProps) {
  const {
    t, trash, trashAgeDays, trashAgeHint, trashKeepLimit, trashPreview, busy,
    onTogglePreview, onRestoreChapter, onPurgeChapter, onRestoreAll, onPurgeAll,
  } = props
  return (
    <details className={css.trashArea}>
      <summary className={css.historySummary}>
        {t('chapterTrash')} ({trash.length})
      </summary>
      {trash.length > 0 && (
        <p className={css.note}>
          {t('chapterTrashLimitPrefix')} {String(trashKeepLimit)} {t('chapterTrashLimitUnit')}
        </p>
      )}
      {trash.length > 0 && trashAgeHint !== null && (
        <p className={css.note}>{trashAgeHint}</p>
      )}
      {trash.length > 0 && (
        <div className={css.trashActions}>
          <button
            type="button"
            className={css.buttonSecondary}
            disabled={busy !== null}
            onClick={onRestoreAll}
          >
            {t('restoreAllTrash')}
          </button>
          <button
            type="button"
            className={css.buttonSecondary}
            disabled={busy !== null}
            onClick={onPurgeAll}
          >
            {t('purgeAllTrash')}
          </button>
        </div>
      )}
      {trash.length === 0
        ? <p className={css.muted}>{t('chapterTrashEmpty')}</p>
        : (
          <ul className={css.historyList}>
            {trash.map(item => (
              <li key={item.chapterId} className={css.trashItem}>
                <div className={css.trashHead}>
                  <span className={css.trashTitle}>{item.title}</span>
                  <span className={css.meta}>{new Date(item.deletedAt).toLocaleString()}</span>
                  {(() => {
                    const expiry = trashExpiryLabel(item.deletedAt, trashAgeDays)
                    return expiry === null
                      ? null
                      : <span className={css.meta}>{`${t('trashExpiresOn')} ${expiry}`}</span>
                  })()}
                </div>
                <div className={css.trashActions}>
                  <button
                    type="button"
                    className={css.buttonSecondary}
                    disabled={busy !== null}
                    onClick={() => { onTogglePreview(item) }}
                  >
                    {trashPreview[item.chapterId] === undefined ? t('previewTrash') : t('hideTrashPreview')}
                  </button>
                  <button
                    type="button"
                    className={css.buttonSecondary}
                    disabled={busy !== null}
                    onClick={() => { onRestoreChapter(item) }}
                  >
                    {t('restoreChapter')}
                  </button>
                  <button
                    type="button"
                    className={css.buttonSecondary}
                    disabled={busy !== null}
                    onClick={() => { onPurgeChapter(item) }}
                  >
                    {t('purgeChapter')}
                  </button>
                </div>
                {trashPreview[item.chapterId] !== undefined && (
                  <p className={css.trashPreview}>{trashPreview[item.chapterId]}</p>
                )}
              </li>
            ))}
          </ul>
        )}
    </details>
  )
}
