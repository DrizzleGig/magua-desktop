/** Settings › data root and write/privacy policy facts. */
import type { NovelStatus } from '@magua/api-novel/types'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the privacy section. */
export interface PrivacySectionProps {
  readonly status: NovelStatus | null
  readonly t: (key: keyof typeof zh) => string
}

/**
 * Render the static data-boundary facts.
 * @param props - library status and locale.
 * @returns the privacy facts.
 */
export function PrivacySection(props: PrivacySectionProps) {
  const { status, t } = props
  return (
    <dl className={css.facts}>
      <dt>{t('settings.dataRoot')}</dt>
      <dd><code className={css.code}>{status?.ready === true ? status.root : t('libraryNotReady')}</code></dd>
      <dt>{t('settings.writePolicy')}</dt><dd>{t('settings.writePolicyValue')}</dd>
      <dt>{t('settings.telemetry')}</dt><dd>{t('settings.telemetryValue')}</dd>
    </dl>
  )
}
