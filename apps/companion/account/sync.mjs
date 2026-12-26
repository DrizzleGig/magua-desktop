import {checkNovelSize,packChapters,unpackChapters} from './chapters.mjs'
import {recoverFriends} from '../friends/recovery.mjs'
import {digest,fingerprints,project,restore,merge,preserveWithdrawals} from './projection.mjs'

// The injected bridge and the UI may have been built from different source revisions.
// Advertise this locally, independent of the account server's availability response.
export const roleplaySync=2

const differs=(a,b)=>JSON.stringify(a)!==JSON.stringify(b)

// Older receipts have only a room hash. They cannot establish that an
// imported copy still contains every withdrawal in the current revision.
function checkWithdrawals(previous,hashes){
 const keys=Object.keys(previous)
 if(!keys.length)return true
 return keys.some(key=>{
   if(key.endsWith(':forgotten'))return previous[key]!==hashes[key]
   return /^[a-f0-9]{32}$/.test(key)&&!previous[key+':bg']
 })
}

// A receipt identifies one encrypted upload, not an entitlement to replace
// content from a backup. Require a forward chapter revision or a retained
// conversation prefix before treating later local changes as a continuation.
function continues(local,remote,base,hashes,other){
 if(local.mode==='novel'){
   const units=new Map(local.books.flatMap(book=>book.units.map(u=>[u.id,u])))
   for(const book of remote.books)for(const prior of book.units){
     const here=units.get(prior.id)
     if(!here)return false
     if(here.text!==prior.text&&other[prior.id+':text']!==base[prior.id+':text']&&
       (here.revision<=prior.revision||hashes[prior.id+':text']===base[prior.id+':text']))return false
   }
   return true
 }
 const rooms=new Map(local.rooms.map(room=>[room.rid,room.value.messages]))
 return remote.rooms.every(room=>{
   const recent=rooms.get(room.rid)
   return recent&&room.value.messages.every((m,i)=>!differs(m,recent[i]))
 })
}

// The local checkpoint is separate from the account ticket and the wire
// projection. Use a distinct encryption purpose, account, origin, scope and
// revision. An old or unreadable proof grants no authority over a fork.
async function previousTags(journal,purpose,base,unseal){
 const value=await journal.load()
 if(typeof value!=='string'||!value.length||value.length>2048)return []
 try{
   const prior=await unseal(purpose,base.rev+1,value)
   if(prior?.baseline!==await digest(base.hashes)||!Array.isArray(prior.tags)||
     prior.tags.length>5||!prior.tags.every(t=>typeof t==='string'&&/^[a-zA-Z0-9+/]{43}=$/.test(t)))return []
   return prior.tags
 }catch{return []}
}

