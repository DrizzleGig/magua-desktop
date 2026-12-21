/** The request, evidence, local notes and recovered results stay inside the active subject. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TeamBook, TeamEdit, TeamReport, TeamScope, TeamSource } from '@magua/novel-core/types'
import { addLeaveGuard } from '../workspace/leave-guard.ts'
import { Dialog, Icon, useDesk } from './Foundation.tsx'
import { fingerprint } from './toolRuntime.ts'

export interface TeamContext {
  scope: TeamScope
  subject: string
  content: string
  identity: string
  sources: TeamSource[]
  accept(report: TeamReport): void
}

type Props = TeamContext & { question: string; disabled: boolean }
type Tab = 'duoNew' | 'duoMemory' | 'teamProof'
const flip = <T,>(a:T[], x:T) => a.includes(x) ? a.filter(y=>y!==x) : [...a,x]

/** @param props - local input and an explicit, mode-specific adoption action. @returns In-context collaboration control. */
export function Team(props:Props) {
  const {w,api}=useDesk()
  const [open,show]=useState(false)
  const title=api.mode==='roleplay'?w.duoRole:api.mode==='creative'?w.duoCode:w.duoFan
  if (!api.studio.team || props.scope.mode!==api.mode) return null
  return <>
    <button type="button" className="m-duet" disabled={props.disabled} onClick={()=>show(true)}>
      <Icon name="spark" size={15}/>{title}
    </button>
    {open&&createPortal(<Notebook {...props} title={title} close={()=>show(false)}/>,document.querySelector('[data-author]')!)}
  </>
}

