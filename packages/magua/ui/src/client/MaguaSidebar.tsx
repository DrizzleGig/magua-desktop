/** Magua product sidebar: book-first navigation, brand, and the settings seat. */
import { useEffect, useState, type ReactElement } from 'react'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import tokens from './design/magua-tokens.module.css'
import type { zh } from './locales.ts'
import { MAGUA_MARK } from './magua-mark.ts'
import { MODE_CHANGED_EVENT, readOnboardingState, type MaguaWorkspaceMode } from './onboarding/state.ts'
import { GLOBAL_NAV, PANEL, navItemsForMode } from './workspace/mode-registry.ts'
import { installWorkspaceDrain } from './workspace-drain.ts'
import { enableDesktopWorkspaceIsolation, readDesktopWorkspaceIsolation } from './desktop-workspace.ts'
import css from './MaguaSidebar.module.css'

const BRAND_NAME = 'Magua'

/** Actions the sidebar needs from the layout service. */
export interface MaguaSidebarFace {
  /** Open a panel through the workspace router. */
  openPanel(id: MainPanelId): void
  /** Open the settings overlay without replacing the mounted main panel. */
  openSettings(): void
  openCommunity?(): void
  openExtensions?(): void
  /** Ask the router to leave the workspace for the mode hub. */
  switchMode(): void
  /** Collapse or expand the sidebar column. */
  toggleSidebar(): void
  /** Start a blank author session in the current workspace. */
  startSession(): void
  /** Open one recently used session from the current workspace. */
  openSession(sessionId: string): void
}

/** Full composed props for the Magua sidebar. */
export type MaguaSidebarProps =
  PropsRuntime<'sidebar'>
  & PropsLocale<'magua.home'>
  & PropsRenderSlots<'sidebar.panellist'>
  & InjectFace<MaguaSidebarFace>

const SUBMIT_PLUGIN_URL = 'https://github.com/DrizzleGig/magua-market/issues/new?template=plugin-submission.yml'

const MODE_NAME_KEY: Record<MaguaWorkspaceMode, keyof typeof zh> = {
  novel: 'onboarding.launch.mode.novel',
  fanfic: 'onboarding.launch.mode.fanfic',
  roleplay: 'onboarding.launch.mode.roleplay',
  creative: 'onboarding.launch.mode.creative',
}

function storageOf(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage
}

/**
 * Render the Magua navigation rail.
 * @param props - layout owner props, locale, child slots, and layout actions.
 * @returns the sidebar.
 */
