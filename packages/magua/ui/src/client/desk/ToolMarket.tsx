/** Isolated local trial slots. Only active copies in this renderer partition can run. */
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react'
import type {Delivery, TrialTool} from '@magua/workspace-core/tool-transfer'
import {changeSlot,verifyOffer,toolKey,runPlugin,slots,skillPlan,receivedKey, type Slot,type RequestLink} from './toolRuntime.ts'
import {Dialog,Icon,Tool,useDesk} from './Foundation.tsx'
import {RuntimeList} from './ProjectChecks.tsx'
import {backSlot} from './projectHistory.ts'
import {ModelPicker} from './ModelPicker.tsx'
import {addLeaveGuard} from '../workspace/leave-guard.ts'

export const inbound='magua.author.incomingRequest'
const changed='magua:trial-changed'
const bookmarks='magua.author.trialBookmarks'
function saved():string[]{
  try{const list=JSON.parse(localStorage.getItem(bookmarks)??'[]');return Array.isArray(list)?list:[]}catch{return []}
}
export function WorkshopInbox(){
  const {api,w,fail,go,open}=useDesk()
  const arrival=useRef<Promise<Delivery|null>|undefined>(undefined)
  const [item,show]=useState<Delivery>()
  const [old,prior]=useState<Slot>()
  const [busy,wait]=useState(false)
  const [error,report]=useState('')
  useEffect(()=>{
    let live=true
    if(!window.dshDesktopWorkspace?.claimWorkshop)return
    arrival.current??=window.dshDesktopWorkspace.claimWorkshop()
    void arrival.current.then(async value=>{
      if(!value||value.to!==api.mode)return
      const message=value.message
      if(message.type==='offer'){
        const tool=await verifyOffer(message)
        const existing=(await slots()).find(s=>s.id===toolKey(tool))
        if(live)prior(existing)
      }
      if(live)show(value)
    }).catch(e=>{if(live)fail(e)})
    return ()=>{live=false}
  },[api])
  if(!item)return null
  const {message:m,from}=item
  const feedback=m.type==='feedback'?m.name+' · '+w[m.kind]+' · '+(m.state==='checked'?w.measured:w.returnDraft):''
  const confirm=async()=>{
    if(busy)return
    wait(true)
    try{
      if(m.type==='request'){
        const draft:RequestLink={id:m.id,title:m.title,body:m.body,kind:m.kind,from}
        sessionStorage.setItem(inbound,JSON.stringify(draft))
        open('creative','incoming',m.id)
      }else if(m.type==='feedback'){
        const post=(await api.settings.listDemandPosts({})).find(p=>p.id===m.id)
        if(!post)throw Error(w.loadError)
        localStorage.setItem(receivedKey+m.id,feedback)
        sessionStorage.setItem(backSlot,m.id);go('forum')
      }else{
        await changeSlot(old,m,w)
        window.dispatchEvent(new Event(changed))
        go('market')
      }
      show(undefined)
    }catch(e){report(String(e))}
    finally{wait(false)}
  }
  return <Dialog title={m.type==='request'?w.fromRequest:m.type==='feedback'?w.postFeedback:w.incomingTrial} close={()=>{if(!busy)show(undefined)}}>
    <b>{w[from]}　→　{w[api.mode]}</b>
    {m.type==='request'?<><h2>{m.title}</h2><p className="m-wrap">{m.body}</p><small>{w.workHint}</small></>:
      m.type==='feedback'?<><p>{feedback}</p><small>{w.postNotice}</small></>:<>
        <RuntimeList tool={m.tool}/>
        <small>{w.measured} · {m.digest.slice(0,12)}</small>
        {old&&<p>{w.activeBuild} · {old.active.tool.version} · {old.active.digest.slice(0,12)}</p>}
        <p>{w.trialScope}</p>
      </>}
    {m.type==='offer'&&old?.active.digest===m.digest?<button className="m-outline" onClick={()=>{show(undefined);go('market')}}>{w.alreadyThere} · {w.marketLink}</button>:
      <button disabled={busy} className="m-solid" onClick={()=>void confirm()}>{m.type==='offer'?w.doTrial:m.type==='feedback'?w.acceptBack:w.startWork}</button>}
    {error&&<p className="m-error">{error}</p>}
  </Dialog>
}

