/** Settings belong to the author window. Only the model-specific tier control comes from the shared services. */
import { useEffect, useRef, useState } from 'react'
import { SnapshotPanel } from './SnapshotPanel.tsx'
import { BackupRecovery } from './BackupRecovery.tsx'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import { MAGUA_VERSION, MAGUA_RUNTIME } from '../version.ts'
import { LOCALE_OPTIONS } from '../locales.ts'
import { SETTINGS_DESTINATIONS, type SettingsDestinationId as Dest } from '../settings/destinations.ts'
import { ModelPicker } from './ModelPicker.tsx'
import { readStartWithModePicker, writeStartWithModePicker } from '../onboarding/state.ts'
import { ACCENT_PRESET_IDS, ACCENT_PALETTES, ACCENT_CHANGED_EVENT, ACCENT_PREFERENCE_KEY, readAccentPreference } from '../appearance-accent.ts'
import { INTERFACE_DENSITY_CHANGED_EVENT, INTERFACE_DENSITY_KEY, readInterfaceDensity } from '../appearance-density.ts'
import { SCENE_BACKGROUND_IDS, SCENE_BACKGROUND_KEY, SCENE_BACKGROUND_CHANGED_EVENT, readSceneBackground } from '../appearance-background.ts'
import { autosaveEnabled, setAutosave } from '../preferences.ts'
import { readEditorFontFamily, editorFontFamilyCss, EDITOR_FONT_FAMILY_IDS, EDITOR_FONT_FAMILY_KEY } from '../editor-typography.ts'
import { isCreativeProviderPatch } from '@magua/workspace-core/creative-provider'
import { buildCustomProviderProfile } from '../byok.ts'
import type { CustomProviderInput, CustomProviderSummary } from '../byok.ts'
import type { BackupInfo, Material } from '@magua/novel-core/types'
import type { WritingBudgetStatus } from '@magua/api-novel/types'
import { Icon, Tool, useDesk } from './Foundation.tsx'
import type { Words } from './words.ts'

