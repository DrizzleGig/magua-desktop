/** Journal edits as they arrive, independently of the normal autosave clock. */
import {useEffect,useRef,useState} from 'react'
import type {Session} from './Manuscript.tsx'
import {manuscriptDraft,type Held} from './branchDraft.ts'
import {Dialog,download,useDesk} from './Foundation.tsx'

// Keep common text visible, highlight the changed span and align both panes there.
function Compare({saved,draft,labels}:{saved:string;draft:string;labels:[string,string]}){
  const panes=useRef<HTMLDivElement>(null)
  let first=0,end=0
  const n=Math.min(saved.length,draft.length)
  while(first<n&&saved[first]===draft[first])first++
  if(first&&/[\uD800-\uDBFF]/.test(saved[first-1]!))first--
  while(end<n-first&&saved[saved.length-end-1]===draft[draft.length-end-1])end++
  if(end&&/[\uDC00-\uDFFF]/.test(saved[saved.length-end]!))end--
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      for(const mark of panes.current?.querySelectorAll('mark')??[]){
        const p=mark.parentElement
        if(p)p.scrollTop+=mark.getBoundingClientRect().top-p.getBoundingClientRect().top-p.clientHeight/3
      }
    })
    return ()=>cancelAnimationFrame(frame)
  },[saved,draft])
  return <div className="m-duo" ref={panes}>
    {[saved,draft].map((s,i)=><article key={i}><small>{labels[i]}</small>
      <p>{s.slice(0,first)}<mark>{s.slice(first,s.length-end)}</mark>{s.slice(s.length-end)}</p>
    </article>)}
  </div>
}

// NovelRoom is keyed by book and chapter. Revision changes are saves, not new sessions.
export function useManuscriptRecovery(s:Session,writing:boolean){
  const {w,page}=useDesk()
  const {chapter,content}=s
  const [checked,ready]=useState(false)
  const [held,hold]=useState<Held>()
  const [visible,show]=useState(true)
  const [pending,wait]=useState(false)
  const [state,mark]=useState<'writing'|'protected'|'failed'>()
  const edit=useRef(0)
  const last=useRef<Held|undefined>(undefined)
  useEffect(()=>{
    if(!chapter)return
    let live=true
    void manuscriptDraft(chapter).then(value=>{
      if(live){hold(value);ready(true)}
    },()=>{if(live){mark('failed');ready(true)}})
    return ()=>{live=false}
  },[chapter?.bookId,chapter?.id])
  useEffect(()=>{
    const record=last.current
    if(!record||!chapter||content!==chapter.content||content!==record.text||s.saveState==='saving')return
    const token=edit.current
    last.current=undefined
    void manuscriptDraft(chapter,{clear:record}).then(()=>{
      if(token===edit.current)mark(undefined)
    },()=>{if(token===edit.current)mark('failed')})
  },[chapter,content,s.saveState])
  const locked=!checked||!!held||pending
  const type=(value:string)=>{
    if(!chapter||locked)return
    s.onEdit(value)
    const token=++edit.current
    last.current={text:value,revision:chapter.revision,createdAt:chapter.createdAt}
    mark('writing')
    void manuscriptDraft(chapter,{put:value}).then(()=>{
      if(token===edit.current)mark('protected')
    },()=>{if(token===edit.current)mark('failed')})
  }
  const matches=held&&chapter&&held.createdAt===chapter.createdAt&&held.revision===chapter.revision&&content===chapter.content
  const decide=async(restore:boolean)=>{
    if(!held||!chapter||pending||s.busy||s.chapterRef.current!==chapter)return
    if(!restore&&!window.confirm(w.holdDiscard))return
    wait(true)
    try{
      if(restore&&(!matches||!held.text.trim()||!await s.commitPassage(chapter,held.text)))return
      await manuscriptDraft(chapter,{clear:held})
      hold(undefined)
    }catch{mark('failed')}
    finally{wait(false)}
  }
  const status=held?<button className="m-outline" onClick={()=>show(true)}>{w.heldCopy}</button>:
    state==='failed'?<small className="m-error" role="alert">{w.noDraftWrite}</small>:
    chapter&&content!==chapter.content&&state?<small>{state==='protected'?w.heldSafe:w.holdSaving}</small>:null
  const dialog=held&&visible&&page==='room'&&writing&&chapter&&<Dialog title={w.holdManuscript} close={()=>{if(!pending)show(false)}} wide>
    <small>{chapter.title} · {!matches?w.holdOld:!held.text.trim()?w.holdEmpty:w.holdHint}</small>
    <Compare saved={chapter.content} draft={held.text}
      labels={[w.disk+' · '+w.revision+' '+chapter.revision,w.heldCopy+' · '+w.revision+' '+held.revision]}/>
    <div className="m-row">
      <button disabled={pending} onClick={()=>void decide(false)}>{w.holdDiscardLabel}</button>
      <button className="m-outline" onClick={()=>download(chapter.title+'-'+w.heldCopy+'.md',held.text)}>{w.export}</button>
      <span className="m-fill"/>
      <button className="m-solid" disabled={!matches||!held.text.trim()||pending||!!s.busy||!!s.saveReview||s.hasRevision} onClick={()=>void decide(true)}>{w.holdRecover}</button>
    </div>
    {(state==='failed'||s.error)&&<small role="alert" className="m-error">{s.error||w.noDraftWrite}</small>}
  </Dialog>
  return {type,locked,status,dialog}
}
