/** Settings › library location, facts, and manual backup. */
import type { BackupInfo, Book } from '@magua/novel-core/types'
import type { NovelStatus } from '@magua/api-novel/types'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the storage section. */
export interface StorageSectionProps {
  readonly status: NovelStatus | null
  readonly statusError: string | null
  readonly storageError: string | null
  readonly backupNotice: string | null
  readonly backupBusy: boolean
  readonly books: readonly Book[]
  readonly backups: readonly BackupInfo[]
  readonly t: (key: keyof typeof zh) => string
  onCreateBackup(): void
  onOpenLibrary(): void
}

/**
 * Render the library path, book/word/backup facts, and backup actions.
 * @param props - library state, counts, locale, and actions.
 * @returns the storage controls.
 */
export function StorageSection(props: StorageSectionProps) {
  const { status, statusError, storageError, backupNotice, backupBusy, books, backups, t, onCreateBackup, onOpenLibrary } = props
  return (
    <>
      <div className={css.factBox}>
        <span className={css.fieldLabel}>{t('libraryPath')}</span>
        <code className={css.code}>{status?.ready === true ? status.root : t('libraryNotReady')}</code>
      </div>
      {status?.ready === true && (
        <dl className={css.facts}>
          <dt>{t('settings.books')}</dt><dd>{books.length}</dd>
          <dt>{t('settings.words')}</dt><dd>{books.reduce((total, book) => total + book.wordCount, 0).toLocaleString()}</dd>
          <dt>{t('settings.backups')}</dt><dd>{backups.length}</dd>
        </dl>
      )}
      <p className={css.note}>{t('settings.backupNote')}</p>
      {statusError !== null && <p className={css.errorText}>{statusError}</p>}
      {storageError !== null && <p className={css.errorText}>{storageError}</p>}
      {backupNotice !== null && <p className={css.note}>{backupNotice}</p>}
      <div className={css.storageActions}>
        <button
          type="button"
          className={css.button}
          disabled={status?.ready !== true || backupBusy}
          onClick={onCreateBackup}
        >
          {backupBusy ? t('settings.backingUp') : t('settings.createBackup')}
        </button>
        <button type="button" className={css.secondary} onClick={onOpenLibrary}>
          {t('settings.openLibrary')}
        </button>
      </div>
    </>
  )
}
