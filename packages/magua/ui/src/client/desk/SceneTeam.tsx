/** Author review of book recall, optional search and the original contributions to this passage. */
import { useEffect, useRef, useState } from 'react'
import type { SceneAnchor, ScenePreview, SceneRequest, SceneSource } from '@magua/novel-core/types'
import { Dialog, useDesk } from './Foundation.tsx'
import type { Passage, SceneRecord } from './passage.ts'
import type { Words } from './words.ts'

type Kind=SceneRequest['kind']
const sourceName=(w:Words,k:SceneSource['kind'])=>k==='canon'?w.teamCanon:k==='summary'?w.teamSummary:k==='decision'?w.plot:w.teamSource
const count=(text:string,n:number)=>text.replace('{n}',String(n))
const teamName=(w:Words,kind:Kind)=>kind==='read'?w.teamReader:kind==='pair'?w.teamDraft:w.teamEditor

interface ReviewProps {
  scene:Passage
  initial:Kind
  question:string
  candidate:string
  close():void
  pending(value:boolean):void
  complete(report:SceneRecord):void
}

/** @param props - immutable chapter range and local notebook actions. @returns Per-request grants with an explicit send step. */
export function SceneTeam({scene:v,initial,question,candidate,close,pending,complete}:ReviewProps){
  const {w,api,model,inherited}=useDesk()
  const actions=api.studio.scenes!
  const route=model??inherited
  const [kind,pick]=useState(initial)
  const [preview,show]=useState<ScenePreview>()
  const [approved,approve]=useState<string[]>([])
  const [search,permit]=useState(false)
  const [problem,warn]=useState('')
  const [running,wait]=useState('')
  const [stopping,stop]=useState(false)
  const [anchor]=useState<SceneAnchor>(()=>({
    bookId:v.book,chapterId:v.chapter,revision:v.revision,created:v.created,start:v.start,end:v.end,quote:v.quote,
    question:initial==='read'?'':question.trim()||w.sceneQ,
  }))
  const token=useRef('')
  const reading=kind==='read'
  const preferences=reading?[w.tasteA,w.tasteB].map((base,i)=>[base,v.preferences?.[i===0?'he':'zhou']].filter(Boolean).join('\n')):[]
  useEffect(()=>{
    if(reading)return
    let here=true
    void actions.preview(anchor).then(value=>{
      if(!here)return
      show(value)
      approve([])
    },err=>{if(here)warn(err instanceof Error?err.message:String(err))})
    return ()=>{here=false}
  },[actions,anchor,reading])
  useEffect(()=>()=>{if(token.current)void actions.cancel(token.current).catch(()=>undefined)},[actions])
  const send=async()=>{
    if(token.current||(!reading&&!preview))return
    const id=crypto.randomUUID()
    token.current=id
    warn('');wait(id);pending(true)
    try{
      const result=await actions.develop({
        anchor,kind,runId:id,snapshot:preview?.snapshot??'',approved,allowSearch:search,insert:v.insert,
        candidate:reading?candidate:'',preferences,...(route&&{modelSelection:route}),
      })
      if(result.runId!==id||result.kind!==kind)throw new Error(w.teamNotReady)
      complete({...result,createdAt:new Date().toISOString(),question:anchor.question,insert:v.insert,
        candidate:reading?candidate:'',preferences})
    }catch(e){warn(e instanceof Error?e.message:String(e))}
    finally{token.current='';pending(false);wait('');stop(false)}
  }
  const cancel=async()=>{
    if(stopping||!running)return
    stop(true)
    try{if(!await actions.cancel(running))stop(false)}
    catch(e){stop(false);warn(e instanceof Error?e.message:String(e))}
  }
  return <Dialog title={reading?w.teamReader:w.teamTitle} close={()=>{if(!running)close()}} wide>
    {!reading&&<div className="m-tags">
      {(['discuss','pair'] as const).map(k=><button key={k} data-active={kind===k} disabled={!!running} onClick={()=>pick(k)}>
        {k==='pair'?w.teamDraft:w.teamCheck}</button>)}
    </div>}
    <div className="m-consent">
      <section className="m-reading">
        <small>{reading?w.draftStatus:w.teamBrief} · {w.revision} {v.revision}</small>
        <blockquote>{reading?candidate:v.quote}</blockquote>
        {reading?preferences.map(t=><p key={t} className="m-wrap">{t}</p>):<>
          <h3>{w.teamUser}</h3><p>{anchor.question}</p>
          <small>{v.insert?w.continued:w.replaced}</small>
        </>}
      </section>
      {reading?<section className="m-package">
        <h3>{w.teamReport}</h3><p>{w.teamLimit}</p>
      </section>:<section className="m-stack">
        <div className="m-row"><h3>{w.teamSource}</h3><small>{approved.length} / {preview?.sources.length??0}</small>
          {!!preview?.sources.length&&<small>{w.teamOptIn}</small>}</div>
        {!preview&&!problem&&<small role="status">{w.teamPrep}</small>}
        {preview&&!preview.sources.length&&<small>{w.teamEmpty}</small>}
        {preview&&preview.sources.length>0&&<div className="m-recall">
          {preview.sources.map(s=><label key={s.id} className="m-grant">
            <input type="checkbox" disabled={!!running} checked={approved.includes(s.id)}
              onChange={e=>approve(e.target.checked?[...approved,s.id]:approved.filter(id=>id!==s.id))}/>
            <span><small>{sourceName(w,s.kind)} · {s.title}</small>{s.excerpt}
              {!!s.matches.length&&<small>{w.teamMatch} · {s.matches.join(' / ')}</small>}</span>
          </label>)}
        </div>}
        {!!preview?.preceding&&<label className="m-grant">
          <input type="checkbox" disabled={!!running} checked={search} onChange={e=>permit(e.target.checked)}/>
          <span>{count(w.teamSearch,preview.preceding)}<small>{w.teamHits}</small></span>
        </label>}
      </section>}
    </div>
    {!reading&&<div className="m-stack">
      <div>{kind==='pair'?w.teamPair:w.teamTalk} {kind==='pair'&&v.drafts[1]&&w.teamChange}
        <small>{w.teamScope} {w.teamLimitNote}</small></div>
    </div>}
    {problem&&<p role="alert" className="m-error">{problem}</p>}
    <footer className="m-row m-teamFoot">
      <span className="m-fill">{route?.model??w.teamFallback}
        <small role="status">{running?(stopping?w.teamWaitStop:w.teamWait):count(w.teamConsent,kind==='pair'?5:3)}</small></span>
      {running?<button className="m-outline" disabled={stopping} onClick={()=>void cancel()}>{w.teamStop}</button>:<>
        <button onClick={close}>{w.cancel}</button>
        <button className="m-solid" disabled={!reading&&!preview} onClick={()=>void send()}>{w.teamConfirm}</button>
      </>}
    </footer>
  </Dialog>
}

