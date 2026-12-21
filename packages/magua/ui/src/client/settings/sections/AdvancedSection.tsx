/** Settings › runtime and build facts. */
import type { zh } from '../../locales.ts'
import { MAGUA_VERSION, MAGUA_RUNTIME } from '../../version.ts'
import css from '../../SettingsPage.module.css'

/** Props for the advanced section. */
export interface AdvancedSectionProps {
  readonly t: (key: keyof typeof zh) => string
}

/**
 * Render the embedded runtime description and version/build facts.
 * @param props - locale.
 * @returns the diagnostics facts.
 */
export function AdvancedSection(props: AdvancedSectionProps) {
  const { t } = props
  const clientVersion = MAGUA_RUNTIME
  const buildProfile = process.env.DSH_CLIENT_BUILD_PROFILE ?? 'magua'
  return (
    <>
      <div className={css.factBox}>
        <span className={css.fieldLabel}>{t('settings.runtime')}</span>
        <code className={css.code}>{t('settings.runtimeEmbedded')}</code>
        <p className={css.note}>{t('settings.runtimeNote')}</p>
      </div>
      <dl className={css.facts}>
        <dt>{t('settings.version')}</dt><dd>{MAGUA_VERSION}</dd>
        <dt>{t('settings.kernel')}</dt><dd>{clientVersion}</dd>
        <dt>{t('settings.tab.advanced')}</dt><dd>{buildProfile}</dd>
      </dl>
    </>
  )
}
