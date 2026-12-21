/** The title list is loaded by the novel workspace, never by the receiving project. */
import { useEffect, useState } from 'react'
import type { Book, ChapterMeta } from '@magua/novel-core/types'
import type { TrialCopy } from '../desktop-workspace.ts'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import { Dialog, Icon, useDesk } from './Foundation.tsx'

/** Select one saved chapter or one whole book and confirm before loading prose. */
export function TrialPicker({books,close}:{books:Book[];close():void}){
  const {api,w}=useDesk()
  const [book,select]=useState(books[0]?.id??'')
  const [chapter,pick]=useState('')
  const [chapters,list]=useState<ChapterMeta[]>([])
  const [all,scope]=useState(false)
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const selected=books.find(b=>b.id===book)
  useEffect(()=>{
    let live=true
    list([]);pick('');scope(false);report('')
    if(book)void api.books.listChapters(book).then(rows=>{
      if(live){list(rows);pick(rows.at(-1)?.id??'')}
    },e=>{if(live)report(String(e))})
    return ()=>{live=false}
  },[book,api])
  const send=async()=>{
    if(busy||!selected||!chapter)return
    wait(true);report('')
    try{
      if(!await runLeaveGuard()){report(w.stop);return}
      const targets=chapters.filter(row=>all||row.id===chapter)
      if(!targets.length||targets.length>2000)throw Error(w.invalidCopy)
      const copy:TrialCopy={title:selected.title,chapters:[]}
      let size=0
      for(const meta of targets){
        const row=await api.books.readChapter(book,meta.id)
        size+=new TextEncoder().encode(row.content).length
        if(size>12*1024*1024||row.bookId!==book||row.id!==meta.id||row.revision!==meta.revision||row.title!==meta.title)throw Error(w.invalidCopy)
        copy.chapters.push({title:row.title,revision:row.revision,text:row.content})
      }
      const latest=await api.books.listChapters(book)
      if((all&&latest.length!==targets.length)||targets.some((r,i)=>{
        const head=all?latest[i]:latest.find(c=>c.id===r.id)
        return head?.id!==r.id||head.revision!==r.revision
      }))throw Error(w.invalidCopy)
      if(!await window.dshDesktopWorkspace?.deliverTrial?.({...copy,confirmed:true}))report(w.blocked)
    }catch(e){report(e instanceof Error?e.message:w.invalidCopy)}
    finally{wait(false)}
  }
  return <Dialog title={w.selectTrial} close={()=>{if(!busy)close()}}>
    <p>{w.scopeHint}</p>
    {!books.length?<small>{w.emptyBook}</small>:<>
      <select aria-label={w.shelf} value={book} disabled={busy} onChange={e=>select(e.target.value)}>
        {books.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}
      </select>
      <div className="m-tags">{[false,true].map(whole=><button key={String(whole)} data-active={all===whole}
        disabled={busy} onClick={()=>scope(whole)}>{whole?w.allBook+' · '+chapters.length:w.onlyOne}</button>)}</div>
      {!all&&<select aria-label={w.chapter} disabled={busy} value={chapter} onChange={e=>pick(e.target.value)}>
        {chapters.map(row=><option key={row.id} value={row.id}>{row.title} · {w.revision} {row.revision}</option>)}
      </select>}
      <button className="m-solid" disabled={busy||!chapter} onClick={()=>void send()}><Icon name="lock"/>{busy?w.wait:w.authorizeTrial}</button>
    </>}
    {error&&<p className="m-error" role="alert">{error}</p>}
  </Dialog>
}