function Notebook({scope,subject,content,identity,question,sources,accept,disabled,title,close}:Props & {title:string;close():void}) {
  const {api,w,model,inherited}=useDesk()
  const service=api.studio.team!
  const [book,show]=useState<TeamBook>()
  const [problem,warn]=useState('')
  const [tab,pick]=useState<Tab>('duoNew')
  const [index,choose]=useState(0)
  const [allowed,select]=useState<number[]>([])
  const [notes,permit]=useState<string[]>([])
  const [note,write]=useState('')
  const [origin,setOrigin]=useState('')
  const [query,find]=useState('')
  const [running,wait]=useState('')
  const [anchor,mark]=useState('')
  const [stopping,stop]=useState(false)
  const token=useRef('')
  const busy=!!running
  const role=scope.mode==='roleplay'
  const code=scope.mode==='creative'
  const route=model??inherited
  const row=book?.reports[index]
  const current=JSON.stringify([scope.mode,scope.key,identity,subject,content,role?question.trim():''])
  const stamp=useRef(current)
  stamp.current=current
  const fault=(e:unknown)=>warn(e instanceof Error?e.message:String(e))
  useEffect(()=>{
    let here=true
    void service.read(scope).then(b=>{if(here)show(b)},fault)
    const remove=addLeaveGuard(async()=>!token.current)
    return ()=>{
      here=false
      remove()
      if(token.current && token.current!=='edit')void service.cancel(token.current).catch(()=>undefined)
    }
  },[])
  useEffect(()=>{
    let here=true
    mark('')
    void fingerprint(current).then(s=>{if(here)mark(s)},fault)
    return ()=>{here=false}
  },[current])
  const edit=async(action:TeamEdit['action'],id='')=>{
    if(!book||token.current)return
    if(action==='clear'&&!window.confirm(w.duoClearAsk))return
    if(action==='remove'&&!window.confirm(w.duoRemove))return
    token.current='edit';wait('edit');warn('')
    try{
      show(await service.edit({scope,revision:book.revision,action,id,text:note}))
      permit(notes.filter(n=>n!==id))
      if(action==='remember'||action==='clear'){write('');setOrigin('');find('')}
      if(action==='clear')choose(0)
    }catch(e){fault(e)}
    finally{wait('');token.current=''}
  }
  const send=async()=>{
    if(!book||disabled||token.current||!anchor||!question.trim())return
    const runId=crypto.randomUUID()
    token.current=runId;wait(runId);warn('')
    try{
      const next=await service.run({scope,anchor,runId,revision:book.revision,question:question.trim(),subject,content,
        approved:notes,sources:sources.filter((_,i)=>allowed.includes(i)),...(route&&{modelSelection:route})})
      if(next.reports[0]?.runId!==runId)throw Error(w.teamNotReady)
      show(next);choose(0);pick('teamProof');permit([]);select([])
    }catch(e){
      fault(e)
      try {show(await service.read(scope))} catch { /* Keep the original failure visible. */ }
    }finally{token.current='';wait('');stop(false)}
  }
  const cancel=async()=>{
    stop(true)
    try{if(!await service.cancel(running))stop(false)}
    catch(e){stop(false);fault(e)}
  }
  const adopt=async(report:TeamReport)=>{
    try{
      if(disabled || busy || (await fingerprint(stamp.current))!==report.anchor || stamp.current!==current) throw Error(w.duoLate)
      accept(report);close()
    }catch(e){fault(e)}
  }
  const preview=(s:TeamSource,i:number)=><div key={i} className="m-cite">
    <label className="m-grant"><input type="checkbox" checked={allowed.includes(i)} disabled={busy}
      onChange={()=>select(flip(allowed,i))}/>{s.label} · {s.text.length}</label>
    <details><summary>{w.duoLook}</summary><p>{s.text}</p></details>
  </div>
  const source=book?.reports.find(r=>r.runId===origin)
  const terms=new Set<string>()
  const parts=new Intl.Segmenter('zh',{granularity:'word'}).segment((question+' '+subject+' '+content.slice(-500)).toLowerCase())
  for(const {segment,isWordLike} of parts){
    if(isWordLike&&segment.length>=2&&segment.length<=32)terms.add(segment)
    if(terms.size===48)break
  }
  const score=(text:string)=>Array.from(terms).filter(s=>text.toLowerCase().includes(s)).length
  const visible=book?.notes.filter(n=>!n.archived).sort((a,b)=>score(b.text)-score(a.text))??[]
  return <Dialog title={title} close={()=>{if(!busy)close()}} wide>
    <div className="m-tags">{(['duoNew','duoMemory','teamProof'] as const).map(k=>
      <button key={k} data-active={tab===k} onClick={()=>pick(k)} disabled={busy}>{w[k]}</button>)}</div>
    {problem&&<p role="alert" className="m-error">{problem}</p>}
    {!busy&&book&&book.state!=='idle'&&<p className="m-error">{book.state==='interrupted'?w.duoInterrupted:book.state==='running'?w.duoPending:w.duoFailed}</p>}
    {book&&tab==='duoNew'&&<>
      <small>{role?w.duoRoleHint:code?w.duoCodeHint:w.duoFanHint}</small>
      <div className="m-consent">
        <section className="m-reading"><small>{w.duoCurrent} · {subject}</small>
          <blockquote>{question.trim()||w.duoPrompt}</blockquote><p>{content}</p></section>
        <section className="m-recall">
          <h3>{w.duoMemory} · {notes.length}</h3>
          {!visible.length&&<button onClick={()=>pick('duoMemory')} disabled={busy}><Icon name="plus"/>{w.duoWrite}</button>}
          {visible.map(n=><label className="m-grant" key={n.id}><input type="checkbox" disabled={busy}
            checked={notes.includes(n.id)} onChange={()=>permit(flip(notes,n.id))}/><span>{n.text}{score(n.text)>0&&<small> · {w.teamMatch} {score(n.text)}</small>}</span></label>)}
          {!!sources.length&&<><h3>{w.duoLookup} · {allowed.length}</h3>{sources.map(preview)}</>}
        </section>
      </div>
      <small>{w.duoApprove} {w.duoSaveHint}</small>
      <div className="m-row m-teamFoot"><span className="m-fill">{route?.model??w.model} · {busy?(stopping?w.teamWaitStop:w.duoPending):w.duoLimits}</span>
        {busy?<button className="m-outline" disabled={stopping} onClick={()=>void cancel()}>{w.teamStop}</button>:
          <button className="m-solid" disabled={!anchor||disabled||!question.trim()||book.state==='running'} onClick={()=>void send()}>{w.teamConfirm}</button>}</div>
    </>}
    {book&&tab==='duoMemory'&&<>
      <small>{subject} · {w.duoNoteHint}</small>
      {source&&<p>{w.duoSource} · {source.question}</p>}
      <textarea aria-label={w.duoWrite} placeholder={w.duoWrite} rows={3} maxLength={1000} value={note} onChange={e=>write(e.target.value)}/>
      <div className="m-row"><input className="m-fill" type="search" aria-label={w.duoKey} placeholder={w.duoKey} value={query} onChange={e=>find(e.target.value)}/>
        <button className="m-solid" disabled={busy||!note.trim()} onClick={()=>void edit('remember',origin)}>{w.duoVault}</button></div>
      {book.notes.filter(n=>n.text.includes(query.trim())).map(n=><article key={n.id} className="m-noteRow">
        <small>{new Date(n.at).toLocaleString()} · {n.archived?w.teamOff:n.origin?w.teamProof:w.duoLocal}</small>
        <p>{n.text}</p>
        <div className="m-tags"><button disabled={busy} onClick={()=>void edit(n.archived?'restore':'archive',n.id)}>{n.archived?w.teamRestore:w.teamArchive}</button>
          <button disabled={busy} onClick={()=>void edit('remove',n.id)}>{w.duoForget}</button></div></article>)}
    </>}
    {book&&tab==='teamProof'&&<>
      <div className="m-row"><select className="m-fill" aria-label={w.teamProof} value={index} onChange={e=>choose(Number(e.target.value))}>
        {book.reports.map((r,i)=><option key={r.runId} value={i}>{new Date(r.at).toLocaleString()} · {r.subject} · {r.question.slice(0,22)}</option>)}</select>
        <button disabled={busy} onClick={()=>void edit('clear')}>{w.duoClear}</button></div>
      {row?<><small>{row.model} · {w.teamCost.replace('{n}',String(row.requests))} · {w.teamToolCount.replace('{n}',String(row.lookups.length))}　{row.question}</small>
        <div className="m-consent">
          <section className="m-reading"><h3>{role?w.duoScene:code?w.duoReview:w.duoCanon}</h3>
            <p>{row.review}</p>
            {row.lookups.map((l,i)=><div key={i}><small>{w.teamRefs} · {l.query}</small>
              {!l.matches.length&&<p>{w.teamNone}</p>}
              {l.matches.map((m,j)=><blockquote key={j}>{m.label}<br/>{m.text}</blockquote>)}</div>)}
            {code&&row.anchor===anchor&&<details><summary>{w.fileBefore}</summary><p>{content}</p></details>}
          </section>
          <section className="m-reading"><h3>{role?w.duoAct:code?w.review:w.duoBranch}</h3><p>{row.answer}</p></section>
        </div>
        <div className="m-row m-teamFoot">
          <button disabled={busy} className="m-outline" onClick={()=>{write(row.review.slice(0,1000));setOrigin(row.runId);pick('duoMemory')}}>{w.duoTake}</button>
          <span className="m-fill"/>
          {row.anchor!==anchor?<small>{w.duoLate}</small>:<button className="m-solid" disabled={busy||disabled} onClick={()=>void adopt(row)}>{role?w.duoPut:code?w.fileUse:w.fanReview}</button>}
        </div></>:<p>{w.duoNoRecord}</p>}
      <small>{w.duoReadme}</small>
    </>}
  </Dialog>
}
