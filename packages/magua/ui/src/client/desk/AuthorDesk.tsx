/** Native author navigation. Each renderer belongs to exactly one desktop partition. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ModelSelection } from '@magua/api-novel/types'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import { installWorkspaceDrain } from '../workspace-drain.ts'
import { switchDesktopWorkspace } from '../desktop-workspace.ts'
import { mainSessionModelSelection } from '../sessionModel.ts'
import { loadCharacters } from '../characters.ts'
import { authorWords } from './words.ts'
import {
  DeskContext, Dialog, Icon, Prefs, Side, Tool, icons, modes, useDesk,
  type DeskProps, type Intent, type Mode, type Page,
} from './Foundation.tsx'
import { useDesktopAccount } from './DesktopAccount.tsx'
import { Manuscript } from './Manuscript.tsx'
import { Scene } from './Scene.tsx'
import { Workshop } from './Workshop.tsx'
import { Preferences } from './Preferences.tsx'
import { resolveSettingsDestination, type SettingsDestinationId as Dest } from '../settings/destinations.ts'
import { settingsDeepLinkDestination, settingsDeepLinkHash } from '../settings/settings-link.ts'
import { WorkshopInbox,RoomTools } from './ToolMarket.tsx'
import { Exchange } from './Exchange.tsx'
import css from './Author.module.css'

export type { DeskFace } from './Foundation.tsx'
type Item = { id: string; name: string; detail: string }
const lastKey = 'magua.author.last.'
function recent(mode: Mode): Item[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(lastKey+mode) ?? '[]')
    return Array.isArray(list) ? list.filter(r => typeof r?.id === 'string' && typeof r?.name === 'string' && typeof r?.detail === 'string') : []
  } catch { return [] }
}

/** The desktop enters here only after the main process confirms the active workspace. */
export function AuthorDesk(props: DeskProps) {
  if (props.startupBlocked) {
    const w = authorWords(props.books.currentLocale())
    return <main className={css.desk}><section className="m-first">
      <i className="m-mark"/><h2>{w.unconfirmedWorkspace}</h2>
      <button className="m-solid" onClick={()=>location.reload()}>{w.retry}</button>
    </section></main>
  }
  return <AuthorWorkspace {...props}/>
}

