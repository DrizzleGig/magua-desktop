/** Settings › DeepSeek credential and custom OpenAI-compatible providers. */
import type { CredentialInfo } from '@deepseek-ai/dsh-api-remotes/client'
import type { CustomProviderInput, CustomProviderSummary } from '../../byok.ts'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Current credential state shown by the models section. */
export interface CredentialView {
  readonly info: CredentialInfo | null
  readonly draft: string
  readonly busy: string | null
  readonly error: string | null
}

/** Current provider form and list state. */
export interface ProviderFormView {
  readonly open: boolean
  readonly input: CustomProviderInput
  readonly editing: string | null
  readonly busy: boolean
  readonly error: string | null
  readonly saved: boolean
  readonly testing: boolean
  readonly discovery: readonly string[] | null
  readonly deleting: string | null
}

/** Props for the models section. */
export interface ModelsSectionProps {
  readonly t: (key: keyof typeof zh) => string
  readonly credential: CredentialView
  readonly providers: readonly CustomProviderSummary[]
  readonly providerListError: string | null
  readonly form: ProviderFormView
  onKeyDraftChange(value: string): void
  onSaveKey(): void
  onClearKey(): void
  onAddProvider(): void
  onEditProvider(provider: CustomProviderSummary): void
  onDeleteProvider(route: string): void
  onProviderInputChange(input: CustomProviderInput): void
  onTestProvider(): void
  onSaveProvider(): void
  onCancelProvider(): void
}

/**
 * Render the API key and custom-provider controls.
 * @param props - credential/provider state and author actions.
 * @returns the models section.
 */