/** @param props - passage-local original reports. @returns Inspectable evidence with an author-only memory action. */
export function SceneHistory({scene:v,title,close}:{scene:Passage;title:string;close():void}){
  const {w,api}=useDesk()
  const [index,select]=useState(0)
  const [memo,edit]=useState<string>()
  const [saved,done]=useState(false)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const reports=v.reports!
  const r=reports[index]!
  const names={editor:w.teamEditor,action:v.pick===undefined?w.takeA:w.teamFirst,
    dialogue:v.pick===undefined?w.takeB:w.teamSecond,readerA:w.tasteA,readerB:w.tasteB,reviewer:w.teamJudgement}
  const remember=async()=>{
    if(!memo?.trim()||busy)return
    wait(true);fail('')
    try{await api.books.saveMemory(title,memo.trim(),v.book);edit(undefined);done(true)}
    catch(e){fail(e instanceof Error?e.message:String(e))}finally{wait(false)}
  }
  return <Dialog title={w.teamProof} close={()=>{if(!busy)close()}} wide>
    <div className="m-tags">
      {reports.map((item,i)=><button key={item.runId} disabled={busy||memo!==undefined} data-active={i===index}
        onClick={()=>{select(i);done(false);fail('')}}>{teamName(w,item.kind)} · {new Date(item.createdAt).toLocaleTimeString()}</button>)}
    </div>
    <section className="m-package">
      <b>{r.model}　·　{count(w.teamCost,r.requests)}　·　{count(w.teamToolCount,r.lookups.length)}</b>
      <small>{w.teamHistory}</small>
      {r.question&&<p>{r.question}</p>}
      <details><summary>{r.kind==='read'?w.draftStatus:w.teamBrief+' · '+(r.insert?w.continued:w.replaced)}</summary>
        <p>{r.candidate||v.quote}</p>{r.preferences.map(s=><small key={s}>{s}</small>)}</details>
    </section>
    <div className="m-consent">
      <section className="m-reading">
        {r.turns.map(t=><article key={t.role} className="m-record">
          <h3>{names[t.role]}</h3><p>{t.text}</p>
        </article>)}
      </section>
      <section className="m-reading">
        {r.lookups.map((l,i)=><article className="m-record" key={l.name+'-'+String(i)}>
          <h3>{l.name==='find_passages'?w.teamRefs:w.teamRecall} · {l.query}</h3>
          {l.excerpts.map((x,j)=><div key={j}><blockquote>{x.text}</blockquote><small>{x.title}</small></div>)}
          {!l.excerpts.length&&<small>{w.teamNone}</small>}
        </article>)}
        {r.sources.map(s=><article className="m-record" key={s.id}>
          <small>{sourceName(w,s.kind)} · {s.title}</small><p>{s.excerpt}</p>
        </article>)}
        {r.kind==='read'&&<small>{w.teamLimit}</small>}
        {r.kind!=='read'&&!r.lookups.length&&!r.sources.length&&<small>{w.teamPlain}</small>}
      </section>
    </div>
    {error&&<p className="m-error" role="alert">{error}</p>}
    {memo!==undefined?<section className="m-package">
      <small>{w.teamKeep}</small>
      <textarea aria-label={w.teamSource} readOnly={busy} rows={3} maxLength={480} value={memo} onChange={e=>edit(e.target.value)}/>
      <div className="m-row"><span className="m-fill"/><button disabled={busy} onClick={()=>edit(undefined)}>{w.cancel}</button>
        <button className="m-solid" disabled={busy||!memo.trim()} onClick={()=>void remember()}>{w.save}</button></div>
    </section>:<footer className="m-row">
      {saved?<small role="status">{w.teamRemembered}</small>:<button className="m-outline"
        onClick={()=>edit((r.turns.find(t=>t.role==='editor'||t.role==='reviewer')?.text??'').slice(0,480))}>{w.teamTake}</button>}
      <span className="m-fill"/><button onClick={close}>{w.close}</button>
    </footer>}
  </Dialog>
}
