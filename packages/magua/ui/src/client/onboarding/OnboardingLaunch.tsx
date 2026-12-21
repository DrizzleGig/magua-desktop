/** First-run mode hub: four workspaces to enter. */
import { useState, type ReactElement } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MaguaIcon } from '../design/MaguaIcon.tsx'
import type { MaguaIconName } from '../design/icon-names.ts'
import tokens from '../design/magua-tokens.module.css'
import type { zh } from '../locales.ts'
import type { MaguaWorkspaceMode } from './state.ts'
import { enableDesktopWorkspaceIsolation } from '../desktop-workspace.ts'
import css from './OnboardingLaunch.module.css'

/** Props for the mode hub. */
export interface OnboardingLaunchProps extends PropsLocale<'magua.home'> {
  /** Persist the choice and open that workspace. */
  onSelect(mode: MaguaWorkspaceMode): void
  readonly openConnections?: (() => void) | undefined
  readonly openSettings?: (() => void) | undefined
  readonly openCommunity?: (() => void) | undefined
  readonly openExtensions?: (() => void) | undefined
  /** Desktop isolation state; null when the shell does not provide it. */
  readonly isolationActive?: boolean | null
  /** Whether a Desktop workspace switch is waiting for confirmation. */
  readonly pending?: boolean
  /** Visible failure message from the last switch attempt. */
  readonly error?: string | null
  /** Persisted active mode, used for the truthful last-used badge; null on first use. */
  readonly lastUsed?: MaguaWorkspaceMode | null
  /** Whether the author opted in to see this hub on every startup. */
  readonly showOnStartup?: boolean
  /** Persist the startup choice; absent fixtures render no checkbox. */
  onShowOnStartupChange?(enabled: boolean): void
}

const MODES = [
  { mode: 'novel', icon: 'book', title: 'onboarding.launch.mode.novel', desc: 'onboarding.launch.desc.novel' },
  { mode: 'fanfic', icon: 'branch', title: 'onboarding.launch.mode.fanfic', desc: 'onboarding.launch.desc.fanfic' },
  { mode: 'roleplay', icon: 'role', title: 'onboarding.launch.mode.roleplay', desc: 'onboarding.launch.desc.roleplay' },
  { mode: 'creative', icon: 'box', title: 'onboarding.launch.mode.creative', desc: 'onboarding.launch.desc.creative' },
] as const satisfies ReadonlyArray<{
  mode: MaguaWorkspaceMode
  icon: MaguaIconName
  title: keyof typeof zh
  desc: keyof typeof zh
}>

/**
 * Render the four-mode design hub.
 * @param props - locale and the selection callback.
 * @returns the hub card.
 */
export function OnboardingLaunch(props: OnboardingLaunchProps): ReactElement {
  const {
    t, onSelect, isolationActive = null, pending = false, error = null,
    lastUsed = null, showOnStartup = false, onShowOnStartupChange,
  } = props
  const [isolationSetup, setIsolationSetup] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')
  const enableIsolation = (): void => {
    if (isolationSetup === 'busy' || isolationSetup === 'done') return
    if (typeof window !== 'undefined' && !window.confirm(t('isolation.enableConfirm'))) return
    setIsolationSetup('busy')
    void enableDesktopWorkspaceIsolation().then((created) => {
      setIsolationSetup(created ? 'done' : 'failed')
    }, () => { setIsolationSetup('failed') })
  }
  return (
    <main className={`${css.page} ${tokens.scope}`} data-hub={Boolean(props.openSettings)} aria-busy={pending ? true : undefined}>
      {props.openSettings && (
        <nav className={css.hubRail} aria-label={t('nav')}>
          <strong><i className={css.portrait} aria-hidden="true" />Magua</strong>
          <span className={css.activeHome}><MaguaIcon name="tile" size={18} />{t('studio.home')}</span>
          <button type="button" disabled={pending} onClick={props.openExtensions}>
            <MaguaIcon name="box" size={18} />{t('studio.tools')}
          </button>
          <button type="button" disabled={pending} onClick={props.openCommunity}>
            <MaguaIcon name="chat" size={18} />{t('studio.community')}
          </button>
          {props.openConnections && <button type="button" disabled={pending} onClick={props.openConnections}>
            <MaguaIcon name="connect" size={18} />{t('settings.destination.connections')}
          </button>}
          <button type="button" disabled={pending} onClick={props.openSettings}>
            <MaguaIcon name="settings" size={18} />{t('nav.settings')}
          </button>
        </nav>
      )}
      <section className={css.launcher} aria-labelledby="onboarding-launch-title">
        <header className={css.hero}>
          <i className={css.portrait} aria-hidden="true" />
          <h1 id="onboarding-launch-title" className={css.title}>{t(props.openSettings ? 'studio.welcome' : 'onboarding.launch.title')}</h1>
          <p className={css.body}>
            {t(isolationActive === true ? 'onboarding.launch.bodyIsolated' : 'onboarding.launch.body')}
          </p>
        </header>
        {isolationActive === false && (
          <div className={css.isolationNotice} role="note">
            <p>{t('isolation.disabled')} {t('isolation.setupHint')}</p>
            {isolationSetup === 'done'
              ? <p role="status">{t('isolation.setupDone')}</p>
              : (
                <>
                  {isolationSetup === 'failed' && <p role="alert">{t('isolation.setupFailed')}</p>}
                  <button
                    type="button"
                    className={css.isolationAction}
                    disabled={isolationSetup === 'busy'}
                    onClick={enableIsolation}
                  >
                    {isolationSetup === 'busy' ? t('isolation.enabling') : t('isolation.enable')}
                  </button>
                </>
              )}
          </div>
        )}
        <div className={css.grid}>
          {MODES.map(item => (
            <button
              key={item.mode}
              type="button"
              className={css.modeCard}
              data-mode={item.mode}
              disabled={pending}
              onClick={() => { onSelect(item.mode) }}
            >
              <span className={css.cover} aria-hidden="true" />
              {item.mode === lastUsed && <span className={css.lastUsed}>{t('onboarding.launch.lastUsed')}</span>}
              <span className={css.cardBody}>
                <span className={css.cardHeading}>
                  <span className={css.icon}><MaguaIcon name={item.icon} size={22} /></span>
                  <span className={css.modeTitle}>{t(item.title)}</span>
                </span>
                <span className={css.modeDesc}>{t(item.desc)}</span>
                <span className={css.cardFooter}>
                  <span className={css.enter} aria-hidden="true"><MaguaIcon name="arrow" size={18} /></span>
                </span>
              </span>
            </button>
          ))}
        </div>
        {lastUsed && props.openSettings && (
          <button type="button" className={css.resume} disabled={pending} onClick={() => onSelect(lastUsed)}>
            <MaguaIcon name="time" size={16} />{t('desk.recent')}<b>{t(`onboarding.launch.mode.${lastUsed}`)}</b>
            <MaguaIcon name="arrow" size={16} />
          </button>
        )}
        {onShowOnStartupChange !== undefined && (
          <div className={css.footer}>
            <label className={css.startupOption}>
              <input
                type="checkbox"
                checked={showOnStartup}
                onChange={(event) => { onShowOnStartupChange(event.target.checked) }}
              />
              <span>{t('onboarding.launch.showOnStartup')}</span>
            </label>
          </div>
        )}
        {pending && <p className={css.status} role="status" aria-live="polite">{t('onboarding.launch.switching')}</p>}
        {error !== null && <p className={css.error} role="alert">{error}</p>}
      </section>
    </main>
  )
}
