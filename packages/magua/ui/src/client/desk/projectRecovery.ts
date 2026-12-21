/** Only text of existing project files can be recovered. Never restore authority or test state. */
import type { CreativeProjectInput as Project } from '@magua/api-novel/types'

interface Change { path:string; before:string; after:string }
export interface ProjectHold { name:string; version:string; kind:string; at:string; changes:Change[] }
let connection:Promise<IDBDatabase>|undefined
function openJournal(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('magua-project-recovery',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('files')
    request.onerror=()=>{connection=undefined;reject(request.error)}
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>{connection=undefined;db.close()}
      db.onclose=()=>{connection=undefined}
      resolve(db)
    }
  })
  return connection
}
async function transaction(p:Project,change:(v:ProjectHold|undefined)=>ProjectHold|undefined){
  const db=await openJournal()
  return new Promise<ProjectHold|undefined>((resolve,reject)=>{
    const tx=db.transaction('files','readwrite',{durability:'strict'})
    const table=tx.objectStore('files')
    const get=table.get(p.manifest.name)
    let result:ProjectHold|undefined
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(tx.error??Error('Recovery aborted'))
    get.onsuccess=()=>{
      try{
        const found=read(p,get.result)
        result=change(found)
        if(found===result)return
        if(result)table.put(result,p.manifest.name)
        else table.delete(p.manifest.name)
      }catch{tx.abort()}
    }
  })
}

const paths=(p:Project)=>[...p.manifest.files,...p.manifest.samples]
const body=(p:Project,k:string)=>(k.startsWith('samples/')?p.samples:p.files)[k]

function read(p:Project,data:unknown):ProjectHold|undefined {
  if(data===undefined)return
  const v=data as ProjectHold
  if(!v||v.name!==p.manifest.name||typeof v.at!=='string'||typeof v.kind!=='string'||typeof v.version!=='string'
    ||!Array.isArray(v.changes)||!v.changes.length||v.changes.length>64
    ||v.changes.some(c=>!c||typeof c.path!=='string'||typeof c.before!=='string'||typeof c.after!=='string')
    ||new Set(v.changes.map(c=>c.path)).size!==v.changes.length)throw Error('Invalid project recovery')
  return v
}

/** @param p - authoritative saved project. @returns Pending review, omitting already committed text. */
export function projectHold(p:Project) {
  return transaction(p,v=>{
    if(v&&v.kind===p.manifest.kind&&v.changes.every(c=>paths(p).includes(c.path)&&body(p,c.path)===c.after))return
    return v
  })
}

/** @param p - active project. @param hold - the exact displayed recovery entry.
 * @returns Completion of the conditional deletion. */
export function forgetHold(p:Project,hold:ProjectHold){
  return transaction(p,current=>{
    if(JSON.stringify(current)!==JSON.stringify(hold))throw Error('Project recovery changed')
    return undefined
  })
}

/** @param p - base of the open editor. @param hold - displayed file changes.
 * @returns A detached edit only when each file still matches the persisted baseline. */
export function recoverProject(p:Project,hold:ProjectHold):Project|undefined {
  if(hold.name!==p.manifest.name||hold.kind!==p.manifest.kind||hold.version!==p.manifest.version||
    hold.changes.some(c=>!paths(p).includes(c.path)||body(p,c.path)!==c.before))return
  const copy={...p,files:{...p.files},samples:{...p.samples}}
  for(const c of hold.changes){
    const group=c.path.startsWith('samples/')?copy.samples:copy.files
    group[c.path]=c.after
  }
  return copy
}

/** @param base - saved copy. @param work - live editor. @param previous - last successful write from this editor.
 * @returns Marker to prevent another editor's unsaved text from being replaced. */
export function protectProject(base:Project,work:Project,previous?:ProjectHold) {
  const changes:Change[]=[]
  for(const path of paths(base)){
    const before=body(base,path),after=body(work,path)
    if(before!==undefined&&after!==undefined&&before!==after)changes.push({path,before,after})
  }
  return transaction(base,current=>{
    if(JSON.stringify(current)!==JSON.stringify(previous))throw Error('Project recovery changed')
    if(!changes.length)return
    return {name:base.manifest.name,version:base.manifest.version,kind:base.manifest.kind,at:new Date().toISOString(),changes}
  })
}
