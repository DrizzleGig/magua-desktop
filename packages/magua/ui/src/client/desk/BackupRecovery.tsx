/** Recovery appends one chapter. A whole library cannot be rebound to another workspace. */
import { useEffect, useRef, useState } from 'react'
import type { BackupInfo, BackupBookInfo, BackupChapterInfo, Book, Chapter } from '@magua/novel-core/types'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import { useDesk } from './Foundation.tsx'

export function BackupRecovery({backups,close}:{backups:BackupInfo[];close():void}){
  const {api,w,open}=useDesk()
  const [backup,pick]=useState('')
  const [index,choose]=useState(0)
  const [ch,select]=useState(0)
  const [targets,offer]=useState<Book[]>([])
  const [to,dest]=useState('')
  const [source,list]=useState<BackupBookInfo[]>([])
  const [chapters,set]=useState<BackupChapterInfo[]>([])
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const [done,created]=useState<Chapter>()
  const pending=useRef(false)
  const book=source.find(b=>b.index===index)
  const item=chapters.find(c=>c.index===ch)
  const target=targets.find(b=>b.id===to)
  const selected=backups.find(b=>b.name===backup)
  useEffect(()=>{
    let live=true
    list([]);set([]);report('')
    if(backup)void Promise.all([api.files.listBackupContents(backup),api.settings.listBooks()]).then(([rows,current])=>{
      if(live){list(rows);offer(current.filter(b=>!b.archived))}
    },e=>{if(live)report(String(e))})
    return ()=>{live=false}
  },[backup])
  useEffect(()=>{
    let live=true
    set([])
    if(backup&&index)void api.files.listBackupChapters(backup,index).then(rows=>{
      if(live)set(rows)
    },e=>{if(live)report(String(e))})
    return ()=>{live=false}
  },[backup,index])
  const restore=async()=>{
    if(!book||!item||!selected||!target||pending.current||done)return
    pending.current=true;wait(true);report('')
    try{
      if(!await runLeaveGuard())throw Error(w.saveFirst)
      const current=(await api.settings.listBackups()).find(b=>b.name===backup)
      const now=(await api.settings.listBooks()).find(b=>b.id===to&&!b.archived)
      if(!current||current.size!==selected.size||current.createdAt!==selected.createdAt||now?.title!==target.title)throw Error(w.newer)
      const result=await api.files.restoreBackupChapter(backup,{bookIndex:index,chapterIndex:ch,bookId:to,
        title:item.title+' · '+w.copyTitle})
      if(result.chapter.bookId!==to)throw Error(w.missingTarget)
      created(result.chapter)
    }catch(e){report(String(e))}
    finally{pending.current=false;wait(false)}
  }
  return <details className="m-package">
    <summary>{w.restoreCopy}</summary>
    <div className="m-stack">
      <small>{w.copyNotice}</small>
      {done?<><b>{w.copyDone} · {done.title}</b>
        <button className="m-solid" onClick={()=>{close();open('novel','task',done.bookId,done.id)}}>{w.copyRead}</button>
      </>:<>
        <select aria-label={w.backup} value={backup} disabled={busy} onChange={e=>{pick(e.target.value);choose(0);select(0);dest('')}}>
          <option value="">{w.backup} · {w.chooseItem}</option>
          {backups.map(b=><option key={b.name} value={b.name}>{b.name}</option>)}
        </select>
        {backup&&<select aria-label={w.copyFrom} disabled={busy} value={index} onChange={e=>{choose(Number(e.target.value));select(0)}}>
          <option value={0}>{w.copyFrom}</option>
          {source.map(b=><option key={b.index} value={b.index}>{b.index} · {b.title} · {b.chapters} {w.chapter}</option>)}
        </select>}
        {book&&<select aria-label={w.chapter} disabled={busy} value={ch} onChange={e=>select(Number(e.target.value))}>
          <option value={0}>{w.chapter}</option>
          {chapters.map(c=><option key={c.index} value={c.index}>{c.index} · {c.title} · {c.wordCount} {w.count}</option>)}
        </select>}
        {item&&<select aria-label={w.copyTo} disabled={busy} value={to} onChange={e=>dest(e.target.value)}>
          <option value="">{w.copyTo}</option>
          {targets.map(b=><option key={b.id} value={b.id}>{b.title} · {b.id.slice(0,8)}</option>)}
        </select>}
        {item&&target&&<><b>{item.title}　→　{target.title} · {target.id.slice(0,8)}</b>
          <button disabled={busy} className="m-solid" onClick={()=>void restore()}>{busy?w.wait:w.copyNow}</button></>}
      </>}
      {error&&<small className="m-error">{error}</small>}
    </div>
  </details>
}