export function TrialCards({tab,query}:{tab:string;query:string}){
  const {w,api,fail}=useDesk()
  const [rows,set]=useState<Slot[]>([])
  const [favorites,mark]=useState(saved)
  const [selected,pick]=useState<string>()
  const selectedSlot=rows.find(row=>row.id===selected)
  const refresh=()=>void slots().then(set,fail)
  useEffect(()=>{refresh();window.addEventListener(changed,refresh);return ()=>window.removeEventListener(changed,refresh)},[])
  const cards=rows.filter(({active:{tool},id})=>(['discover','installed'].includes(tab)||tab===tool.kind||(tab==='bookmarkTool'&&favorites.includes(id)))
    &&(tool.name+' '+tool.description).toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()))
  if(!cards.length&&tab==='bookmarkTool')return <small>{w.noSavedTrials}</small>
  if(!rows.length)return api.mode!=='creative'&&tab==='plugin'?<small>{w.emptyTrials}</small>:null
  return <>
    {cards.map(({active:{tool,digest},id,enabled})=><button key={id} onClick={()=>pick(id)}>
      <div className="m-row"><Icon name={tool.kind==='skill'?'spark':'code'}/><b>{tool.name}</b>{favorites.includes(id)&&<Icon name="star"/>}</div>
      <strong>{tool.description}</strong>
      <small>{w[tool.kind]}　·　{tool.version}　·　{digest.slice(0,8)}</small><small>{w[api.mode]}　·　{enabled?w.toggleOn:w.toggleOff}　·　{w.controlTry}</small>
    </button>)}
    {selectedSlot&&<ToolDetails key={selectedSlot.revision} slot={selectedSlot} close={()=>pick(undefined)} update={refresh}
      favorite={favorites.includes(selectedSlot.id)} bookmark={()=>{
        const next=favorites.includes(selectedSlot.id)?favorites.filter(id=>id!==selectedSlot.id):[...favorites,selectedSlot.id]
        try{localStorage.setItem(bookmarks,JSON.stringify(next));mark(next)}catch(e){fail(e)}
      }}/>}
  </>
}

// Selection is captured only on click. It stays in the current room and never enters the tool registry.
const TrialContext=createContext<((excerpt:string)=>void)|undefined>(undefined)

export function RoomTools({children}:{children:ReactNode}){
  const {w,fail}=useDesk()
  const [tools,list]=useState<Slot[]>([])
  const [excerpt,select]=useState<string>()
  const [current,open]=useState<Slot>()
  useEffect(()=>{
    let live=true
    const load=()=>void slots().then(rows=>{if(live)list(rows.filter(r=>r.enabled))},fail)
    load()
    window.addEventListener(changed,load)
    return ()=>{live=false;window.removeEventListener(changed,load)}
  },[])
  const close=()=>{open(undefined);select(undefined)}
  return <TrialContext.Provider value={tools.length?select:undefined}>
    {children}
    {excerpt!==undefined&&(current
      ?<ToolDetails slot={current} close={close} initial={excerpt} update={()=>{}} favorite={false} bookmark={()=>{}}/>
      :<Dialog title={w.useLocalTool} close={close}>
        <small>{w.excerptPrivacy}</small>
        {tools.map(s=><button key={s.id} className="m-list" onClick={()=>open(s)}>
          <Icon name={s.active.tool.kind==='skill'?'spark':'code'}/><span>{s.active.tool.name}<small>{s.active.tool.description}</small></span>
          <small>{w[s.active.tool.kind]} · {s.active.tool.version}</small>
        </button>)}
      </Dialog>)}
  </TrialContext.Provider>
}
export function UseTrial({excerpt,busy,label=true}:{excerpt:()=>string;busy:boolean;label?:boolean}){
  const show=useContext(TrialContext)
  const {w,fail}=useDesk()
  return show?<Tool icon="box" label={label} name={w.useLocalTool} disabled={busy} run={()=>{
    const part=excerpt()
    if(!part.trim()||part.length>12000){fail(w.excerptLimit);return}
    show(part)
  }}/>:null
}