/** Run one authenticated exchange. The caller persists a merge before retrying. */
export async function syncShelf(db,makeId,{post,token,seal,unseal,attempts=new Map(),journal,origin,chapters=false}){
 const mode=db.mode
 const chat=mode==='roleplay'
 const friends=chat?recoverFriends(db.friends).state:db.friends
 const repaired=friends!==db.friends
 const source=repaired?{...db,friends}:db
 const local=project(source),base=db.online||{rev:0,hashes:{}}
 // Only this signed-in device can identify its own lost acknowledgements.
 // Retain bounded ciphertext digests, never chapters, messages or credentials.
 const split=mode==='novel'&&chapters
 if(split)checkNovelSize(local)
 const hashes=await fingerprints(local)
 const dirty=differs(hashes,base.hashes)
 const purpose='upload-proof-v1:'+mode+':'+origin
 const sent=attempts.get(mode)
 // Clients with native storage use the proof that belongs to the current
 // shelf. A restored or missing record must not inherit an in-memory guess.
 const tags=journal?(dirty?await previousTags(journal,purpose,base,unseal):[]):
   sent?.base===base.rev?[...sent.tags]:[]
 // A distinct action prevents an older server from silently accepting a
 // guarded write under legacy semantics. The vault mode stays unchanged.
 let action=chat?'syncRoleplay':'sync'
 if(split)action='syncNovel'
 const body={action,token,mode,base:base.rev}
 let reply,priorIndex,legacy
 if(split&&dirty){
   // Read the current index before preparing ciphertext. After a lost
   // receipt the server can already be ahead, even on the first upload.
   const probe=await post({...body,inspect:true})
   if(!Number.isSafeInteger(probe.rev)||probe.rev<base.rev)throw Error('版本异常，原稿已保留')
   if(probe.rev===base.rev){
     priorIndex=probe
     if(probe.rev>0&&probe.novelSync===1){
       const previous=await unseal(mode,probe.rev,probe.data)
       legacy=project(restore(db,previous,makeId,false))
       const prior=await fingerprints(legacy)
       if(Object.keys(prior).some(k=>prior[k]!==base.hashes[k]))
         throw Error('旧书架版本与本机记录不符，原稿已保留')
     }
   }else{
     if(!probe.data)throw Error('章节清单缺失，原稿已保留')
     reply=probe
   }
 }
 if(chat&&dirty&&base.rev>0&&checkWithdrawals(base.hashes,hashes)){
   // A local restore can keep the latest revision but lose its withdrawals.
   // Re-read without data. A concurrent edit still goes through normal CAS.
   const prior=await post({action,token,mode,base:0})
   if(!Number.isSafeInteger(prior.rev)||prior.rev<base.rev||!prior.data)throw Error('版本异常，原稿已保留')
   if(prior.rev===base.rev){
     const saved=await unseal(mode,prior.rev,prior.data)
     const previous=project(restore(db,saved,makeId,false))
     if(preserveWithdrawals(local,previous)){
       const next=restore(db,local,makeId)
       const retry=differs(await fingerprints(project(next)),base.hashes)
       return {next,updated:true,conflict:false,retry}
     }
   }else reply=prior
 }
 // If a write may already have committed, probe the original revision first.
 // Repeated outages cannot evict the one digest that proves the lost receipt.
 if(!reply&&!split&&dirty&&tags.length){
   const probe=await post(body)
   if(probe.data)reply=probe
   else if(probe.rev!==base.rev)throw Error('服务返回版本错误')
 }
 if(!reply){
   if(dirty){
     if(split)Object.assign(body,await packChapters(local,hashes,priorIndex,{post,token,seal,unseal,legacy,rev:base.rev+1}))
     else body.data=await seal(mode,base.rev+1,local)
     tags.push(await digest(body.data))
     if(tags.length>5)tags.shift()
     if(journal){
       const checkpoint=await seal(purpose,base.rev+1,{baseline:await digest(base.hashes),tags})
       // Durably save before sending. Keep it until the receipt itself has
       // reached storage, even if the network call returned successfully.
       await journal.save(checkpoint)
     }else attempts.set(mode,{base:base.rev,tags})
   }
   reply=await post(body)
 }
 if(!reply.data){
   if(reply.rev!==base.rev+(dirty?1:0))throw Error('服务返回版本错误')
   if(!dirty)return repaired?{next:source,conflict:false,updated:true}:null
   const next=restore(db,local,makeId)
   next.online={rev:reply.rev,hashes}
   return {next,conflict:false,updated:repaired}
 }
 if(!Number.isSafeInteger(reply.rev)||reply.rev<=base.rev)throw Error('版本异常，原稿已保留')
 const cloud=split&&reply.novelSync===2
   ?await unpackChapters(reply,local,hashes,{post,token,unseal})
   :await unseal(mode,reply.rev,reply.data)
 // Use the validated remote revision before folding conflicts. Hashing
 // the repaired form here would suppress the upload other devices need.
 const remote=project(restore(db,cloud,makeId,false))
 const other=await fingerprints(remote)
 // A response may have been lost after commit. Only the exact ciphertext
 // at the next revision proves this was our write. Any newer remote edit
 // follows the ordinary three-way merge and keeps true conflicts.
 const ours=dirty&&reply.rev===base.rev+1&&tags.length>0&&tags.includes(await digest(reply.data))&&
   continues(local,remote,base.hashes,hashes,other)
 const merged=merge(local,remote,ours?other:base.hashes,hashes,other,makeId)
 const next=restore(db,merged.value,makeId)
 next.online={rev:reply.rev,hashes:other}
 const retry=differs(await fingerprints(project(next)),other)
 return {next,updated:true,conflict:merged.conflict,retry}
}