const titles = {memory:'memoryPrefs'} as const
const label=(d:Dest,w:Words)=>w[d==='memory'?titles.memory:d]
const blank:CustomProviderInput={route:'',baseURL:'',model:'',apiKey:'',displayName:''}
export function Preferences({dest,close,select}:{dest:Dest;close():void;select(d:Dest):void}){
  const {api,w,go}=useDesk()
  const a=api.settings
  const ref=useRef<HTMLDialogElement>(null)
  const [q,search]=useState('')
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const [ready,connect]=useState(false)
  const [key,secret]=useState('')
  const [providers,store]=useState<CustomProviderSummary[]>([])
  const [form,fill]=useState<CustomProviderInput>()
  const [edited,replace]=useState(false)
  const [models,discover]=useState<string[]>([])
  const [budget,measure]=useState<WritingBudgetStatus>()
  const [limit,draft]=useState('')
  const [memos,read]=useState<Material[]>([])
  const [backups,list]=useState<BackupInfo[]>([])
  const [bookCount,count]=useState(0)
  const [,render]=useState(0)
  const update=()=>render(n=>n+1)
  const run=async (fn:()=>Promise<void>)=>{
    if(busy)return
    report('');wait(true)
    try{await fn();update()}catch(e){report(String(e))}finally{wait(false)}
  }
  const connections=async()=>{
    connect((await a.loadCredential()).configured)
    store(await a.listCustomProviders())
  }
  const readBudget=async()=>{
    const current=await a.writingBudgetStatus()
    measure(current);draft(String(current.limit))
  }
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    if(ref.current)ref.current.querySelector('section')?.scrollTo(0,0)
    report('')
    const refresh=async()=>{
      switch(dest){
        case 'connections': await connections();break
        case 'preferences': await readBudget();break
        case 'memory': if(a.listMaterials)read(await a.listMaterials());break
        case 'data': case 'about':
          count((await a.listBooks()).length);list(await a.listBackups());break
      }
    }
    let live=true
    void refresh().catch(e=>{if(live)report(String(e))})
    return ()=>{live=false}
  },[dest])
  const pref=(k:Parameters<NonNullable<typeof a.saveGlobalPreference>>[0],value:string,event?:string)=>void run(async()=>{
    if(!await a.saveGlobalPreference?.(k,value))throw Error(w.globalFail)
    if(event)window.dispatchEvent(new Event(event))
  })
  const saveLimit=()=>void run(async()=>{if(!/^\d+$/.test(limit))throw Error(w.budget);await a.setWritingBudget(Number(limit));await readBudget()})
  const name=localStorage.getItem(EDITOR_FONT_FAMILY_KEY)?readEditorFontFamily(localStorage):'serif'
  const size=Number(localStorage.getItem('magua.editorFontSize')||20)
  const line=Number(localStorage.getItem('magua.editorLineHeight')||2.1)
  const bg=readSceneBackground(localStorage)
  const tone=readAccentPreference(localStorage)
  const filtered=SETTINGS_DESTINATIONS.filter(row=>[label(row.id,w),api.t(row.aliases),api.t(row.keywords)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  return <dialog className="m-preferences" data-shortcut-modal="settings" ref={ref} aria-label={w.settings} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div>
      <aside><h2>{w.settings}</h2>
        <input type="search" placeholder={w.settingsSearch} value={q} onChange={e=>search(e.target.value)}/>
        {(['global','workspace'] as const).map(group=><div key={group}>
          <small>{group==='global'?w.global:w.space}</small>
          {filtered.filter(row=>group==='global'?row.scope==='global':row.scope!=='global').map(row=>
            <button key={row.id} data-setting={row.id} data-active={row.id===dest} onClick={()=>select(row.id)}><Icon name={row.icon} size={16}/>{label(row.id,w)}</button>)}
        </div>)}
        {!filtered.length && w.empty}
      </aside>
      <section data-destination={dest}>
        <header className="m-row"><h2>{label(dest,w)}</h2><span className="m-fill"/>
          <Tool name={w.close} icon="x" run={close}/></header>
        {busy && <small>{w.wait}</small>}
        {!!error && <p className="m-error" role="alert">{error}</p>}
        {dest==='appearance' && <>
          <div className="m-themes">{(['light','dark','system'] as const).map(v=>
            <button data-active={a.currentThemePreference()===v} key={v} onClick={()=>void run(async()=>{
              if(!await a.saveGlobalPreference?.('magua.themePreference',v))throw Error(w.globalFail)
              a.setThemePreference(v)
            })}><i data-visual={v}/>{w[v]}</button>)}</div>
          <div className="m-row"><b className="m-fill">{w.accent}</b><div className="m-palette">
            {(['auto',...ACCENT_PRESET_IDS] as const).map(v=><button title={w[v]} aria-label={w[v]} key={v} data-active={tone===v}
              style={{background:v==='auto'?'conic-gradient(#735ac5,#3999d1,#cf637d,#735ac5)':ACCENT_PALETTES[v].light}}
              onClick={()=>pref(ACCENT_PREFERENCE_KEY,v,ACCENT_CHANGED_EVENT)}/>)}
          </div></div>
          <b>{w.sceneBg}</b><div className="m-scenes">
            {(['auto',...SCENE_BACKGROUND_IDS] as const).map(v=><button className="m-art" key={v} data-art={v==='tea'?'roleplay':v==='workbench'?'creative':v==='clouds'?'fanfic':v}
              title={w[v]} aria-label={w[v]} data-active={bg===v} onClick={()=>pref(SCENE_BACKGROUND_KEY,v,SCENE_BACKGROUND_CHANGED_EVENT)}>
              {v==='none'?<Icon name="x"/>:v==='auto'?w.auto:null}
            </button>)}
          </div>
          <b>{w.reading}</b>
          <div className="m-example" style={{fontSize:size+'px',fontFamily:editorFontFamilyCss(name),lineHeight:line}}>{w.preview}</div>
          <div className="m-fonts">
            <label>{api.t('settings.fontFamily')}<select value={name} onChange={e=>pref(EDITOR_FONT_FAMILY_KEY,e.target.value,'magua:editor-style')}>
              {EDITOR_FONT_FAMILY_IDS.map(v=><option value={v} key={v}>{w[v]}</option>)}</select></label>
            <label>{api.t('settings.fontSize')}<select value={size} onChange={e=>pref('magua.editorFontSize',e.target.value,'magua:editor-style')}>
              {Array.from({length:19},(_,i)=><option key={i}>{i+12}</option>)}</select></label>
            <label>{api.t('settings.lineHeight')}<select value={line} onChange={e=>pref('magua.editorLineHeight',e.target.value,'magua:editor-style')}>
              {[1.4,1.5,1.6,1.7,1.8,1.9,2,2.1,2.2,2.4].map(v=><option key={v}>{v}</option>)}</select></label>
          </div>
          <div className="m-row"><b className="m-fill">{w.density}</b>
            <select value={readInterfaceDensity(localStorage)} onChange={e=>pref(INTERFACE_DENSITY_KEY,e.target.value,INTERFACE_DENSITY_CHANGED_EVENT)}>
              <option value="comfortable">{w.comfortable}</option><option value="compact">{w.compact}</option>
            </select></div>
        </>}
        {dest==='general' && <>
          <label className="m-row"><b className="m-fill">{w.language}</b>
            <select value={a.currentLocale()==='zh'?'zh-CN':a.currentLocale()} onChange={e=>{
              const id=e.target.value
              void run(async()=>{if(await a.switchLocale(id)===false)throw Error(w.globalFail)})
            }}>{LOCALE_OPTIONS.map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</select></label>
          <label className="m-row"><span className="m-fill">{w.startHome}</span>
            <input type="checkbox" checked={readStartWithModePicker(localStorage,true)} onChange={e=>{writeStartWithModePicker(localStorage,e.target.checked);update()}}/></label>
          <p>{w.privacy}</p>
        </>}
        {dest==='connections' && <>
          <small>{w.localConnection}</small>
          <div className="m-row"><strong>{w.ds}</strong><small className="m-fill">{ready?w.ready:w.notReady}</small>
            {ready && <button disabled={busy} onClick={()=>{if(window.confirm(w.clearConfirm))void run(async()=>{await a.clearCredential();await connections()})}}>{w.forget}</button>}
          </div>
          <div className="m-row">
            <input type="password" autoComplete="off" className="m-fill" value={key} placeholder={w.ds+' '+w.apiKey} onChange={e=>secret(e.target.value)}/>
            <button className="m-solid" disabled={!key.trim()||busy} onClick={()=>void run(async()=>{await a.saveCredential(key.trim());secret('');await connections()})}>{w.save}</button>
          </div>
          {providers.map(row=><div className="m-row" key={row.route}>
            <div className="m-fill">{row.displayName||row.route}<small>{row.models.join(', ')}</small></div>
            <Tool icon="edit" name={w.edit} run={()=>{replace(true);discover([]);fill({route:row.route,displayName:row.displayName??'',baseURL:row.baseURL??'',model:row.models[0]??'',apiKey:''})}}/>
            <Tool icon="x" name={w.forget} run={()=>{if(window.confirm(w.clearConfirm))void run(async()=>{await a.removeCustomProvider(row.route);await connections()})}}/>
          </div>)}
          {!form ? <button className="m-outline" onClick={()=>{replace(false);fill(blank);discover([])}}><Icon name="plus"/>{w.custom}</button> :
            <div className="m-stack">
              {(['route','displayName','baseURL','apiKey','model'] as const).map(k=><label key={k} className="m-row">
                {k==='model'?w.modelName:w[k]}
                <input type={k==='apiKey'?'password':'text'} autoComplete="off" value={form[k]} className="m-fill"
                  disabled={busy || (k==='route'&&edited)} list={k==='model'?'authorModels':undefined} onChange={e=>fill({...form,[k]:e.target.value})}/>
              </label>)}
              <datalist id="authorModels">{models.map(m=><option key={m} value={m}/>)}</datalist>
              <div className="m-tags">
                <button disabled={busy||!form.baseURL||!form.apiKey} onClick={()=>void run(async()=>discover(await a.discoverProviderModels(form)))}>{w.testModels}</button>
                <button disabled={busy} onClick={()=>fill(undefined)}>{w.cancel}</button>
                <button disabled={!form.model||!form.apiKey||!form.route||!form.baseURL||busy} onClick={()=>void run(async()=>{
                  if(api.mode==='creative'&&!isCreativeProviderPatch({id:'llm-pi-ai',name:'@deepseek-ai/dsh-llm-pi-ai',
                    config:{providers:{[form.route]:buildCustomProviderProfile(form,!edited)}}}))throw Error(w.badRoute)
                  await a.saveCustomProvider(form,edited);fill(undefined);await connections()
                })}>{w.save}</button>
              </div>
            </div>}
          <Tool icon="sliders" name={w.selectTier} label run={()=>select('tiers')}/>
        </>}
        {dest==='tiers' && <><p>{w.tierHint}</p>
          <ModelPicker close={()=>{}}/>
        </>}
        {dest==='preferences' && <>
          <label className="m-row"><b className="m-fill">{w.autosave}</b>
            <input type="checkbox" checked={autosaveEnabled()} onChange={e=>{setAutosave(e.target.checked);update()}}/></label>
          <p>{w.budget}</p><div className="m-row">
            <input className="m-fill" type="number" value={limit} min={0} onChange={e=>draft(e.target.value)}/><button className="m-solid" onClick={saveLimit}>{w.save}</button>
          </div>{budget && <small>{w.used} · {budget.used}</small>}
          <Tool icon="sliders" name={w.tiers} label run={()=>select('tiers')}/>
        </>}
        {dest==='notifications' && <>
          <p>{w.tipsNotice}</p>
          {[[w.keyCombo,'Ctrl + ,'],[w.newTalk,'Ctrl + N'],[w.recent,'Ctrl + K'],[api.mode==='creative'?w.projects:api.mode==='roleplay'?w.characters:api.mode==='fanfic'?w.origin:w.shelf,'Ctrl + O'],[w.shortSave,'Ctrl + S'],[w.send,'Enter'],[w.closeHint,'Esc']].map(([k,v])=>
            <div className="m-list" key={v}>{k}<kbd>{v}</kbd></div>)}
        </>}
        {dest==='about' && <>
          <div className="m-row"><i className="m-mark"/><h2>{w.brand} v{MAGUA_VERSION}</h2><small>{w.authorBuild}</small></div>
          <div className="m-list"><span>{w.teamRuntime}</span><code>Magua Runtime</code></div>
          <small>{w.teamRuntimeInfo}</small>
          <div className="m-list"><span>{w.teamSupport}</span><code>DSH {MAGUA_RUNTIME}</code></div>
          <small>{w.teamUpstream}</small>
          <div className="m-list"><span>{w.localStatus}</span><b>{w[api.mode]}</b></div>
          <small>{w.bookLabel} {bookCount}　·　{w.backupsLabel} {backups.length}</small>
          <button className="m-outline" onClick={()=>select('data')}>{w.data}</button>
        </>}
        {dest==='memory' && <>
          <p>{api.mode==='roleplay'?w.roleMemo:api.mode==='creative'?w.creatorHint:w.memoryHint}</p>
          {memos.map(m=><details key={m.id}><summary>{m.title}{m.archived?' · '+w.teamOff:''}</summary><p>{m.body}</p>
            {api.mode==='novel'&&m.kind==='memory'&&m.bookId&&api.studio.scenes&&
              <button className="m-outline" disabled={busy} onClick={()=>void run(async()=>{
                const saved=await api.studio.scenes!.archive(m.id,!m.archived)
                read(items=>items.map(item=>item.id===m.id?saved:item))
              })}>{m.archived?w.teamRestore:w.teamArchive}</button>}
          </details>)}
          {!memos.length && <small>{w.empty}</small>}
        </>}
        {dest==='extensions' && (['market','tools','forum'] as const).map(k=>
          <button className="m-list" key={k} onClick={()=>{close();go(k)}}>{w[k]}<Icon name="next"/></button>)}
        {dest==='data' && <>
          <SnapshotPanel/>
          {(api.mode==='novel'||api.mode==='fanfic'||backups.length>0)&&<details>
          <summary>{w.legacyBooks} · {backups.length}</summary><div className="m-stack">
          <p>{w.backupHint}</p><small>{w.bookLabel} {bookCount} · {w.backupsLabel} {backups.length}</small>
          <button className="m-solid" disabled={busy} onClick={()=>void run(async()=>{
            if(!await runLeaveGuard())throw Error(w.saveFirst)
            await a.createBackup({includeDrafts:true,includeHistory:true});list(await a.listBackups())
          })}>{w.backup}</button>
          {api.mode==='novel'&&backups.length>0&&<BackupRecovery backups={backups} close={close}/>}
          {backups.map(b=><div className="m-list" key={b.name}><span>{b.name}<small>{b.createdAt}</small></span>{Math.ceil(b.size/1024)} KB</div>)}
          </div></details>}
        </>}
      </section>
    </div>
  </dialog>
}