function AuthorWorkspace(props: DeskProps) {
  const [dest,showSettings] = useState<Dest | undefined>(() => settingsDeepLinkDestination(location.hash))
  const select = (value?: Dest) => {
    if (settingsDeepLinkDestination(location.hash)) {
      history.replaceState(history.state, '', value ? settingsDeepLinkHash(value) : location.pathname + location.search)
    }
    showSettings(value)
  }
  const [api] = useState<DeskProps>(()=>({ ...props,
    preferences:section=>select(section??'appearance'),
    studio:{ ...props.studio,openTiers:()=>select('tiers') },
  }))
  const mode = api.mode
  const w = useMemo(() => authorWords(api.books.currentLocale()),[api,props.t])
  const [page,setPage] = useState<Page>(api.startInside?'room':'home')
  const [entered,enter] = useState(api.startInside)
  const [intent,send] = useState<Intent>({ id:0,action:api.selectCopy?'selectCopy':api.startTool?'tool':'resume' })
  // The renderer partition owns this preference. Never copy a connection URL or secret.
  const modelKey = 'magua.desk.model.v1.' + mode
  const [model,chooseModel] = useState<ModelSelection|undefined>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(modelKey) ?? 'null') as ModelSelection|null
      if (value && typeof value.provider === 'string' && value.provider && typeof value.model === 'string' && value.model) {
        return { provider:value.provider,model:value.model,...(typeof value.reasoningEffort==='string'&&{ reasoningEffort:value.reasoningEffort }) }
      }
    } catch { /* An absent or unreadable preference uses the inherited route. */ }
    return undefined
  })
  const inherited = props.useSessions(mainSessionModelSelection)
  const [error,notice] = useState('')
  const setModel = (selection:ModelSelection|undefined) => {
    chooseModel(selection)
    try {
      if (!selection) localStorage.removeItem(modelKey)
      else {
        const { provider,model,reasoningEffort }=selection
        localStorage.setItem(modelKey,JSON.stringify({ provider,model,reasoningEffort }))
      }
    } catch { notice(w.globalFail) }
  }
  const [switching,switchingTo] = useState(false)
  const [small,collapse] = useState(innerWidth<=800)
  const [help,guide] = useState(false)
  const [finding,find] = useState(false)
  const [query,type] = useState('')
  const [items,update] = useState<Item[]>(() => recent(mode))
  const pending = useRef(false)
  const fail = (e: unknown) => notice(e instanceof Error ? e.message : String(e))
  const account = useDesktopAccount(api,page,w,fail)
  const [scenes,useScenes] = useState(false)
  const openingChat = useRef(false)
  useEffect(()=>{
    if(page!=='room'||mode!=='roleplay'||scenes||account.waiting||!account.bridge||openingChat.current)return
    openingChat.current=true
    void account.bridge('friends').then((result)=>{
      if(result?.error)throw Error(result.error)
      if(result?.target==='old')useScenes(true)
      else setPage('home')
    }).catch((e)=>{fail(e);useScenes(true)}).finally(()=>{openingChat.current=false})
  },[page,mode,scenes,account.waiting,account.bridge])
  const remember = (id: string, name: string, detail: string) => {
    const list = [{ id,name,detail },...recent(mode).filter(i => i.id !== id)].slice(0,8)
    try { localStorage.setItem(lastKey+mode,JSON.stringify(list)) } catch { /* Last position is optional. */ }
    update(list)
  }
  const go = (p: Page) => {
    if (pending.current || page === p) return
    notice('')
    if(page==='room'&&p!=='room'){
      void runLeaveGuard().then((ok)=>{if(ok)setPage(p);else notice(w.stop)},fail)
      return
    }
    setPage(p)
  }
  const open = async (target: Mode,action = 'resume',key?: string,chapter?:string) => {
    if(pending.current) return
    notice('')
    if(target !== mode) {
      pending.current = true
      try {
        if(!await runLeaveGuard()) {notice(w.blocked);return}
        switchingTo(true)
        if(!await switchDesktopWorkspace(target,action==='tool'?'tool':undefined)) notice(w.blocked)
      } catch(e) { fail(e) }
      finally { pending.current=false;switchingTo(false) }
      return
    }
    if(mode==='roleplay')useScenes(action==='recent'||action==='talk'||action==='task')
    if(!entered) api.activateRoom()
    if(action !== 'resume') send(old => ({ id:old.id+1,action,...(key && { target:key }),...(chapter && { chapter }) }))
    enter(true)
    setPage('room')
  }
  useEffect(() => {
    api.fullWindow()
    const quitBlocked = () => notice(authorWords(api.books.currentLocale()).quitBlocked)
    window.addEventListener('magua:quit-blocked',quitBlocked)
    const uninstall = installWorkspaceDrain()
    document.documentElement.dataset.maguaAuthor = ''
    const settings = () => select('appearance')
    const linked = () => {
      const destination = settingsDeepLinkDestination(location.hash)
      if (destination) showSettings(destination)
    }
    linked()
    window.addEventListener('hashchange',linked)
    const key = (e:KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented) return
      // Direct renderer key events can arrive before native bindings are active.
      const command = new Map([['k','recent'],['n','new'],['o','open'],[',','settings']]).get(e.key.toLowerCase())
      if (!command) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) window.dispatchEvent(new Event('magua:author-'+command))
    }
    window.addEventListener('magua:author-settings',settings)
    window.addEventListener('keydown',key,true)
    return () => {
      window.removeEventListener('magua:quit-blocked',quitBlocked)
      uninstall()
      window.removeEventListener('hashchange',linked)
      delete document.documentElement.dataset.maguaAuthor
      window.removeEventListener('magua:author-settings',settings)
      window.removeEventListener('keydown',key,true)
    }
  },[api])
  useEffect(() => {
    const handle = (e: Event) => {
      const route = e.type==='magua:author-route' ? (e as CustomEvent<string>).detail : e.type.slice(6)
      if(typeof route!=='string')return
      const destination=resolveSettingsDestination(route)
      if(route==='magua-settings')return select('appearance')
      if(route==='author-shortcuts')return select('notifications')
      if(destination)return select(destination)
      if(document.querySelector('dialog[open]'))return
      if(route==='author-recent'){type('');find(true)}
      else if(route==='dsh-market') go('market')
      else if(route==='plugins') go('tools')
      else if(route==='forum') go('forum')
      else if(route==='magua-tasks') go('tasks')
      else if(route==='magua-library'||route==='author-open') void open(mode,'shelf')
      else if(route==='magua-onboarding') go('home')
      else if(route==='magua-materials') void open(mode,'notes')
      else if(route==='magua-characters'||route==='magua-groups') void open(mode,'people')
      else if(route==='author-new'||route==='conversation') void open(mode,'talk')
      else void open(mode)
    }
    const actions=['route','new','open','recent','shortcuts'].map(k=>'magua:author-'+k)
    actions.forEach(name=>window.addEventListener(name,handle))
    return () => actions.forEach(name=>window.removeEventListener(name,handle))
  })
  useEffect(() => {
    if(page !== 'home' && !finding) return
    let live = true
    const refresh = async (): Promise<Item[]> => {
      if(mode === 'creative') return (await api.project.listCreativeProjects?.() ?? []).map(p => ({ id:p.name, name:p.name, detail:p.version }))
      if(mode === 'roleplay') return loadCharacters(localStorage).map(c => ({ id:c.id,name:c.name,detail:c.remark }))
      const books = (await api.books.listBooks()).filter(b => !b.archived)
      if(mode==='novel'){
        const current=localStorage.getItem('magua.selectedBook')
        books.sort((a,b)=>Number(b.id===current)-Number(a.id===current))
      }
      return Promise.all(books.slice(0,8).map(async (b) => {
        const chapters=await api.books.listChapters(b.id)
        const selected=localStorage.getItem('magua.author.chapter.'+b.id)
        const ch = chapters.find(c=>c.id===selected)??chapters.at(-1)
        return { id:b.id,name:b.title,detail:ch?.title ?? '' }
      }))
    }
    void refresh().then((list) => {
      if(!live) return
      const order = recent(mode).filter(i => list.some(b => i.id === b.id))
      const selected=mode==='novel'?localStorage.getItem('magua.selectedBook'):null
      const sorted=[...list].sort((a,b)=>{
        const rank=(id:string)=>id===selected?-1:order.findIndex(i=>i.id===id)<0?order.length:order.findIndex(i=>i.id===id)
        return rank(a.id)-rank(b.id)
      })
      update(sorted)
    },(e) => {if(live) fail(e)})
    return () => { live=false }
  },[page,mode,api,finding,account.epoch])
  const last = items[0]
  return <DeskContext.Provider value={{ api,w,page,intent,inherited,model,setModel,go,open,fail,remember,guide:()=>guide(true) }}>
    <div className={css.desk} data-author={mode} data-page={page}>
      {page !== 'room' && <div className="m-layout" data-rail={!small}>
        {!small && <Side main collapse={() => collapse(true)}>
          <Tool name={w.home} icon="tile" label active={page==='home'} run={() => go('home')}/>
          <Tool name={w.newTalk} icon="pen" label run={() => void open(mode,'talk')}/>
          <Tool name={w.tasks} icon="task" label active={page==='tasks'} run={() => go('tasks')}/>
          <Tool name={w.market} icon="box" label active={page==='market'} run={() => go('market')}/>
          <Tool name={w.forum} icon="chat" label active={page==='forum'} run={() => go('forum')}/>
          {!!items.length && <h4>{w.recent}</h4>}
          {items.slice(0,5).map(b => <Tool key={b.id} name={[b.name,b.detail].filter(Boolean).join(' · ')} label icon={icons[mode]} run={() => void open(mode,'recent',b.id)}/>)}
        </Side>}
        <main className="m-page">
          <div className="m-top">
            {small && <Tool icon="side" name={w.toggle} run={() => collapse(false)}/>}
            {page !== 'home' && <Tool icon="back" name={w.home} label run={() => go('home')}/>}
            <span className="m-fill"/>
            {account.button}
            {entered && <Tool icon={icons[mode]} name={w.returnRoom} label run={() => go('room')}/>}
            <Prefs/>
          </div>
          {page === 'home' ? <div className="m-hub">
            <div className="m-center">
              <div className="m-emblem"><i className="m-mark"/></div>
              <h1>{w.begin}</h1><p>{w.tag}</p>
              <section className="m-cards">
                {modes.map(m => <button key={m} data-mode={m} onClick={() => void open(m)}>
                  <strong><Icon name={icons[m]} size={21}/>{w[m]}<span className="m-fill"/><i><Icon name="arrow" size={15}/></i></strong>
                  <small>{w[(m+'Hint') as 'novelHint'|'roleplayHint'|'creativeHint'|'fanficHint']}</small>
                </button>)}
              </section>
              {last && <button className="m-continue" onClick={() => void open(mode,'recent',last.id)}>
                <Icon name="time" size={16}/>{w.continue}<b>{last.name}</b><span>{last.detail}</span><Icon name="arrow" size={15}/>
              </button>}
            </div>
            <button className="m-privacy" onClick={() => guide(true)}><Icon name="lock" size={13}/>{w.privacy}</button>
          </div> : page === 'tasks' ? <Activity/> : <Exchange key={page} page={page}/>}
        </main>
      </div>}
      {entered && <div className="m-room" hidden={page !== 'room'} data-space={mode}>
        {!account.waiting && (mode === 'creative' ? <Workshop/> : <RoomTools>{mode === 'roleplay'
          ? (!account.bridge||scenes?<Scene/>:<button onClick={()=>go('home')}>{w.home}</button>)
          : <Manuscript key={account.epoch} syncStatus={account.status}/>}</RoomTools>)}
      </div>}
      {account.popup}
      <WorkshopInbox/>
      {dest && <Preferences dest={dest} close={()=>select(undefined)} select={select}/>}
      {finding && <Dialog title={w.recent} close={()=>find(false)}>
        <input type="search" placeholder={w.search} value={query} onChange={e=>type(e.target.value)}/>
        {items.filter(i=>(i.name+' '+i.detail).toLowerCase().includes(query.trim().toLowerCase())).map(i=>
          <button key={i.id} className="m-list" onClick={()=>{find(false);void open(mode,'recent',i.id)}}>
            <span>{i.name}<small>{i.detail}</small></span><Icon name="next"/>
          </button>)}
        {!items.length && <small>{w.empty}</small>}
      </Dialog>}
      {help && <Dialog title={w.tips} close={() => guide(false)}>
        <p>{w.guide}</p><p>{w.guide2}</p><p>{w.guide3}</p>
        <button className="m-solid" onClick={() => {guide(false);api.preferences('connections')}}>{w.offline}</button>
      </Dialog>}
      {(switching||account.waiting) && <div className="m-busy"><i className="m-mark"/>{w.loading}</div>}
      {document.documentElement.dataset.recoveryCopy && <button className="m-copyMark" onClick={()=>select('data')}>
        {w.recoveredWorkspace} · {document.documentElement.dataset.recoveryCopy}
      </button>}
      {error && <div className="m-toast" role="alert"><span>{error}</span><Tool name={w.close} icon="x" run={() => notice('')}/></div>}
    </div>
  </DeskContext.Provider>
}

