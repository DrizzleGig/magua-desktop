/** Five-group settings navigation. */
import type { zh } from '../locales.ts'
import type { SettingsGroup, SettingsGroupId } from './settings-groups.ts'
import css from '../SettingsPage.module.css'

/** Props for the settings group navigation. */
export interface SettingsNavProps {
  readonly groups: readonly SettingsGroup[]
  readonly activeGroup: SettingsGroupId
  readonly t: (key: keyof typeof zh) => string
  onSelect(group: SettingsGroup): void
}

/**
 * Render the five settings group buttons.
 * @param props - groups, active group, locale, and selection callback.
 * @returns the settings navigation.
 */
export function SettingsNav(props: SettingsNavProps) {
  const { groups, activeGroup, t, onSelect } = props
  return (
    <nav className={css.groups} aria-label={t('settings.title')}>
      {groups.map(group => (
        <button
          key={group.id}
          type="button"
          className={activeGroup === group.id ? css.groupActive : css.group}
          aria-current={activeGroup === group.id ? 'page' : undefined}
          onClick={() => { onSelect(group) }}
        >
          <span className={css.groupLabel}>{t(group.label)}</span>
          <span className={css.groupNote}>{t(group.note)}</span>
        </button>
      ))}
    </nav>
  )
}
