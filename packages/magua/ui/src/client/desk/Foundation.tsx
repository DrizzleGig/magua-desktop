/** Navigation and editor primitives shared by the four author spaces. */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ModelSelection } from '@magua/api-novel/types'
import type { PropsRuntime, PropsLocale, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { LibraryFace } from '../LibraryPage.tsx'
import type { HomeFace } from '../HomePage.tsx'
import type { CharacterFace } from '../CharactersPage.tsx'
import type { CreativeFace } from '../CreativePage.tsx'
import type { SettingsFace } from '../SettingsPage.tsx'
import type { SettingsDestinationId } from '../settings/destinations.ts'
import type { MaguaWorkspaceMode } from '../onboarding/state.ts'
import type { MaguaIconName } from '../design/icon-names.ts'
import { MaguaIcon as Icon } from '../design/MaguaIcon.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import type { StudioActions } from '../studio/ModelChoice.tsx'
import type { Words } from './words.ts'

export type Mode = MaguaWorkspaceMode
export type Page = 'home' | 'room' | 'tasks' | 'market' | 'forum' | 'tools'
export type Intent = { id: number; action: string; target?: string; chapter?: string }
export interface DeskFace {
  mode: Mode
  startupBlocked: boolean
  startInside: boolean
  startTool: boolean
  selectCopy: boolean
  books: HomeFace
  files: Pick<LibraryFace, 'previewTextBook' | 'importTextBook' | 'renameBook' | 'listBackupContents' | 'listBackupChapters' | 'restoreBackupChapter'>
  studio: StudioActions
  project: CreativeFace
  character: CharacterFace
  settings: SettingsFace
  activateRoom(): void
  preferences(section?: SettingsDestinationId): void
  fullWindow(): void
}
export type DeskProps = PropsRuntime<'main'> & PropsLocale<'magua.home'> & InjectFace<DeskFace>
export interface Navigation {
  w: Words
  api: DeskProps
  page: Page
  intent: Intent
  inherited: ModelSelection | undefined
  model: ModelSelection | undefined
  setModel(selection: ModelSelection | undefined): void
  go(page: Page): void
  open(mode: Mode, action?: string, target?: string, chapter?: string): void
  fail(error: unknown): void
  remember(id: string, name: string, detail: string): void
  guide(): void
}
export const DeskContext = createContext<Navigation | null>(null)
export function useDesk(): Navigation {
  const desk = useContext(DeskContext)
  if (!desk) throw new Error('Missing author workspace')
  return desk
}
export const modes: readonly Mode[] = ['novel','fanfic','roleplay','creative']
export const icons: Record<Mode, MaguaIconName> = { novel: 'novel', fanfic: 'branch', roleplay: 'role', creative: 'layers' }
export { Icon }
export function Brand({ mark = false }: { mark?: boolean }) {
  const { w, go } = useDesk()
  return <button className="m-brand" title={w.home} onClick={() => go('home')}><i className="m-mark"/>{!mark && w.brand}</button>
}
export function Tool({ icon, name, run, label, active, disabled }: {
  icon: MaguaIconName; name: string; run(): void; label?: boolean; active?: boolean; disabled?: boolean
}) {
  return <button type="button" className="m-tool" title={name} aria-label={name} data-active={active} disabled={disabled} onClick={run}>
    <Icon name={icon} size={17}/>{label && <span>{name}</span>}
  </button>
}
export function Prefs({ theme = true }: { theme?: boolean }) {
  const { w, api, fail } = useDesk()
  return <>{theme && <Tool icon="moon" name={w.theme} run={() => {
    const dark = api.settings.currentThemePreference()
    const next=dark === 'dark' || (dark === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark'
    void api.settings.saveGlobalPreference?.('magua.themePreference',next).then(ok=>{
      if(ok)api.settings.setThemePreference(next)
      else fail(w.globalFail)
    }).catch(fail)
  }}/>}<Tool icon="settings" name={w.settings} run={() => api.preferences()}/></>
}
export function Modes() {
  const { api, w, go, open } = useDesk()
  const [show,set] = useState(false)
  return <div className="m-relative">
    <button className="m-switch" onClick={() => set(!show)} aria-expanded={show} title={w.switch}>
      <Icon name={icons[api.mode]} size={17}/>{w[api.mode]}<Icon name="down" size={14}/>
    </button>
    {show && <Flyout end={() => set(false)}>
      <Tool icon="tile" name={w.home} label run={() => { set(false); go('home') }}/>
      {modes.map(m => <Tool key={m} icon={icons[m]} name={w[m]} label active={api.mode === m} run={() => { set(false);open(m) }}/>)}
    </Flyout>}
  </div>
}
export function Flyout({ end, children }: { end(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const out = (e: PointerEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) end() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end() }
    document.addEventListener('pointerdown',out)
    document.addEventListener('keydown',key)
    return () => { document.removeEventListener('pointerdown',out);document.removeEventListener('keydown',key) }
  },[end])
  return <div ref={ref} className="m-fly">{children}</div>
}
export function Side({ children, collapse, main = false }: { children: ReactNode; collapse(): void; main?: boolean }) {
  const { w, api, page, go, guide } = useDesk()
  return <aside className="m-side">
    <div className="m-row"><Brand/><span className="m-fill"/><Tool icon="side" name={w.toggle} run={collapse}/></div>
    {!main && <Modes/>}
    <nav>{children}</nav>
    <footer>
      {!main && <><Tool icon="box" label name={w.market} run={() => go('market')}/><Tool icon="chat" label name={w.forum} run={() => go('forum')}/></>}
      {main && <Tool icon="layers" name={w.tools} label active={page === 'tools'} run={() => go('tools')}/>}
      <Tool icon="settings" label name={w.settings} run={() => api.preferences()}/>
      {main && <Tool icon="book" name={w.tips} label run={guide}/>}
      <button className="m-profile" onClick={() => api.preferences('connections')}>
        <i className="m-landscape"/><span>{w.account}<small>{main ? w[api.mode] : w.noModel}</small></span>
      </button>
    </footer>
  </aside>
}
export function Dialog({ title, close, children, wide=false }: { title: string; close():void; children: ReactNode; wide?: boolean }) {
  const { w } = useDesk()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    element.querySelector<HTMLElement>('input:not([type=file]),textarea')?.focus()
    return () => element.close()
  },[])
  return <dialog ref={ref} className="m-dialog" data-wide={wide} aria-label={title}
    onCancel={e => { e.preventDefault(); close() }} onClick={e => { if(e.target === ref.current) close() }}>
    <div><header className="m-row"><h2>{title}</h2><span className="m-fill"/><Tool icon="x" name={w.close} run={close}/></header>{children}</div>
  </dialog>
}
export function NameForm({ name, value='', submit, disabled=false }: {
  name: string; value?: string; submit(text: string): void; disabled?: boolean
}) {
  const [text,set] = useState(value)
  return <form className="m-row" onSubmit={e => {e.preventDefault(); if(!disabled && text.trim()) submit(text.trim())}}>
    <input className="m-fill" aria-label={name} placeholder={name} value={text} onChange={e => set(e.target.value)} maxLength={100}/>
    <button className="m-solid" disabled={!text.trim() || disabled}>{name}</button>
  </form>
}
export function download(name: string, text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text],{ type: 'text/plain;charset=utf-8' }))
  link.download = name.replace(/[<>:"/\\|?*]/g,'-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),3000)
}
export function Composer({ value, set, hint, submit, busy=false, children }: {
  value: string; set(s: string): void; hint: string; submit(): void; busy?: boolean; children?: ReactNode
}) {
  const { w, model } = useDesk()
  const [expanded,show] = useState(false)
  return <div className="m-composer">
    <textarea rows={2} value={value} placeholder={hint} aria-label={hint} disabled={busy} onChange={e => set(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault();if(value.trim() && !busy) submit() }
      }}/>
    <div className="m-row">
      {children}<span className="m-fill"/>
      <div className="m-relative">
        <button title={model?.model ?? w.model} onClick={() => show(!expanded)} aria-expanded={expanded}>
          <Icon name="sliders" size={15}/><span>{model?.model ?? w.model}</span><Icon name="down" size={12}/>
        </button>
        {expanded && <Flyout end={() => show(false)}>
          <ModelPicker compact close={()=>show(false)}/>
        </Flyout>}
      </div>
      <button className="m-send" title={w.send} aria-label={w.send} disabled={busy || !value.trim()} onClick={submit}><Icon name={busy?'time':'arrow'} size={18}/></button>
    </div>
  </div>
}