function ToolDetails({slot,close,update,favorite,bookmark,initial}:{slot:Slot;close():void;update():void;favorite:boolean;bookmark():void;initial?:string}){
  const {w,api,model,inherited}=useDesk()
  const [text,edit]=useState(initial??'')
  const [trying,attempt]=useState(initial!==undefined)
  const [pick,select]=useState(false)
  const [output,show]=useState('')
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const [pending,ask]=useState<'remove'|'rollback'|''>('')
  const [instruction,set]=useState('')
  const active=useRef<AbortController|undefined>(undefined)
  const offer=slot.active
  const tool:TrialTool=offer.tool
  const plugin=tool.kind==='plugin'
  useEffect(()=>{
    if(initial!==undefined&&!plugin){
      void verifyOffer(offer).then(t=>set(skillPlan(t).instructions)).catch(e=>report(String(e)))
    }
    return ()=>active.current?.abort()
  },[])
  useEffect(()=>addLeaveGuard(async()=>!busy),[busy])
  const handle=async(action:'try'|'toggle'|'remove'|'rollback'|'run')=>{
    if(busy)return
    wait(true);report('');show('')
    try{
      if(action==='try'||action==='run'){
        const current=(await slots()).find(r=>r.id===slot.id)
        if(current?.revision!==slot.revision||!current.enabled)throw Error(w.badOffer)
        const verified=await verifyOffer(current.active)
        if(action==='try'){
          if(!plugin)set(skillPlan(verified).instructions)
          attempt(true);return
        }
        if(!text.trim())return
        active.current=new AbortController()
        if(plugin){
          const result=await runPlugin(verified,[{title:w.toolTrial,text,revision:0}],active.current.signal,w)
          show([w.matches+' · '+result.hits,...result.examples,w.loadedFiles+' · '+result.loaded.join(' / ')].join('\n'))
        }else{
          const selection=model??inherited
          show(await api.studio.consult({kind:'explain',label:tool.name+' · SKILL.md',text,
            question:w.skillQ+'\n'+skillPlan(verified).instructions,previous:'',...(selection&&{modelSelection:selection})}))
        }
      }else{
        await changeSlot(slot,action,w)
        window.dispatchEvent(new Event(changed))
        if(action==='remove')close()
        update()
      }
    }catch(e){report(String(e))}
    finally{wait(false)}
  }
  return <Dialog title={trying?w.toolTrial:w.controlTry} close={()=>{if(!busy)close()}}>
    <div className="m-row"><strong>{w[api.mode]}</strong><small>{w.trialSource} · {offer.digest.slice(0,12)}</small>
      <span className="m-fill"/>{initial===undefined&&<button data-active={favorite} onClick={bookmark}><Icon name="star"/>{favorite?w.unbookmarkTool:w.bookmarkTool}</button>}</div>
    <RuntimeList tool={tool}/>
    {trying?<><textarea rows={5} disabled={busy} maxLength={12000} placeholder={w.trialText} value={text} onChange={e=>{show('');edit(e.target.value)}}/>
      {!plugin&&<>
        <details><summary>{w.assemble}</summary><pre className="m-code">{instruction}</pre></details>
        <button onClick={()=>select(!pick)} disabled={busy}>{w.model} · {(model??inherited)?.model??w.autoModel}</button>
        {pick&&<ModelPicker compact close={()=>select(false)}/>}
      </>}
      <button className="m-solid" disabled={!text.trim()||busy||!slot.enabled||(!plugin&&!instruction)} onClick={()=>void handle('run')}>{busy?w.wait:plugin?w.tryLocal:w.applySkill}</button>
      {output&&<p className="m-wrap m-package">{output}</p>}
      {initial!==undefined?<small>{w.excerptPrivacy}</small>:
        <button disabled={busy} onClick={()=>{attempt(false);show('')}}>{w.controlTry}</button>}
    </>:<>
      {slot.previous&&<small>{w.oldTrial} · {slot.previous.tool.version} · {slot.previous.digest.slice(0,12)}</small>}
      {pending?<><p>{pending==='remove'?w.removeQuestion:w.trialRevert+' · '+slot.previous?.tool.version}</p>
        <div className="m-tags"><button disabled={busy} onClick={()=>ask('')}>{w.cancel}</button>
          <button disabled={busy} onClick={()=>void handle(pending)}>{w.ok}</button></div></>:<>
        <button className="m-solid" disabled={busy||!slot.enabled} onClick={()=>void handle('try')}>{w.toolTrial}</button>
        <div className="m-tags"><button disabled={busy} onClick={()=>void handle('toggle')}>{slot.enabled?w.off:w.on}</button>
          {slot.previous&&<button disabled={busy} onClick={()=>ask('rollback')}>{w.trialRevert}</button>}
          <button disabled={busy} onClick={()=>ask('remove')}>{w.trialRemove}</button></div>
      </>}
    </>}
    {error&&<small className="m-error">{error}</small>}
  </Dialog>
}
