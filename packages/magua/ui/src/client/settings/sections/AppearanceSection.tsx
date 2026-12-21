/** Settings › theme and editor typography. */
import type { ThemePreference } from '@deepseek-ai/dsh-client-ui-theme/client'
import { MaguaIcon } from '../../design/MaguaIcon.tsx'
import type { MaguaIconName } from '../../design/icon-names.ts'
import { EDITOR_FONT_FAMILY_IDS, editorFontFamilyCss, type EditorFontFamilyId } from '../../editor-typography.ts'
import {
  ACCENT_PRESET_IDS,
  accentColorFor,
  type AccentColorScheme,
  type AccentPreference,
  type AccentPresetId,
} from '../../appearance-accent.ts'
import { SCENE_BACKGROUND_IDS, type SceneBackgroundPreference } from '../../appearance-background.ts'
import { INTERFACE_DENSITY_IDS, type InterfaceDensity } from '../../appearance-density.ts'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the appearance section. */
export interface AppearanceSectionProps {
  readonly accentPreference?: AccentPreference
  readonly accentColorScheme?: AccentColorScheme
  readonly accentFailed?: boolean
  readonly backgroundPreference?: SceneBackgroundPreference
  readonly backgroundFailed?: boolean
  readonly interfaceDensity?: InterfaceDensity
  readonly densityFailed?: boolean
  readonly fontFamily?: EditorFontFamilyId
  readonly fontSize: string
  readonly lineHeight: string
  readonly t: (key: keyof typeof zh) => string
  /** Persisted preference from the ui-theme snapshot, not the resolved palette. */
  readonly themePreference: ThemePreference
  /** Whether the last theme switch was rejected by the theme service. */
  readonly themeFailed?: boolean
  /** Whether the last typography write could not be stored. */
  readonly typographyFailed?: boolean
  onThemePreferenceChange(preference: ThemePreference): void
  onAccentChange?(value: AccentPreference): void
  onBackgroundChange?(value: SceneBackgroundPreference): void
  onInterfaceDensityChange?(value: InterfaceDensity): void
  onFontFamilyChange?(value: EditorFontFamilyId): void
  onFontSizeChange(value: string): void
  onLineHeightChange(value: string): void
}

interface ThemeOption {
  readonly id: ThemePreference
  readonly labelKey: 'settings.themeLight' | 'settings.themeDark' | 'settings.themeSystem'
  readonly icon: MaguaIconName
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { id: 'light', labelKey: 'settings.themeLight', icon: 'sun' },
  { id: 'dark', labelKey: 'settings.themeDark', icon: 'moon' },
  { id: 'system', labelKey: 'settings.themeSystem', icon: 'screen' },
]

const FONT_SIZE_VALUES = ['14', '16', '19'] as const
const LINE_HEIGHT_VALUES = ['1.6', '1.8', '2.1'] as const
const FONT_FAMILY_LABEL: Readonly<Record<EditorFontFamilyId, keyof typeof zh>> = {
  sans: 'settings.fontFamilySans',
  serif: 'settings.fontFamilySerif',
  mono: 'settings.fontFamilyMono',
}
const ACCENT_LABEL: Readonly<Record<AccentPresetId, keyof typeof zh>> = {
  novel: 'settings.accentNovel',
  fanfic: 'settings.accentFanfic',
  roleplay: 'settings.accentRoleplay',
  creative: 'settings.accentCreative',
  amber: 'settings.accentAmber',
}
const BACKGROUND_LABEL: Readonly<Record<SceneBackgroundPreference, keyof typeof zh>> = {
  auto: 'settings.backgroundAuto',
  none: 'settings.backgroundNone',
  night: 'settings.backgroundNight',
  clouds: 'settings.backgroundClouds',
  tea: 'settings.backgroundTea',
  workbench: 'settings.backgroundWorkbench',
}
const DENSITY_LABEL: Readonly<Record<InterfaceDensity, keyof typeof zh>> = {
  comfortable: 'settings.densityComfortable',
  compact: 'settings.densityCompact',
}

