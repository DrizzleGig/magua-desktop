/** First-run setup: connect a model before entering the library. */
import { useState, type ReactElement } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MAGUA_MARK } from '../magua-mark.ts'
import type { zh } from '../locales.ts'
import {
  readOnboardingState,
  syncApiKey,
  writeOnboardingState,
  type OnboardingStorage,
} from './state.ts'
import { needsCustomFields, validateKeyDraft, type KeyDraft, type KeyProvider, type KeyDraftProblem } from './validate.ts'
import css from './OnboardingPage.module.css'

/** One custom provider the setup page can write. */
export interface OnboardingProviderDraft {
  route: string
  displayName: string
  baseURL: string
  model: string
  apiKey: string
}

/** Host operations the setup page needs. */
export interface OnboardingFace {
  /** Persist the DeepSeek API key. */
  saveCredential(value: string): Promise<void>
  /** Persist one OpenAI-compatible provider and its key. */
  saveCustomProvider(input: OnboardingProviderDraft): Promise<void>
  /** Verify an OpenAI-compatible endpoint by listing its models. */
  discoverProviderModels(input: OnboardingProviderDraft): Promise<string[]>
  /** Enter the app after the key is stored. */
  onConfigured(): void
}

/** Props for the setup page. */
export type OnboardingPageProps = PropsLocale<'magua.home'> & { storage?: OnboardingStorage | undefined } & OnboardingFace

const PROBLEM_KEY: Record<KeyDraftProblem, keyof typeof zh> = {
  empty: 'onboarding.error.empty',
  format: 'onboarding.error.format',
  'base-url': 'onboarding.error.baseUrl',
  'base-url-format': 'onboarding.error.baseUrlFormat',
  model: 'onboarding.error.model',
}

const ROUTE = 'onboarding-custom'
const DISPLAY_NAME = 'Custom provider'

function storageOf(storage: OnboardingStorage | undefined): OnboardingStorage | undefined {
  if (storage !== undefined) return storage
  return typeof localStorage === 'undefined' ? undefined : localStorage
}

/**
 * Render the API key step.
 * @param props - locale, storage override, and host credential operations.
 * @returns the centered setup card.
 */
export function OnboardingPage(props: OnboardingPageProps): ReactElement {
  const { t, storage, saveCredential, saveCustomProvider, discoverProviderModels, onConfigured } = props
  const [provider, setProvider] = useState<KeyProvider>('deepseek')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [baseURL, setBaseURL] = useState('')
  const [model, setModel] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const draft: KeyDraft = { provider, apiKey, baseURL, model }

  const succeed = (): void => {
    const state = readOnboardingState(storageOf(storage))
    writeOnboardingState(storageOf(storage), syncApiKey(state, true))
    onConfigured()
  }

  const save = async (verify: boolean): Promise<void> => {
    setError(null)
    const checked = validateKeyDraft(draft)
    if (!checked.ok) {
      setError(t(PROBLEM_KEY[checked.problem]))
      return
    }
    const input: OnboardingProviderDraft = {
      route: ROUTE,
      displayName: DISPLAY_NAME,
      baseURL: baseURL.trim(),
      model: model.trim(),
      apiKey: apiKey.trim(),
    }
    setBusy(true)
    try {
      if (provider === 'custom') {
        if (verify) await discoverProviderModels(input)
        await saveCustomProvider(input)
      } else {
        await saveCredential(apiKey.trim())
      }
      succeed()
    } catch (caught) {
      setError(`${t('onboarding.error.save')}${caught instanceof Error ? caught.message : String(caught)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className={css.page}>
      <section className={css.card} aria-labelledby="onboarding-title">
        <header className={css.brand}>
          <img className={css.mark} src={MAGUA_MARK} alt="" draggable={false} />
          <div>
            <p className={css.welcome}>{t('onboarding.welcome')}</p>
          </div>
        </header>
        <h1 id="onboarding-title" className={css.title}>{t('onboarding.key.title')}</h1>
        <p className={css.body}>{t('onboarding.key.body')}</p>

        <div className={css.group} role="group" aria-label={t('onboarding.provider')}>
          <span className={css.label}>{t('onboarding.provider')}</span>
          <div className={css.segments}>
            <button
              type="button"
              className={provider === 'deepseek' ? css.segmentActive : css.segment}
              aria-pressed={provider === 'deepseek'}
              onClick={() => { setProvider('deepseek'); setError(null) }}
            >
              {t('onboarding.provider.deepseek')}
            </button>
            <button
              type="button"
              className={provider === 'custom' ? css.segmentActive : css.segment}
              aria-pressed={provider === 'custom'}
              onClick={() => { setProvider('custom'); setAdvanced(true); setError(null) }}
            >
              {t('onboarding.provider.custom')}
            </button>
          </div>
        </div>

        <div className={css.group}>
          <label className={css.label} htmlFor="onboarding-key">{t('onboarding.key.label')}</label>
          <div className={css.keyRow}>
            <input
              id="onboarding-key"
              className={css.input}
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              placeholder={t('onboarding.key.placeholder')}
              aria-invalid={error !== null}
              onChange={(event) => { setApiKey(event.target.value); setError(null) }}
            />
            <button
              type="button"
              className={css.reveal}
              aria-label={showKey ? t('onboarding.key.hide') : t('onboarding.key.show')}
              aria-pressed={showKey}
              onClick={() => { setShowKey(value => !value) }}
            >
              {showKey ? t('onboarding.key.hide') : t('onboarding.key.show')}
            </button>
          </div>
        </div>

        {needsCustomFields(provider) && (
          <div className={css.group}>
            <button
              type="button"
              className={css.advancedToggle}
              aria-expanded={advanced}
              onClick={() => { setAdvanced(value => !value) }}
            >
              {t('onboarding.advanced')}
            </button>
            {advanced && (
              <div className={css.advanced}>
                <label className={css.label} htmlFor="onboarding-base-url">{t('onboarding.baseUrl')}</label>
                <input
                  id="onboarding-base-url"
                  className={css.input}
                  value={baseURL}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t('onboarding.baseUrl.placeholder')}
                  onChange={(event) => { setBaseURL(event.target.value); setError(null) }}
                />
                <label className={css.label} htmlFor="onboarding-model">{t('onboarding.model')}</label>
                <input
                  id="onboarding-model"
                  className={css.input}
                  value={model}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t('onboarding.model.placeholder')}
                  onChange={(event) => { setModel(event.target.value); setError(null) }}
                />
              </div>
            )}
          </div>
        )}

        {error !== null && <p className={css.error} role="alert">{error}</p>}

        <button type="button" className={css.submit} disabled={busy} onClick={() => { void save(true) }}>
          {busy ? t('onboarding.submit.busy') : t('onboarding.submit')}
        </button>
        <button type="button" className={css.saveOnly} disabled={busy} onClick={() => { void save(false) }}>
          {t('onboarding.saveOnly')}
        </button>
      </section>
    </main>
  )
}