function Activity() {
  const { w,api,open,fail } = useDesk()
  const [items,set] = useState<(Item & { book?:string;chapter?:string })[]>()
  useEffect(() => {
    let live=true
    const list = async () => {
      if(api.mode === 'roleplay') return loadCharacters(localStorage).map(c => ({ id:c.id,name:c.name,detail:c.remark }))
      if(api.mode === 'creative') return (await api.project.listCreativeProjects?.() ?? []).map(p => ({ id:p.name,name:p.name,detail:p.updatedAt }))
      const books = await api.books.listBooks()
      const rows = []
      for(const b of books.filter(b => !b.archived).slice(0,8)) {
        const chapters = await api.books.listChapters(b.id)
        for (const c of chapters.slice(-5)) {
          if(api.mode==='novel'){
            const decisions=await api.books.listDecisions(b.id,c.id)
            for(const x of decisions.slice(0,10)){
              rows.push({ id:x.id,name:[b.title,c.title,w.plot].join(' · '),detail:x.note.slice(0,90),book:b.id,chapter:c.id,at:x.createdAt })
            }
          }
          for(const x of await api.books.listWritingTasks(b.id,c.id,10)) {
            rows.push({ id:x.id,name:[b.title,c.title,x.instruction || x.stage].join(' · '),detail:x.status+' · '+x.createdAt,book:b.id,chapter:c.id,at:x.createdAt })
          }
          if(!live) return []
        }
      }
      return rows.sort((a,b)=>b.at.localeCompare(a.at))
    }
    void list().then((rows) => {if(live)set(rows)},(e)=>{if(live){fail(e);set([])}})
    return () => {live=false}
  },[api])
  return <section className="m-scroll"><div className="m-bound">
    <h1>{w.tasks}</h1><p>{w.activity}</p>
    {items?.map(i => <button className="m-list" key={i.id} onClick={() => open(api.mode,i.chapter?'task':'recent',i.book ?? i.id,i.chapter)}>
      <span>{i.name}<small>{i.detail}</small></span><Icon name="next"/>
    </button>)}
    {!items ? w.loading : !items.length && <div className="m-empty">{w.empty}</div>}
  </div></section>
}
