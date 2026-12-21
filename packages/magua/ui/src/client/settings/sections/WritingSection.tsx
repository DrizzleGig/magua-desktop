/** Settings › creation preferences. */
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the writing preferences section. */
export interface WritingSectionProps {
  readonly autosave: boolean
  readonly t: (key: keyof typeof zh) => string
  onAutosaveChange(enabled: boolean): void
}

/**
 * Render the autosave preference.
 * @param props - current value, locale, and change callback.
 * @returns the writing preferences.
 */
export function WritingSection(props: WritingSectionProps) {
  const { autosave, t, onAutosaveChange } = props
  return (
    <label className={css.checkboxRow}>
      <input
        type="checkbox"
        checked={autosave}
        onChange={(event) => { onAutosaveChange(event.target.checked) }}
      />
      <span className={css.checkboxCopy}>
        <span className={css.fieldLabel}>{t('settings.autosave')}</span>
        <span className={css.note}>{t('settings.autosaveNote')}</span>
      </span>
    </label>
  )
}
