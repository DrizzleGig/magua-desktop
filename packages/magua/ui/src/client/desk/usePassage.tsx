/** Discussion, blind comparison and final consent share a single chapter-bound notebook. */
import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { addLeaveGuard } from '../workspace/leave-guard.ts'
import type { BookRoom } from './Manuscript.tsx'
import { SceneTeam, SceneHistory } from './SceneTeam.tsx'
import { Composer, Dialog, Icon, Tool, useDesk } from './Foundation.tsx'
import {
  beginPassage, loadPassage, localReading, ownsPassage, parseTakes, passageKey, withTake,
  type Passage, type PickIndex, type Reader, type SceneRecord,
} from './passage.ts'

type View='discuss'|'blind'|'read'|'decide'
const pair=[0,1] as const
const readers=['he','zhou'] as const

/** @param room - active chapter. @param editor - source of explicit text ranges. @returns Operations and views for one scene. */
export function usePassage(room:BookRoom,editor:RefObject<HTMLTextAreaElement|null>,absolute:(at:number)=>number=at=>at){
  const {s}=room
  const {api,w,fail,model,inherited}=useDesk()
  const c=s.chapter
  const [problem,warn]=useState(false)
  const [v,set]=useState<Passage>()
  const [team,dialog]=useState<SceneRecord['kind']|'history'>()
  const [view,show]=useState<View>('discuss')
  const [active,open]=useState(false)
  const [question,ask]=useState('')
  const [waiting,wait]=useState(false)
  const [error,report]=useState('')
  const [selection,select]=useState<[number,number]>()
  const target=useRef<HTMLElement>(null)
  const pending=useRef(false)
  const mounted=useRef(true)
  const key=c?passageKey(c):''
  useEffect(()=>{
    mounted.current=true
    if(c){
      try {const entry=loadPassage(c);set(entry);ask(entry?.question??'');open(!!entry)}
      catch (_unreadable) {warn(true)}
    }
    return ()=>{mounted.current=false}
  },[key])
  useEffect(()=>addLeaveGuard(async()=>!pending.current),[])
  const capture=()=>{
    const el=editor.current
    select(el&&el.selectionEnd>el.selectionStart?[absolute(el.selectionStart),absolute(el.selectionEnd)]:undefined)
  }
  useEffect(()=>{
    if(active&&view==='read'&&v?.pick!==undefined)target.current?.scrollIntoView({block:'nearest'})
  },[view,active,v?.pick])
  const busy=!!s.busy||waiting
  const clean=!!c&&!s.saveReview&&!s.hasRevision&&c.content===s.content
  const allowed=clean&&!!v&&ownsPassage(v,c)
  const written=v?.status==='written'
  const applied=written&&!!c&&c.revision===v.applied&&c.content===withTake(v)
  const undone=written&&s.revisions.some(r=>r.undoneRevision===v.applied&&r.source==='undo')
  const undo=applied&&clean&&s.undo?.currentRevision===c.revision&&s.undo.canUndoAuthor
    &&s.undo.authorTargetRevision===v.revision
  const store=(next:Passage)=>{
    if(!mounted.current)return
    set(next)
    try{localStorage.setItem(key,JSON.stringify(next));warn(false)}
    catch(_saveFailed){warn(true)}
  }
  const update=(patch:Partial<Passage>)=>{if(v&&!pending.current)store({...v,...patch})}
  const canSample=c?.title.includes('末班渡')&&c.content.includes('一把票剪在剔指甲')&&c.content.includes('露出背后的票价表。')
  const begin=(next:View,force=false)=>{
    if(busy||!c)return
    if(!clean){fail(w.saveExcerpt);return}
    const el=editor.current
    const range=el&&el.selectionStart!==el.selectionEnd?[absolute(el.selectionStart),absolute(el.selectionEnd)] as const:selection
    const a=range?.[0]??null,b=range?.[1]??c.content.length
    const item=beginPassage(c,a,b,false,w)
    if(!item.quote.trim()){fail(w.selectHint);return}
    if(item.quote.length>12000){fail(w.long);return}
    const same=v&&allowed&&v.start===item.start&&v.end===item.end
    if(!same||force){
      if(v?.status==='open'&&!window.confirm(w.willReset))return
      store(item);ask('')
    }
    report('');open(true);show(next);room.edit()
  }
  const choose=(pick:PickIndex)=>{
    if(!v||busy||!allowed)return
    if(pick!==v.pick)update({pick,opinions:{},reviewed:undefined})
  }
  const change=(index:PickIndex,text:string)=>{
    if(!v||!allowed||busy)return
    const drafts:Passage['drafts']=[...v.drafts]
    drafts[index]=text
    update({drafts,ferry:false,...(v.pick===index?{opinions:{},reviewed:undefined}:{})})
  }
  const run=async(fn:()=>Promise<void>)=>{
    if(pending.current||s.busy)return
    pending.current=true;wait(true);report('')
    try{await fn()}catch(e){report(e instanceof Error?e.message:String(e))}
    finally{pending.current=false;wait(false)}
  }
  const body=v?.pick===undefined?v?.quote??'':v.drafts[v.pick]
  const taste=(r:Reader)=>r==='he'?w.tasteA:w.tasteB
  const request=(kind:'ask'|'pair'|Reader)=>{
    if(!v||!allowed||!c||busy)return
    if(kind==='pair'&&!window.confirm(w.againPair))return
    if(!window.confirm(w.sendOnce))return
    const selection=model??inherited
    const reader=kind==='he'||kind==='zhou'
    const q=kind==='pair'?[w.pairRequest,v.insert?w.continued:w.replaced,question].join('\n'):
      kind==='ask'?question||w.sceneQ:[w.readerReason,taste(kind),v.preferences?.[kind]].filter(Boolean).join('\n')
    const last=v.notes.at(-1)
    void run(async()=>{
      const answer=await api.studio.consult({kind:'novel',label:c.title,text:reader?body:v.quote,
        question:q,previous:reader||!last?'':JSON.stringify(last).slice(0,6000),...(selection&&{modelSelection:selection})})
      if(kind==='pair'){
        const drafts=parseTakes(answer)
        if(!drafts){report(w.badPair);return}
        store({...v,drafts,pick:undefined,model:true,ferry:false,opinions:{},reviewed:undefined});show('blind')
      }else if(kind==='ask'){
        store({...v,question:'',notes:[...v.notes,{question:q,answer}].slice(-24)});ask('')
      }else store({...v,reviewed:undefined,opinions:{...v.opinions,[kind]:answer}})
    })
  }
  const completed=(record:SceneRecord)=>{
    if(!v||!mounted.current)return
    const reports=[record,...(v.reports??[])].slice(0,5)
    const text=(role:SceneRecord['turns'][number]['role'])=>record.turns.find(t=>t.role===role)?.text??''
    if(record.kind==='read'){
      if(!text('readerA')||!text('readerB')||!text('reviewer'))throw new Error(w.emptyReply)
      store({...v,reports,opinions:{he:text('readerA'),zhou:text('readerB')},reviewed:record.runId})
      show('read')
    }else{
      if(!text('editor'))throw new Error(w.emptyReply)
      const notes=[...v.notes,{question:record.question,answer:text('editor')}].slice(-24)
      if(record.kind==='pair'){
        if(!text('action')||!text('dialogue'))throw new Error(w.badPair)
        store({...v,reports,notes,question:'',drafts:[text('action'),text('dialogue')],model:true,ferry:false,
          pick:undefined,opinions:{},reviewed:undefined})
        show('blind')
      }else{store({...v,reports,notes,question:''});show('discuss')}
      ask('')
    }
    dialog(undefined);report('')
  }
  const verdict=v?.reports?.find(r=>r.runId===v.reviewed)?.turns.find(t=>t.role==='reviewer')?.text
  const label=(i:PickIndex)=>i===0?w.takeA:w.takeB
  const direction=(i:PickIndex)=>v?.ferry&&!v.model?(i===0?w.firstFerry:w.secondFerry):label(i)
  const cost=(i:PickIndex)=>v?.ferry&&!v.model?(i===0?w.consequenceA:w.consequenceB):v?.drafts[i].slice(0,90)??''
  const record=async(entry:Passage)=>{
    const chosen=entry.status==='written'?entry.pick:undefined
    const note=[chosen===undefined?w.didReject:w.didWrite+' · '+direction(chosen),
      entry.reason,entry.quote.slice(0,72)].filter(Boolean).join('\n')
    try{
      await api.books.recordDecision(entry.book,entry.chapter,chosen===undefined?'rework':'approved',note,
        pair.map(i=>({label:direction(i),cost:cost(i)})),chosen)
      store({...entry,recorded:true})
    }catch(_recordFailed){report(w.recordLater)}
  }
  const finish=(keep:boolean)=>{
    if(!allowed||busy||!c||!v||(!keep&&(v.pick===undefined||!body.trim()||withTake(v)===v.original)))return
    void run(async()=>{
      const result=keep?undefined:await s.commitPassage(c,withTake(v))
      if(result===null){show('discuss');report(w.sceneExpired);return}
      const closed:Passage={...v,status:keep?'kept':'written',applied:result?.revision,recorded:false}
      store(closed);show('discuss')
      await record(closed)
    })
  }
  const status=undone?w.afterUndo:written?w.didWrite:v?.status==='kept'?w.didReject:''
  const revise=()=>show('read')
  const issues=<>{problem&&<p role="alert" className="m-error">{w.unsavedScene}</p>}
    {error&&<p role="alert" className="m-error">{error}</p>}
    {waiting&&<small role="status">{w.wait}</small>}</>
  const read=(compact=false)=><section className="m-readers" data-compact={compact}>
    <h3>{w.readers}</h3>
    {!compact&&allowed&&api.studio.scenes&&<button className="m-outline" disabled={busy||!body.trim()}
      onClick={()=>dialog('read')}>{w.teamReader}</button>}
    {verdict&&<article className="m-verdict"><header>{w.teamReport}</header><p className="m-wrap">{verdict}</p></article>}
    {readers.map(r=>{
      const opinion=localReading(body,r,w,v?.ferry===true)
      return <article key={r}>
        <header><Icon name={r==='he'?'leaf':'chat'} size={17}/>{taste(r)}</header>
        <small>{v?.opinions[r]?w.readByModel:v?.ferry?w.localSample:w.localRead+' · '+w.lineNo.replace('{n}',String(opinion.number))}</small>
        {v?.opinions[r]?<p>{v.opinions[r]}</p>:<>
          <blockquote>{opinion.quote}</blockquote><p>{opinion.reaction}</p>
        </>}
        {!compact&&<details><summary>{w.howRead}</summary>
          <p>{r==='he'?w.replyHe:w.replyZhou}</p>
          <textarea rows={2} maxLength={400} disabled={busy||!allowed} aria-label={taste(r)} placeholder={w.readerExtra}
            value={v?.preferences?.[r]??''} onChange={e=>{
              if(!v)return
              const opinions={...v.opinions};delete opinions[r]
              update({opinions,reviewed:undefined,preferences:{...v.preferences,[r]:e.target.value}})
            }}/>
          <small>{w.readerLocal}</small>
          <button disabled={busy||!allowed||!body.trim()} onClick={()=>request(r)}>{w.modelReader}</button>
        </details>}
      </article>
    })}
  </section>
  const writeButton=<button className="m-solid" disabled={!allowed||!body.trim()||busy||!v||withTake(v)===v.original}
    onClick={()=>show('decide')}><Icon name="side" size={15}/>{w.compareScene}</button>
  const undoButton=undo&&<Tool icon="undo" name={w.undoScene} label disabled={busy} run={()=>s.onUndoAuthor()}/>
  const place= v&&active&&v.pick!==undefined&&v.status==='open'&&
    <section className="m-trial" ref={target}>
      <header className="m-row"><i className="m-mark"/>{w.tryOne} · {label(v.pick)}
        <span className="m-fill"/><button disabled={busy} onClick={()=>open(false)}>{w.keepAside}</button></header>
      <textarea aria-label={w.tryOne} rows={Math.min(11,Math.max(4,body.split('\n').length+1))}
        maxLength={12000} value={body} readOnly={!allowed||busy} onChange={e=>change(v.pick!,e.target.value)}/>
      <footer className="m-row">
        <button disabled={busy} onClick={()=>show('blind')}>{w.compareWays}</button>
        <span className="m-fill"/><Tool icon="people" name={w.reader} label run={revise}/>{writeButton}
      </footer>
    </section>
  const panel=v&&active&&<section className="m-partner m-passages">
    <div className="m-log">
      <div className="m-reading">
        <small>{v.model?w.model:v.ferry?w.localSample:w.localTakes} · {w.revision} {v.revision}</small>
        <h2>{status|| (view==='read'?w.testRead:w.explainScene)}</h2>
        {(view!=='read'||v.pick===undefined)&&<blockquote>{v.quote.length>200?'…'+v.quote.slice(-200):v.quote}</blockquote>}
        {!!v.reports?.length&&<button className="m-list" disabled={busy} onClick={()=>dialog('history')}>
          {w.teamProof} · {v.reports.length}<Icon name="next"/></button>}
        {status?<div className="m-stack">
          {written&&v.pick!==undefined&&<h3>{direction(v.pick)}</h3>}
          <p className="m-wrap">{v.reason}</p>
          {!v.recorded&&<button disabled={busy} onClick={()=>void run(()=>record(v))}>{w.markIntent}</button>}
          <button className="m-list" onClick={()=>room.panel('decision')}>{w.plot}<Icon name="next"/></button>
        </div>:view==='read'&&body.trim()?<>
          <button onClick={()=>show('discuss')}><Icon name="back"/>{w.returnChat}</button>
          {read()}
        </>:<>
          <p>{v.ferry?w.ferryFocus:w.localGuide}</p>
          {v.notes.map((note,i)=><div className="m-turn" key={i}>
            <p>{note.question}</p>{note.answer&&<article className="m-wrap">{note.answer}</article>}
          </div>)}
        </>}
        {!status&&!allowed&&<p role="alert" className="m-error">{w.sceneExpired}</p>}
        <button className="m-list" disabled={busy} onClick={()=>show('blind')}>{w.compareWays}<Icon name="next"/></button>
        {!status&&<>
          {view!=='read'&&<button className="m-list" disabled={!body.trim()} onClick={revise}>{w.reader}<Icon name="next"/></button>}
          {v.pick!==undefined&&<button className="m-list" disabled={busy||!allowed||!body.trim()} onClick={()=>show('decide')}>{w.compareScene}<Icon name="next"/></button>}
        </>}
        {!allowed&&<button className="m-list" disabled={busy||!clean} onClick={()=>begin('discuss',true)}>{w.freshScene}<Icon name="next"/></button>}
      </div>
    </div>
    {issues}
    {allowed&&view!=='read'&&<>
      <div className="m-tags">
        {api.studio.scenes&&<button disabled={busy} data-active onClick={()=>{
          if(question.length>2000){report(w.teamTooLong);return}
          dialog('discuss')
        }}>{w.teamPass}</button>}
        <button disabled={busy} onClick={()=>request('ask')}>{w.askScene}</button>
        <button disabled={busy} onClick={()=>request('pair')}>{w.modelTakes}</button>
      </div>
      <Composer value={question} set={text=>{ask(text);update({question:text})}} hint={w.writingPrompt} busy={busy}
        submit={()=>{if(question.trim()){update({question:'',notes:[...v.notes,{question,answer:''}].slice(-24)});ask('');show('discuss')}}}>
        <small>{w.talkNote}</small>
      </Composer>
    </>}
    <button className="m-switch" disabled={busy} onClick={()=>open(false)}><Icon name="back"/>{w.invite}</button>
  </section>
  const overlay=v&&c&&team==='history'?<SceneHistory scene={v} title={c.title} close={()=>dialog(undefined)}/>:
    v&&team&&team!=='history'?<SceneTeam initial={team} scene={v} question={question} candidate={body}
      pending={value=>{pending.current=value;wait(value)}} complete={completed}
      close={()=>{if(!pending.current)dialog(undefined)}}/>:
    v&&active&&(view==='blind'||view==='decide')&&
    <Dialog title={view==='blind'?w.turnPage:w.compareScene} wide close={()=>{if(!busy)show('discuss')}}>
      {view==='blind'?<>
        <small>{v.model?w.model:v.ferry?w.localSample:w.manualTake} · {v.pick===undefined?w.firstPick:w.draftStatus}</small>
        <div className="m-duo m-takes">
          {pair.map(i=><article key={i} data-chosen={v.pick===i}>
            <h3>{v.pick===undefined?label(i):direction(i)} {v.pick===i&&' · '+w.revealed}</h3>
            <textarea rows={v.pick===undefined?11:7} maxLength={12000} aria-label={label(i)} value={v.drafts[i]} readOnly={!allowed||busy}
              onChange={e=>change(i,e.target.value)} placeholder={i===0?w.differentA:w.differentB}/>
            {v.pick!==undefined&&v.ferry&&!v.model&&<small>{cost(i)}</small>}
            <button disabled={!v.drafts[i].trim()||!allowed||busy} className={i===v.pick?'m-solid':'m-outline'}
              onClick={()=>{choose(i);if(v.pick!==undefined)revise()}}>
              {v.pick===undefined?w.moreOfThis:w.workOn}<Icon name="arrow"/>
            </button>
          </article>)}
        </div>
        {v.pick!==undefined&&body.trim()&&read(true)}
        {!allowed&&<small>{status||w.sceneExpired}</small>}
        <div className="m-tags">
          <button disabled={busy} onClick={()=>show('discuss')}>{w.returnChat}</button>
          <span className="m-fill"/>
          {allowed&&canSample&&!v.ferry&&<button disabled={busy} onClick={()=>{
            if(window.confirm(w.demoChoice))store({...v,ferry:true,model:false,insert:true,drafts:[w.firstDraft,w.secondDraft],pick:undefined,opinions:{},reviewed:undefined})
          }}>{w.demoPair}</button>}
          {allowed&&api.studio.scenes&&<button disabled={busy} onClick={()=>dialog('pair')}>{w.teamDraft}</button>}
          {allowed&&<button disabled={busy} onClick={()=>request('pair')}>{w.modelPair}</button>}
          {allowed&&<button disabled={busy} onClick={()=>finish(true)}>{w.turnDown}</button>}
          {v.pick!==undefined&&allowed&&writeButton}
        </div>
      </>:<>
        <div className="m-tags">
          <button data-active={!v.insert} disabled={busy} onClick={()=>update({insert:false})}>{w.replaced}</button>
          <button data-active={v.insert} disabled={busy} onClick={()=>update({insert:true})}>{w.continued}</button>
          <span className="m-fill"/><small>{direction(v.pick??0)} · {w.revision} {v.revision}</small>
        </div>
        <div className="m-duo m-reviewPair">
          <article><h3>{w.current}</h3><p>{v.quote}</p></article>
          <article><h3>{w.previewScene}</h3><p>{v.insert?v.quote+'\n\n':''}<mark>{body}</mark></p></article>
        </div>
        <textarea rows={2} maxLength={360} placeholder={w.reason} aria-label={w.reason}
          readOnly={!allowed||busy} value={v.reason} onChange={e=>update({reason:e.target.value})}/>
        {!allowed&&<small>{w.sceneExpired}</small>}
        <div className="m-row">
          <button disabled={busy} onClick={revise}>{w.edit}</button><span className="m-fill"/>
          <button disabled={busy||!allowed} onClick={()=>finish(true)}>{w.turnDown}</button>
          <button className="m-solid" disabled={!allowed||busy||!body.trim()||withTake(v)===v.original}
            onClick={()=>finish(false)}><Icon name="pen"/>{w.writeScene}</button>
        </div>
      </>}
      {issues}
    </Dialog>
  return {active:!!v&&active,available:!!v,selection:!!selection,place,panel,overlay,undoButton,begin,capture,busy,
    resume:()=>{open(true);show('discuss')},back:()=>open(false),resetSelection:()=>select(undefined)}
}
