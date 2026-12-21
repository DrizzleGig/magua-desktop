/** Settings › trash and backup retention. */
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the retention section. */
export interface RetentionSectionProps {
  readonly trashKeep: number
  readonly trashMaxAge: number
  readonly backupKeep: number
  readonly t: (key: keyof typeof zh) => string
  onTrashKeepChange(value: number): void
  onTrashMaxAgeChange(value: number): void
  onBackupKeepChange(value: number): void
}

/**
 * Render trash count, trash expiry, and automatic backup retention.
 * @param props - current values, locale, and change callbacks.
 * @returns the retention controls.
 */
export function RetentionSection(props: RetentionSectionProps) {
  const { trashKeep, trashMaxAge, backupKeep, t, onTrashKeepChange, onTrashMaxAgeChange, onBackupKeepChange } = props
  return (
    <>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.trashKeep')}</span>
        <select
          className={css.select}
          value={trashKeep}
          onChange={(event) => { onTrashKeepChange(Number.parseInt(event.target.value, 10)) }}
        >
          {[5, 10, 20, 50].map(value => (
            <option key={value} value={value}>{String(value)}</option>
          ))}
        </select>
        <span className={css.note}>{t('settings.trashKeepNote')}</span>
      </label>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.trashMaxAge')}</span>
        <select
          className={css.select}
          value={trashMaxAge}
          onChange={(event) => { onTrashMaxAgeChange(Number.parseInt(event.target.value, 10)) }}
        >
          <option value={0}>{t('settings.trashMaxAgeNone')}</option>
          {[7, 30, 90].map(days => (
            <option key={days} value={days}>{String(days)}</option>
          ))}
        </select>
        <span className={css.note}>{t('settings.trashMaxAgeNote')}</span>
      </label>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.backupKeep')}</span>
        <select
          className={css.select}
          value={backupKeep}
          onChange={(event) => { onBackupKeepChange(Number.parseInt(event.target.value, 10)) }}
        >
          <option value={0}>{t('settings.backupKeepNone')}</option>
          {[5, 10, 20].map(value => (
            <option key={value} value={value}>{String(value)}</option>
          ))}
        </select>
        <span className={css.note}>{t('settings.backupKeepNote')}</span>
      </label>
    </>
  )
}