export function ModelsSection(props: ModelsSectionProps) {
  const {
    t, credential, providers, providerListError, form,
    onKeyDraftChange, onSaveKey, onClearKey, onAddProvider, onEditProvider,
    onDeleteProvider, onProviderInputChange, onTestProvider, onSaveProvider, onCancelProvider,
  } = props
  const info = credential.info
  return (
    <div className={css.modelCard}>
      <div className={css.statusRow}>
        <span className={css.fieldLabel}>{t('settings.keyStatus')}</span>
        <span className={info?.configured === true ? css.badgeOk : css.badgeMuted}>
          {info?.configured === true ? t('settings.keyConfigured') : t('settings.keyMissing')}
        </span>
        {info?.masked !== undefined && <code className={css.code}>{info.masked}</code>}
      </div>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.apiKey')}</span>
        <div className={css.keyRow}>
          <input
            className={css.input}
            type="password"
            autoComplete="off"
            value={credential.draft}
            placeholder={t('settings.apiKeyPlaceholder')}
            onChange={(event) => { onKeyDraftChange(event.target.value) }}
          />
          <button
            type="button"
            className={css.button}
            disabled={credential.busy !== null || credential.draft.trim() === ''}
            onClick={onSaveKey}
          >
            {credential.busy === 'save' ? t('settings.savingKey') : t('settings.saveKey')}
          </button>
          <button
            type="button"
            className={css.secondary}
            disabled={credential.busy !== null || info?.configured !== true}
            onClick={onClearKey}
          >
            {t('settings.clearKey')}
          </button>
        </div>
      </label>
      {credential.error !== null && <p className={css.errorText}>{credential.error}</p>}
      {info !== null && !info.writable && <p className={css.note}>{t('settings.keyReadOnly')}</p>}
      <p className={css.note}>{t('settings.apiKeyNote')}</p>
      <div className={css.providerSection}>
        <div className={css.statusRow}>
          <span className={css.fieldLabel}>{t('settings.customProvider')}</span>
          <button type="button" className={css.secondary} onClick={onAddProvider}>
            {t('settings.addProvider')}
          </button>
        </div>
        <p className={css.note}>{t('settings.customProviderNote')}</p>
        {providerListError !== null && <p className={css.errorText}>{providerListError}</p>}
        {providers.length > 0 && (
          <ul className={css.providerList}>
            {providers.map(providerRow => (
              <li key={providerRow.route} className={css.providerItem}>
                <div className={css.providerInfo}>
                  <span className={css.fieldLabel}>{providerRow.displayName ?? providerRow.route}</span>
                  <span className={css.note}>
                    {providerRow.route}
                    {providerRow.baseURL === undefined ? '' : ` · ${providerRow.baseURL}`}
                    {providerRow.models.length === 0 ? '' : ` · ${providerRow.models.join(', ')}`}
                  </span>
                </div>
                <div className={css.providerActions}>
                  <button
                    type="button"
                    className={css.secondary}
                    disabled={form.deleting !== null || form.busy}
                    onClick={() => { onEditProvider(providerRow) }}
                  >
                    {t('settings.editProvider')}
                  </button>
                  <button
                    type="button"
                    className={css.secondary}
                    disabled={form.deleting !== null || form.busy}
                    onClick={() => { onDeleteProvider(providerRow.route) }}
                  >
                    {form.deleting === providerRow.route ? t('settings.deletingProvider') : t('settings.deleteProvider')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {form.saved && <p className={css.note}>{t('settings.providerSaved')}</p>}
        {form.open && (
          <div className={css.providerForm}>
            <label className={css.field}>
              <span className={css.fieldLabel}>{t('settings.providerRoute')}</span>
              <input
                className={css.input}
                value={form.input.route}
                disabled={form.editing !== null}
                placeholder={t('settings.providerRoutePlaceholder')}
                onChange={(event) => { onProviderInputChange({ ...form.input, route: event.target.value }) }}
              />
            </label>
            <label className={css.field}>
              <span className={css.fieldLabel}>{t('settings.providerName')}</span>
              <input
                className={css.input}
                value={form.input.displayName}
                onChange={(event) => { onProviderInputChange({ ...form.input, displayName: event.target.value }) }}
              />
            </label>
            <label className={css.field}>
              <span className={css.fieldLabel}>{t('settings.providerBaseUrl')}</span>
              <input
                className={css.input}
                value={form.input.baseURL}
                placeholder={t('settings.providerBaseUrlPlaceholder')}
                onChange={(event) => { onProviderInputChange({ ...form.input, baseURL: event.target.value }) }}
              />
            </label>
            <label className={css.field}>
              <span className={css.fieldLabel}>{t('settings.providerModel')}</span>
              <input
                className={css.input}
                value={form.input.model}
                placeholder={t('settings.providerModelPlaceholder')}
                onChange={(event) => { onProviderInputChange({ ...form.input, model: event.target.value }) }}
              />
            </label>
            <label className={css.field}>
              <span className={css.fieldLabel}>{t('settings.providerKey')}</span>
              <input
                className={css.input}
                type="password"
                autoComplete="off"
                value={form.input.apiKey}
                onChange={(event) => { onProviderInputChange({ ...form.input, apiKey: event.target.value }) }}
              />
            </label>
            {form.editing !== null && <p className={css.note}>{t('settings.providerKeyKeep')}</p>}
            {form.discovery !== null && (
              <p className={css.note}>
                {form.discovery.length === 0
                  ? t('settings.providerNoModels')
                  : `${t('settings.providerModelsFound')}: ${form.discovery.join(', ')}`}
              </p>
            )}
            {form.error !== null && <p className={css.errorText}>{form.error}</p>}
            <div className={css.keyRow}>
              <button
                type="button"
                className={css.secondary}
                disabled={form.testing || form.busy || form.input.baseURL.trim() === ''}
                onClick={onTestProvider}
              >
                {form.testing ? t('settings.testingProvider') : t('settings.testProvider')}
              </button>
              <button type="button" className={css.button} disabled={form.busy} onClick={onSaveProvider}>
                {form.busy ? t('settings.savingProvider') : t('settings.saveProvider')}
              </button>
              <button type="button" className={css.secondary} disabled={form.busy} onClick={onCancelProvider}>
                {t('settings.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
