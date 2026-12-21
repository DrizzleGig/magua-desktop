/** Settings group title, note, and read-only health chips. */
import type { zh } from '../locales.ts'
import css from '../SettingsPage.module.css'

/** One health chip shown above a group's sections. */
export interface SettingsHealthChip {
  readonly label: string
  readonly state: 'ok' | 'muted'
}

/** Props for the settings group header. */
export interface SettingsGroupHeaderProps {
  readonly label: keyof typeof zh
  readonly note: keyof typeof zh
  readonly health: readonly SettingsHealthChip[]
  readonly t: (key: keyof typeof zh) => string
}

/**
 * Render one settings group's heading and health summary.
 * @param props - group copy, health chips, and locale.
 * @returns the group header.
 */
export function SettingsGroupHeader(props: SettingsGroupHeaderProps) {
  const { label, note, health, t } = props
  return (
    <>
      <h2 className={css.panelTitle}>{t(label)}</h2>
      <p className={css.note}>{t(note)}</p>
      <div className={css.healthRow}>
        {health.map(item => (
          <span
            key={item.label}
            className={item.state === 'ok' ? css.healthOk : css.healthMuted}
          >
            {item.label}
          </span>
        ))}
      </div>
    </>
  )
}
