/** Snapshot management stays scoped to the current desktop partition. */
import { useEffect, useRef, useState } from 'react'
import type { SnapshotAction, SnapshotResult } from '../desktop-workspace.ts'
import { useDesk } from './Foundation.tsx'

export function SnapshotPanel() {
  const {api,w}=useDesk()
  const [info,show]=useState<SnapshotResult>({})
  const [busy,wait]=useState(false)
  const lock=useRef(false)
  const [message,report]=useState('')
  const [error,warn]=useState('')
  const [chosen,choose]=useState('')
  const [editing,edit]=useState('')
  const [name,setName]=useState('')
  const scope={novel:w.snapshotNovel,fanfic:w.snapshotFan,roleplay:w.snapshotRole,creative:w.snapshotCreate}
  const send=async(action:SnapshotAction,id?:string,title?:string)=>{
    if(lock.current)return
    lock.current=true
    wait(true);warn('');report('');choose('')
    try{
      const result=await window.dshDesktopWorkspace?.snapshot?.(action,id,title)
      if(!result){warn(w.snapshotOff);return}
      if(result.error){
        warn({mode:w.snapshotOther,exists:w.snapshotExists,invalid:w.snapshotFailed,unavailable:w.snapshotOff,changed:w.snapshotChanging,limit:w.snapshotLimit,space:w.snapshotSpace,busy:w.saveFirst}[result.error])
        return
      }
      if(action==='open'||result.canceled)return
      edit('')
      show(result)
      const messages:Partial<Record<SnapshotAction,string>>={
        save:w.snapshotKept,restore:w.snapshotDone,import:w.snapshotDone,verify:w.snapshotVerified,
        export:w.snapshotMoved,archive:w.snapshotHidden,
      }
      report(messages[action]??'')
    }catch{warn(w.snapshotFailed)}
    finally{lock.current=false;wait(false)}
  }
  useEffect(()=>{void send('list')},[])
  const copies=info.spaces??[]
  const current=info.active
  const label=(id:string)=>{
    if(!id.startsWith('copy-'))return w.primaryWorkspace
    const value=copies.find(s=>s.id===id)?.title
    return value&&!value.startsWith(api.mode+' · ')?value:w.recoveredWorkspace+' · '+id.slice(-4)
  }
  const row=(s:typeof copies[number])=>{
    const copy=s.id.startsWith('copy-')
    const canEdit=copy&&s.id!==current&&!s.archived
    return <div key={s.id}>
      <div className="m-list">
        <span>{label(s.id)}<small>{new Date(s.createdAt).toLocaleString()}{copy&&!label(s.id).endsWith(s.id.slice(-4))?' · '+s.id.slice(-4):''}</small></span>
        {canEdit&&<>
          <button disabled={busy} onClick={()=>{setName(label(s.id));edit(s.id);choose('')}}>{w.snapshotRename}</button>
          <button disabled={busy} onClick={()=>void send('archive',s.id)}>{w.snapshotArchive}</button>
        </>}
        {s.id===current?<small>{w.snapshotCurrent}</small>:s.archived?
          <button className="m-outline" disabled={busy} onClick={()=>void send('unarchive',s.id)}>{w.snapshotUnarchive}</button>
          :!s.ready?<small>{w.snapshotStart}</small>:
          <button className="m-outline" disabled={busy} onClick={()=>void send('open',s.id)}>{copy?w.snapshotOpen:w.snapshotReturn}</button>}
      </div>
      {canEdit&&editing===s.id&&<div className="m-row">
        <input className="m-fill" aria-label={w.snapshotName} value={name} maxLength={48}
          onChange={e=>setName(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter'&&!e.nativeEvent.isComposing&&name.trim()){e.preventDefault();void send('rename',s.id,name.trim())}
          }}/>
        <button disabled={busy} onClick={()=>edit('')}>{w.cancel}</button>
        <button className="m-solid" disabled={busy||!name.trim()} onClick={()=>void send('rename',s.id,name.trim())}>{w.save}</button>
      </div>}
    </div>
  }
  const archived=copies.filter(s=>s.archived)
  return <div className="m-stack m-vault" aria-busy={busy}>
    <div className="m-row">
      <span className="m-fill"><b>{w[api.mode]} · {current&&label(current)}</b><small>{scope[api.mode]}</small></span>
      <button className="m-outline" disabled={busy||!current} onClick={()=>void send('import')}>{w.snapshotImport}</button>
      <button className="m-solid" disabled={busy||!current} onClick={()=>void send('save')}>{w.snapshotSave}</button>
    </div>
    <small>{w.snapshotScope}<br/>{w.snapshotTransfer}</small>
    {busy&&<small role="status">{w.wait}</small>}
    {error&&<p role="alert" className="m-error">{error}</p>}
    {message&&<output>{message}</output>}
    {copies.length>1&&<article>
      <b>{w.snapshotManage}</b>
      {copies.filter(s=>!s.archived).map(row)}
      {!!archived.length&&<details>
        <summary>{w.snapshotArchived} · {archived.length}</summary>
        {archived.map(row)}
      </details>}
    </article>}
    {info.rows?.length===0&&<small>{w.snapshotEmpty}</small>}
    {info.rows?.map(row=><div key={row.id}>
      <div className="m-list">
        <span>{new Date(row.at).toLocaleString()}<small>{Math.ceil(row.size/1024).toLocaleString()} KB · {row.id.slice(14,24)}</small></span>
        <button disabled={busy} onClick={()=>void send('verify',row.id)}>{w.snapshotVerify}</button>
        <button disabled={busy} onClick={()=>void send('export',row.id)}>{w.snapshotExport}</button>
        <button className="m-outline" disabled={busy} onClick={()=>{report('');warn('');edit('');choose(row.id)}}>{w.snapshotCopy}</button>
      </div>
      {chosen===row.id&&<article className="m-stack"><small>{w.snapshotHint}</small>
        <div className="m-row"><button onClick={()=>choose('')}>{w.cancel}</button>
          <button className="m-solid" onClick={()=>void send('restore',row.id)}>{w.snapshotCopy}</button></div>
      </article>}
    </div>)}
  </div>
}
