/** Settings › global general preferences: interface language. */
import { useState } from 'react'
import { LOCALE_OPTIONS, type zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the global general settings destination. */
export interface GeneralSectionProps {
  /** Current language id selected by the locale service. */
  readonly activeLocale: string
  readonly t: (key: keyof typeof zh) => string
  /**
   * Switch the interface language through the locale service.
   * @param id - selected locale id.
   * @returns false when persistence failed; void is accepted from older callers.
   */
  onLocaleChange(id: string): void | Promise<boolean>
}

/**
 * Render the global general preferences currently owned by Magua: interface language.
 * @param props - active locale, locale labels, and the switch callback.
 * @returns the general settings controls.
 */
export function GeneralSection(props: GeneralSectionProps) {
  const { activeLocale, t, onLocaleChange } = props
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const change = async (id: string): Promise<void> => {
    setSaving(true)
    setFailed(false)
    try {
      if (await onLocaleChange(id) === false) setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className={css.appearance}>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.language')}</span>
        <select
          className={css.select}
          value={activeLocale}
          disabled={saving}
          onChange={(event) => { void change(event.target.value) }}
        >
          {LOCALE_OPTIONS.map(option => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>
        {failed && <p className={css.errorText} role="alert">{t('settings.languageSaveFailed')}</p>}
      </label>
    </div>
  )
}