/** Keep a stored legal value selectable even when it predates the named presets. */
function optionsWithCurrent(presets: readonly string[], current: string): readonly string[] {
  return presets.includes(current) ? presets : [...presets, current]
}

function fontSizeLabel(value: string, t: AppearanceSectionProps['t']): string {
  switch (value) {
    case '14': return t('settings.fontSmall')
    case '16': return t('settings.fontNormal')
    case '19': return t('settings.fontLarge')
    default: return value
  }
}

function lineHeightLabel(value: string, t: AppearanceSectionProps['t']): string {
  switch (value) {
    case '1.6': return t('settings.lineCompact')
    case '1.8': return t('settings.lineNormal')
    case '2.1': return t('settings.lineLoose')
    default: return value
  }
}

/**
 * Render theme preference thumbnails, body font size, line height,
 * and a Chinese sample paragraph that uses the selected typography.
 * @param props - current values, theme preference, and change callbacks.
 * @returns the appearance controls.
 */
export function AppearanceSection(props: AppearanceSectionProps) {
  const {
    accentPreference = 'auto', accentColorScheme = 'light', accentFailed = false,
    backgroundPreference = 'auto', backgroundFailed = false,
    interfaceDensity = 'comfortable', densityFailed = false,
    fontFamily = 'sans', fontSize, lineHeight, t, themePreference,
    themeFailed = false, typographyFailed = false,
    onThemePreferenceChange, onAccentChange, onBackgroundChange, onInterfaceDensityChange,
    onFontFamilyChange, onFontSizeChange, onLineHeightChange,
  } = props
  return (
    <div className={css.appearance}>
      <div className={css.themeGroup} role="group" aria-label={t('settings.theme')}>
        <span className={css.appearanceLabel}>{t('settings.theme')}</span>
        <div className={css.themeOptions}>
          {THEME_OPTIONS.map(option => (
            <button
              key={option.id}
              type="button"
              className={themePreference === option.id ? `${css.themeOption} ${css.themeOptionSelected}` : css.themeOption}
              aria-pressed={themePreference === option.id}
              onClick={() => { onThemePreferenceChange(option.id) }}
            >
              <span className={css.themeThumb} data-theme-thumb={option.id} aria-hidden="true">
                <span className={css.themeThumbTop}>
                  <span className={css.themeThumbDot} />
                  <span className={css.themeThumbDot} />
                </span>
                <span className={css.themeThumbBody}>
                  <span className={css.themeThumbRail} />
                  <span className={css.themeThumbLines}>
                    <span className={css.themeThumbLine} />
                    <span className={css.themeThumbLineShort} />
                    <span className={css.themeThumbLine} />
                  </span>
                </span>
              </span>
              <span className={css.themeOptionLabel}>
                <MaguaIcon name={option.icon} size={16} />
                <span>{t(option.labelKey)}</span>
              </span>
            </button>
          ))}
        </div>
        <p className={css.appearanceHint}>{t('settings.themeNote')}</p>
        {themeFailed && <p className={css.errorText} role="alert">{t('settings.themeApplyFailed')}</p>}
      </div>
      <section className={css.accentGroup} aria-label={t('settings.accent')}>
        <span className={css.appearanceLabel}>{t('settings.accent')}</span>
        <div className={css.accentOptions} role="group" aria-label={t('settings.accent')}>
          <button
            type="button"
            className={accentPreference === 'auto' ? `${css.accentAuto} ${css.accentSelected}` : css.accentAuto}
            aria-pressed={accentPreference === 'auto'}
            onClick={() => { onAccentChange?.('auto') }}
          >
            <span className={css.accentAutoSwatch} aria-hidden="true" />
            {t('settings.accentFollowMode')}
          </button>
          {ACCENT_PRESET_IDS.map(id => (
            <button
              key={id}
              type="button"
              className={accentPreference === id ? `${css.accentOption} ${css.accentSelected}` : css.accentOption}
              aria-pressed={accentPreference === id}
              aria-label={t(ACCENT_LABEL[id])}
              title={t(ACCENT_LABEL[id])}
              onClick={() => { onAccentChange?.(id) }}
            >
              <span
                className={css.accentSwatch}
                style={{ background: accentColorFor(id, null, accentColorScheme) ?? undefined }}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
        <p className={css.appearanceHint}>{t('settings.accentNote')}</p>
        {accentFailed && <p className={css.errorText} role="alert">{t('settings.accentSaveFailed')}</p>}
      </section>
      <section className={css.backgroundGroup} aria-label={t('settings.background')}>
        <span className={css.appearanceLabel}>{t('settings.background')}</span>
        <div className={css.backgroundOptions} role="group" aria-label={t('settings.background')}>
          {(['auto', ...SCENE_BACKGROUND_IDS] as const).map(id => (
            <button
              key={id}
              type="button"
              className={css.backgroundOption}
              aria-pressed={backgroundPreference === id}
              onClick={() => { onBackgroundChange?.(id) }}
            >
              <span className={css.backgroundThumb} data-scene={id} aria-hidden="true" />
              <span>{t(BACKGROUND_LABEL[id])}</span>
            </button>
          ))}
        </div>
        <p className={css.appearanceHint}>{t('settings.backgroundNote')}</p>
        {backgroundFailed && <p className={css.errorText} role="alert">{t('settings.backgroundSaveFailed')}</p>}
      </section>
      <section className={css.densityGroup} aria-label={t('settings.density')}>
        <span className={css.appearanceLabel}>{t('settings.density')}</span>
        <div className={css.densityOptions} role="group" aria-label={t('settings.density')}>
          {INTERFACE_DENSITY_IDS.map(id => (
            <button
              key={id}
              type="button"
              className={css.densityOption}
              aria-pressed={interfaceDensity === id}
              onClick={() => { onInterfaceDensityChange?.(id) }}
            >
              {t(DENSITY_LABEL[id])}
            </button>
          ))}
        </div>
        <p className={css.appearanceHint}>{t('settings.densityNote')}</p>
        {densityFailed && <p className={css.errorText} role="alert">{t('settings.densitySaveFailed')}</p>}
      </section>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.fontFamily')}</span>
        <select
          className={css.select}
          value={fontFamily}
          onChange={(event) => { onFontFamilyChange?.(event.target.value as EditorFontFamilyId) }}
        >
          {EDITOR_FONT_FAMILY_IDS.map(id => (
            <option key={id} value={id}>{t(FONT_FAMILY_LABEL[id])}</option>
          ))}
        </select>
      </label>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.fontSize')}</span>
        <select
          className={css.select}
          value={fontSize}
          onChange={(event) => { onFontSizeChange(event.target.value) }}
        >
          {optionsWithCurrent(FONT_SIZE_VALUES, fontSize).map(value => (
            <option key={value} value={value}>{fontSizeLabel(value, t)}</option>
          ))}
        </select>
      </label>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.lineHeight')}</span>
        <select
          className={css.select}
          value={lineHeight}
          onChange={(event) => { onLineHeightChange(event.target.value) }}
        >
          {optionsWithCurrent(LINE_HEIGHT_VALUES, lineHeight).map(value => (
            <option key={value} value={value}>{lineHeightLabel(value, t)}</option>
          ))}
        </select>
      </label>
      <section className={css.typographyPreview} aria-label={t('settings.typographyPreview')}>
        <span className={css.appearanceLabel}>{t('settings.typographyPreview')}</span>
        <p
          className={css.typographySample}
          data-magua-typography-preview=""
          style={{ fontSize: `${fontSize}px`, lineHeight, fontFamily: editorFontFamilyCss(fontFamily) }}
        >
          {t('settings.typographyPreviewText')}
        </p>
        <p className={css.appearanceHint}>{t('settings.typographyNote')}</p>
        {typographyFailed && <p className={css.errorText} role="alert">{t('settings.typographySaveFailed')}</p>}
      </section>
    </div>
  )
}