export function MaguaSidebar(props: MaguaSidebarProps): ReactElement {
  const {
    t, collapsed, width, renderSlot,
  } = props
  const sessions = props.useSessions(state => state)
  const active = props.usePanelInfo(info => info.activePanelId)
  const onboarding = active === ('magua-onboarding' as MainPanelId)
  const [mode, setMode] = useState<MaguaWorkspaceMode | null>(() => readOnboardingState(storageOf()).activeMode)
  const [isolationActive, setIsolationActive] = useState<boolean | null>(null)
  const [isolationSetup, setIsolationSetup] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')

  useEffect(() => {
    const onChange = (): void => { setMode(readOnboardingState(storageOf()).activeMode) }
    window.addEventListener(MODE_CHANGED_EVENT, onChange)
    return () => { window.removeEventListener(MODE_CHANGED_EVENT, onChange) }
  }, [])
  useEffect(() => installWorkspaceDrain(), [])
  useEffect(() => {
    let live = true
    void readDesktopWorkspaceIsolation().then((value) => { if (live) setIsolationActive(value) })
    return () => { live = false }
  }, [])

  const enableIsolation = (): void => {
    if (isolationSetup === 'busy' || isolationSetup === 'done') return
    if (typeof window !== 'undefined' && !window.confirm(t('isolation.enableConfirm'))) return
    setIsolationSetup('busy')
    void enableDesktopWorkspaceIsolation().then((created) => {
      setIsolationSetup(created ? 'done' : 'failed')
    }, () => { setIsolationSetup('failed') })
  }

  const navItems = mode === null ? [] : navItemsForMode(mode)
  const recentSessions = mode === null
    ? []
    : sessions.ids
      .map(id => sessions.byId[id])
      .filter((session): session is NonNullable<typeof session> => (
        session !== undefined && !session.blank && session.parentId === undefined
      ))
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 6)

  return (
    <aside className={`${css.sidebar} ${tokens.scope}`} style={{ width }} data-mode={mode ?? undefined} data-collapsed={collapsed}>
      <div className={css.brand}>
        <button className={css.homeLink} type="button" aria-label={t('studio.home')} onClick={props.switchMode}>
          <img className={css.brandMark} src={MAGUA_MARK} alt="" draggable={false} />
          <span className={css.brandName}>{BRAND_NAME}</span>
        </button>
        <button
          type="button"
          className={css.collapse}
          aria-label={t(collapsed ? 'shell.expand' : 'shell.collapse')}
          aria-expanded={!collapsed}
          onClick={() => { props.toggleSidebar() }}
        >
          <MaguaIcon name="side" size={18} />
        </button>
      </div>

      {mode === null && !onboarding && (
        <button type="button" className={css.navItem} onClick={props.switchMode}>{t('studio.home')}</button>
      )}
      {!onboarding && mode !== null && (
        <>
          <div className={css.slotSink} aria-hidden="true">
            {renderSlot('sidebar.panellist', { size: 18, active: false })}
          </div>

          <nav className={css.nav} aria-label={t('nav')}>
            <button type="button" className={css.newButton} onClick={() => { props.startSession() }}>
              <span className={css.navIcon} aria-hidden="true"><MaguaIcon name="plus" size={18} /></span>
              <span className={css.navLabel}>{t('nav.new')}</span>
            </button>
            {navItems.map(item => (
              <button
                key={item.id}
                type="button"
                className={active === item.id ? css.navItemActive : css.navItem}
                aria-current={active === item.id ? 'page' : undefined}
                onClick={() => { props.openPanel(item.id) }}
              >
                <span className={css.navIcon} aria-hidden="true"><MaguaIcon name={item.icon} size={18} /></span>
                <span className={css.navLabel}>{t(item.label)}</span>
              </button>
            ))}
            <div className={css.navDivider} aria-hidden="true" />
            {props.openCommunity && (
              <button type="button" className={css.navItem} onClick={props.openCommunity}>
                <span className={css.navIcon}><MaguaIcon name="chat" size={18} /></span>
                <span className={css.navLabel}>{t('studio.community')}</span>
              </button>
            )}
            {GLOBAL_NAV.map(item => (
              <button
                key={item.id}
                type="button"
                className={active === item.id ? css.navItemActive : css.navItem}
                aria-current={active === item.id ? 'page' : undefined}
                aria-haspopup={item.id === PANEL.settings ? 'dialog' : undefined}
                onClick={() => {
                  if (item.id === PANEL.settings) props.openSettings()
                  else if (item.id === PANEL.market && props.openExtensions) props.openExtensions()
                  else props.openPanel(item.id)
                }}
              >
                <span className={css.navIcon} aria-hidden="true"><MaguaIcon name={item.icon} size={18} /></span>
                <span className={css.navLabel}>{item.id === PANEL.market && props.openExtensions ? t('studio.tools') : t(item.label)}</span>
              </button>
            ))}
          </nav>

          {mode !== null && (
            <button type="button" className={css.switchMode} onClick={() => { props.switchMode() }}>
              <span className={css.navIcon} aria-hidden="true"><MaguaIcon name="mode" size={18} /></span>
              <span className={css.navLabel}>{t('nav.switchMode')} · {t(MODE_NAME_KEY[mode])}</span>
            </button>
          )}

          {recentSessions.length > 0 && (
            <section className={css.recent} aria-label={t('nav.recent')}>
              <p className={css.recentTitle}>{t('nav.recent')}</p>
              {recentSessions.map(session => (
                <button
                  key={session.id}
                  type="button"
                  className={css.recentItem}
                  title={session.displayTitle}
                  onClick={() => { props.openSession(session.id) }}
                >
                  <span className={css.recentDot} aria-hidden="true" />
                  <span className={css.recentLabel}>{session.displayTitle}</span>
                </button>
              ))}
            </section>
          )}

          {isolationActive === false && !collapsed && (
            <div className={css.isolationWarning} role="note">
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

          <div className={css.foot}>
            <a
              className={css.submitPlugin}
              href={SUBMIT_PLUGIN_URL}
              target="_blank"
              rel="noreferrer"
              title={t('nav.submitPlugin')}
            >
              <span className={css.navIcon} aria-hidden="true"><MaguaIcon name="arrow" size={18} /></span>
              <span className={css.navLabel}>{t('nav.submitPlugin')}</span>
            </a>
          </div>
        </>
      )}
    </aside>
  )
}
