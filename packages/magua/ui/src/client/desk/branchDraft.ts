/** Separate recovery journal in the current workspace partition. Never writes to a book. */
import type { Chapter, FanficBranch } from '@magua/novel-core/types'

export interface Held {text:string; revision:number; createdAt:string}
const connections=new Map<string,Promise<IDBDatabase>>()
function journal(name:string){
  let connection=connections.get(name)
  if(!connection){
    connection=new Promise<IDBDatabase>((resolve,reject)=>{
      const open=indexedDB.open(name,1)
      open.onupgradeneeded=()=>open.result.createObjectStore('drafts')
      open.onerror=()=>{connections.delete(name);reject(open.error)}
      open.onsuccess=()=>{
        const db=open.result
        db.onversionchange=()=>{connections.delete(name);db.close()}
        db.onclose=()=>{connections.delete(name)}
        resolve(db)
      }
    })
    connections.set(name,connection)
  }
  return connection
}
type Edit={put:string}|{clear:Held}

/** Serialize each key through IDB transactions. A late save cannot erase a later edit. */
export async function branchDraft(b:FanficBranch,c:Chapter,edit?:Edit){
  return draft('magua-fanfic-recovery',[b.bookId,b.id,c.id],c,edit)
}

/** Each published chapter has its own temporary record in the long-form partition. */
export function manuscriptDraft(c:Chapter,edit?:Edit){
  return draft('magua-manuscript-recovery',[c.bookId,c.id],c,edit)
}

async function draft(name:string,key:string[],c:Chapter,edit?:Edit){
  const db=await journal(name)
  return new Promise<Held|undefined>((resolve,reject)=>{
    const tx=db.transaction('drafts','readwrite',{durability:'strict'})
    const drafts=tx.objectStore('drafts')
    let found:Held|undefined
    tx.oncomplete=()=>resolve(found)
    tx.onabort=()=>reject(tx.error??Error('Branch recovery aborted'))
    if(edit&&'put' in edit){
      if(edit.put===c.content && name==='magua-fanfic-recovery')drafts.delete(key)
      else drafts.put({text:edit.put,revision:c.revision,createdAt:c.createdAt},key)
      return
    }
    const get=drafts.get(key)
    get.onsuccess=()=>{
      const v:unknown=get.result
      if(v===undefined)return
      if(!v||typeof v!=='object'||!('text' in v)||typeof v.text!=='string'||
        !('createdAt' in v)||typeof v.createdAt!=='string'||!('revision' in v)||!Number.isSafeInteger(v.revision)){
        tx.abort();return
      }
      const held=v as Held
      if(edit){
        if(held.text!==edit.clear.text||held.revision!==edit.clear.revision||
          held.createdAt!==edit.clear.createdAt){tx.abort();return}
        drafts.delete(key)
      }else if(held.text===c.content&&held.createdAt===c.createdAt)drafts.delete(key)
      else found=held
    }
  })
}
