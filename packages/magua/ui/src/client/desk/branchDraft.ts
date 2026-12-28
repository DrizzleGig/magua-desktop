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

type PageState={page:HeldPage|undefined;full:boolean}
type Owner={current:string|undefined}
interface Pending {
  tail:Promise<unknown>
  full?:{revision:number;createdAt:string;text:string;done:Promise<Held|undefined>}
  page?:{owner:Owner;root:string;createdAt:string;value:HeldPage;done:Promise<PageState>}
}

// Per manuscript in this workspace. Reads and conditional clears are fences.
// Never delay the first write or report a queued edit as durable until its
// strict transaction completes. Other chapters do not wait for this one.
const writes=new Map<string,Pending>()
function order<T>(key:string,action:()=>Promise<T>):{entry:Pending;done:Promise<T>}{
  const before=writes.get(key)
  const done=before?before.tail.then(action,action):action()
  const entry:Pending={tail:done}
  writes.set(key,entry)
  const release=()=>{if(writes.get(key)===entry)writes.delete(key)}
  void done.then(release,release)
  return {entry,done}
}

/** Each published chapter has its own temporary record in the long-form partition. */
export function manuscriptDraft(c:Chapter,edit?:Edit){
  const key=[c.bookId,c.id]
  const id=JSON.stringify(key)
  const pending=writes.get(id)
  const write=(value?:Edit)=>draft('magua-manuscript-recovery',key,c,value)
  if(!pending||!edit||!('put' in edit)||edit.put.length<1_000_000){
    return order(id,()=>write(edit)).done
  }
  const batch=pending.full
  if(batch&&batch.revision===c.revision&&batch.createdAt===c.createdAt){
    batch.text=edit.put
    return batch.done
  }
  const {entry,done}=order<Held|undefined>(id,():Promise<Held|undefined>=>{
    const text:string=entry.full!.text
    delete entry.full
    return write({put:text})
  })
  entry.full={revision:c.revision,createdAt:c.createdAt,text:edit.put,done}
  return done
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

/** Kept under a separate key, never interpreted as a complete manuscript. */
export interface HeldPage {
  token:string
  revision:number
  index:number
  tag:string
  text:string
}

type Target = Pick<Chapter, 'bookId'|'id'|'createdAt'>

/** A strict transaction serializes page changes and refuses competing tabs.
 * A full-editor recovery always takes precedence over a new page edit. */
export function pageJournal(root:string,c:Target,change?:{prior?:string|undefined;next?:HeldPage},owner?:Owner):Promise<PageState>{
  const id=JSON.stringify([c.bookId,c.id])
  const pending=writes.get(id)
  const next=change?.next
  if(!owner||!change)return order(id,()=>pageTransaction(root,c,change)).done
  const batch=pending?.page
  if(next&&batch&&batch.owner===owner&&batch.root===root&&batch.createdAt===c.createdAt&&
      batch.value.index===next.index&&batch.value.revision===next.revision&&batch.value.tag===next.tag){
    batch.value=next
    return batch.done
  }
  const save=async(value:HeldPage|undefined)=>{
    const result=await pageTransaction(root,c,{prior:owner.current,...(value?{next:value}:{})},true)
    owner.current=result.page?.token
    return result
  }
  if(!pending||!next)return order(id,()=>save(next)).done
  const {entry,done}=order<PageState>(id,():Promise<PageState>=>{
    const value:HeldPage=entry.page!.value
    delete entry.page
    return save(value)
  })
  entry.page={owner,root,createdAt:c.createdAt,value:next,done}
  return done
}

async function pageTransaction(root:string,c:Target,change?:{prior?:string|undefined;next?:HeldPage},reuse=false){
  const db=await journal('magua-manuscript-recovery')
  const key=[c.bookId,c.id,'page',root,c.createdAt]
  return new Promise<{page:HeldPage|undefined;full:boolean}>((resolve,reject)=>{
    const tx=db.transaction('drafts',change?'readwrite':'readonly',{durability:'strict'})
    const store=tx.objectStore('drafts')
    const full=store.getKey([c.bookId,c.id])
    const get=store.get(key)
    let page:HeldPage|undefined
    tx.onabort=()=>reject(tx.error??Error('Page recovery changed'))
    tx.oncomplete=()=>resolve({page,full:full.result!==undefined})
    get.onsuccess=()=>{
      page=get.result as HeldPage|undefined
      if(page!==undefined&&(!page||typeof page.token!=='string'||typeof page.tag!=='string'||
          typeof page.text!=='string'||!Number.isSafeInteger(page.index)||!Number.isSafeInteger(page.revision))){
        tx.abort()
        return
      }
      if(!change)return
      if(change.prior!==page?.token || (change.next && full.result!==undefined)){
        tx.abort()
        return
      }
      // A save after typing often confirms the exact page that is already
      // durable. Validate ownership and full-draft precedence in this same
      // transaction, then return the original token for the conditional clear.
      const next=change.next
      if(reuse&&page&&next&&page.index===next.index&&page.revision===next.revision&&
          page.tag===next.tag&&page.text===next.text)return
      page=next
      if(page)store.put(page,key)
      else store.delete(key)
    }
  })
}
