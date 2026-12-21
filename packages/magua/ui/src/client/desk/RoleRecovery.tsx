/** Mirror changed role keys in strict IDB transactions until a subsequent launch confirms them. */
import {useEffect,useState,type ReactNode} from 'react'
import {Dialog,download,useDesk} from './Foundation.tsx'
import {addLeaveGuard} from '../workspace/leave-guard.ts'

type Entry={key:string;value:string;at:number}
const allowed=(key:string)=>/^magua\.(characters$|roleplay\.(characterMessages|characterBranches|relationshipNotes)$|author\.(scene\.|who$))/.test(key)
let connection:Promise<IDBDatabase>|undefined
function journal(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('magua-scene-recovery',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('changes',{keyPath:'key'})
    req.onsuccess=()=>{
      const db=req.result
      db.onversionchange=()=>{connection=undefined;db.close()}
      db.onclose=()=>{connection=undefined}
      resolve(db)
    }
    req.onerror=()=>{connection=undefined;reject(req.error)}
  })
  return connection
}
async function transaction(action:'read'|'clear'|Entry[]){
  const db=await journal()
  return new Promise<Entry[]>((resolve,reject)=>{
    const tx=db.transaction('changes','readwrite',{durability:'strict'})
    const store=tx.objectStore('changes')
    let rows:Entry[]=[]
    tx.oncomplete=()=>resolve(rows)
    tx.onabort=()=>reject(tx.error??Error('Scene journal aborted'))
    if(action==='clear'){store.clear();return}
    if(action==='read'){
      const request=store.getAll()
      request.onsuccess=()=>{rows=request.result}
      return
    }
    for(const row of action)store.put(row)
  })
}

let queued=new Map<string,Entry>()
let pending=Promise.resolve()
let failed=false
export const sceneStorage={
  getItem:(key:string)=>localStorage.getItem(key),
  setItem(key:string,value:string){
    if(!allowed(key))throw Error('Unexpected role storage key')
    localStorage.setItem(key,value)
    if(!queued.size)queueMicrotask(()=>{
      const batch=Array.from(queued.values())
      queued=new Map()
      pending=pending.then(async()=>{await transaction(batch)}).catch(()=>{
        failed=true
        window.dispatchEvent(new Event('magua:scene-storage-error'))
      })
    })
    queued.set(key,{key,value,at:Date.now()})
  },
}

export function RoleRecovery({children}:{children:ReactNode}){
  const {w,go,page}=useDesk()
  const [rows,show]=useState<Entry[]>()
  const [error,warn]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{
    let live=true
    const fail=()=>{if(live)warn(w.noDraftWrite)}
    const check=async()=>{
      await pending
      const held=await transaction('read')
      if(held.some(r=>!r||typeof r.key!=='string'||!allowed(r.key)||typeof r.value!=='string'||!Number.isSafeInteger(r.at)))throw Error('Invalid scene journal')
      const changes=held.filter(r=>localStorage.getItem(r.key)!==r.value)
      if(live)show(changes)
    }
    void check().catch(()=>{fail();if(live)show([])})
    if(failed)fail()
    const remove=addLeaveGuard(async()=>{await Promise.resolve();await pending;return true})
    window.addEventListener('magua:scene-storage-error',fail)
    return ()=>{live=false;remove();window.removeEventListener('magua:scene-storage-error',fail)}
  },[])
  if(!rows)return <div className="m-busy">{w.loading}</div>
  if(!rows.length)return <>{children}{error&&<div role="alert" className="m-toast">{error}</div>}</>
  if(page!=='room')return null
  const compare=rows.map(row=>({...row,before:localStorage.getItem(row.key)}))
  const decide=async(restore:boolean)=>{
    if(busy||(!restore&&!window.confirm(w.holdDiscard)))return
    wait(true)
    try{
      if(restore){
        const result=await window.dshDesktopWorkspace?.snapshot?.('save')
        if(!result?.rows?.length||result.error||compare.some(c=>c.before!==localStorage.getItem(c.key)))throw Error('Snapshot failed')
        try{
          for(const row of compare)localStorage.setItem(row.key,row.value)
        }catch(e){
          for(const row of compare)localStorage.removeItem(row.key)
          for(const row of compare)if(row.before!==null)localStorage.setItem(row.key,row.before)
          throw e
        }
      }else await transaction('clear')
      show([]);warn('')
    }catch{warn(w.snapshotFailed)}
    finally{wait(false)}
  }
  const later=()=>{if(!busy)go('home')}
  return <><button className="m-outline" onClick={later}>{w.roleRecoverLater}</button>
    <Dialog title={w.roleRecovery} close={later}>
      <p>{w.roleRecoverHint}</p>
      <small>{rows.length} {w.roleChanges} · {new Date(Math.max(...rows.map(r=>r.at))).toLocaleString()}</small>
      {error&&<small className="m-error">{error}</small>}
      <button className="m-outline" onClick={()=>download('Magua-scenes.json',JSON.stringify(compare,null,2))}>{w.roleExport}</button>
      <div className="m-row"><button disabled={busy} onClick={()=>void decide(false)}>{w.roleKeep}</button>
        <span className="m-fill"/><button className="m-solid" disabled={busy} onClick={()=>void decide(true)}>{w.roleRecoverNow}</button></div>
    </Dialog>
  </>
}
