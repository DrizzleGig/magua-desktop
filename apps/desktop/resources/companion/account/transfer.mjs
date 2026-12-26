// Only ciphertext is cached. Never place a raw book, a password or a live
// ticket in the resumable transfer store. A lost cache is safe to rebuild.
import {digest} from './projection.mjs'
const block=1024*1024
const maxPages=36
function check(ok){
 if(!ok)throw Object.assign(Error('长篇分段传输不完整，已保留本机稿件'),{code:'NOVEL_TRANSFER_INVALID'})
}

function indexed(key,value){
 return new Promise((resolve,reject)=>{
   const open=indexedDB.open('magua-novel-transfers',1)
   open.onblocked=open.onerror=()=>reject(Error('无法打开续传记录'))
   open.onupgradeneeded=()=>open.result.createObjectStore('blocks')
   open.onsuccess=()=>{
     const db=open.result
     try{
       const tx=db.transaction('blocks',value===undefined?'readonly':'readwrite')
       const store=tx.objectStore('blocks')
       const request=value===undefined?store.get(key):value===null?store.delete(key):store.put(value,key)
       tx.oncomplete=()=>{db.close();resolve(request.result)}
       tx.onabort=tx.onerror=()=>{db.close();reject(Error('无法保存续传记录'))}
     }catch(error){db.close();reject(error)}
   }
 })
}

// Production desktop clients pass the private store for the active account.
// A sandbox without IndexedDB can still resume within the current session.
export function transferStore(namespace){
 const memory=new Map()
 return async(slot,value)=>{
   if(typeof indexedDB!=='undefined')return indexed(namespace+':'+slot,value)
   if(value===undefined)return memory.get(slot)
   if(value===null)memory.delete(slot)
   else memory.set(slot,value)
 }
}

async function cached(store,slot,value){
 try{return await store?.(slot,value)}
 catch{
   // A failed optimization is not an upload receipt. The mandatory
   // pre-commit journal is independent and must still succeed.
   return undefined
 }
}

export async function clearTransfer(store){
 await cached(store,'pages',null)
 await cached(store,'up',null)
 await Promise.all(Array.from({length:maxPages},(_,i)=>cached(store,'p'+i,null)))
 await clearSeries(store,192)
}

// Bind the cached randomized envelopes to exactly this projected revision.
// Reusing a previous file after an offline edit must not overwrite that edit.
export async function prepareTransfer(context,hashes,prior,expand,pack){
 const {rev,post,token,seal,unseal,store,origin}=context
 const purpose='novel-transfer-1:'+origin
 const stamp=await digest([hashes,prior?.data??null,expand])
 const priorCache=await cached(store,'up')
 let raw,data,index,tag
 if(priorCache?.proof&&typeof priorCache.raw==='string'){
   try{
     const info=await unseal(purpose,rev,priorCache.proof)
     if(info.stamp===stamp&&info.tag===await digest(priorCache.raw)&&
       info.head===await digest([priorCache.data,priorCache.index])){
       raw=priorCache.raw
       data=priorCache.data
       index=priorCache.index
       tag=info.tag
     }
   }catch{/* Untrusted local cache. Rebuild the upload from saved revisions. */}
 }
 if(!raw){
   const packed=await pack()
   if(!packed.index)return packed
   raw=JSON.stringify(packed.parts)
   if(raw.length<=block)return {...packed,...(expand?{expand:true}:{})}
   data=packed.data
   index=packed.index
   tag=await digest(raw)
   const proof=await seal(purpose,rev,{stamp,tag,head:await digest([data,index])})
   await cached(store,'up',{raw,data,index,proof})
 }
 const count=Math.ceil(raw.length/block)
 check(count<=38)
 const request={action:'novelStage',mode:'novel',base:rev-1,token,tag,count}
 const state=await post(request)
 check(state?.rev===rev-1&&Array.isArray(state.slots)&&state.slots.length<=count&&
   state.slots.every(n=>Number.isInteger(n)&&n>=0&&n<count))
 const have=new Set(state.slots)
 for(let slot=0;slot<count;slot++){
   if(have.has(slot))continue
   const chunk=raw.slice(slot*block,(slot+1)*block)
   const ack=await post({...request,slot,chunk})
   check(ack?.rev===rev-1&&ack.slot===slot)
 }
 return {data,index,tag,count,...(expand?{expand:true}:{})}
}

// A cached page is only a candidate. Check the total, order and every
// authenticated catalog digest before a caller can publish the new shelf.
export async function fetchTransfer(reply,keys,{post,token,store},series){
 const stamp=await digest([reply.rev,reply.data,keys])
 const parts=Object.create(null),wanted=new Set(keys)
 let offset=0,total=0,page=0
 try{
   do{
     check(page<maxPages)
     const number=(series?.count??0)+page
     check(number<192)
     const slot=(series?'r':'p')+number
     const entry=await cached(store,slot)
     const hit=entry?.stamp===stamp
     const part=hit?entry.part:await post({action:'novelRead',mode:'novel',base:reply.rev,token,keys,offset})
     check(part?.rev===reply.rev&&part.offset===offset&&Number.isSafeInteger(part.total)&&
       part.total>offset&&part.total<=maxPages*block&&(!total||total===part.total)&&
       Array.isArray(part.rows)&&part.rows.length<=keys.length)
     total=part.total
     let width=0
     for(const row of part.rows){
       check(Array.isArray(row)&&row.length===2&&wanted.has(row[0])&&typeof row[1]==='string')
       const [key,value]=row
       width+=value.length
       check(width<=block)
       parts[key]=(parts[key]||'')+value
     }
     check(width===Math.min(block,total-offset))
     if(!hit)await cached(store,slot,{stamp,part})
     offset+=width
     page++
   }while(offset<total)
   for(const key of keys)check(typeof parts[key]==='string'&&await digest(parts[key])===key)
   // A fully cached retry must still prove the remote revision is current.
   if(series){
     series.count+=page
     return parts
   }
   await confirm(reply,post,token)
 }catch(error){
   if(error?.code==='NOVEL_TRANSFER_INVALID')await clearTransfer(store)
   throw error
 }
 await Promise.all(Array.from({length:page},(_,i)=>cached(store,'p'+i,null)))
 return parts
}

async function confirm(reply,post,token){
 const state=await post({action:'syncNovel',mode:'novel',base:reply.rev,token})
 check(state?.rev===reply.rev&&!state.data)
}

async function clearSeries(store,count){
 // Keep IndexedDB connection and file pressure bounded on mobile and desktop.
 for(let start=0;start<count;start+=8){
   await Promise.all(Array.from({length:Math.min(8,count-start)},(_,i)=>cached(store,'r'+(start+i),null)))
 }
}

export async function finishSeries(reply,{post,token,store},series){
 await confirm(reply,post,token)
 await clearSeries(store,series.count)
}

// Retain only a sealed map of completed chapter references and, if necessary,
// the single large chapter currently being uploaded. Never cache plaintext.
export async function chapterWriter(context,hashes,previousIdentity){
 const {rev,seal,unseal,store,origin,post,token}=context
 const purpose='novel-batches-1:'+origin
 const stamp=await digest(hashes)
 const saved=await cached(store,'pages')
 const completed=new Map()
 if(typeof saved==='string'){
   let proof
   try{proof=await unseal(purpose,rev,saved)}catch{/* Rebuild a missing or invalid checkpoint. */}
   // A pre-upgrade checkpoint can only be resumed on its exact original
   // input. Newly sealed batches use the position-independent identity.
   if(Array.isArray(proof?.refs)&&(proof.stamp===stamp||
       previousIdentity&&proof.stamp===await digest(previousIdentity()))){
     const state=await post({action:'novelHave',mode:'novel',token,base:rev-1})
     check(state?.rev===rev-1&&Array.isArray(state.keys)&&state.keys.length<=16384)
     const have=new Set(state.keys)
     for(const [id,ref] of proof.refs)if(have.has(ref.key))completed.set(id,ref)
   }
 }
 let batch=[],width=0
 async function flush(){
   if(!batch.length)return
   const parts=batch.map(({ref,cipher})=>[ref.key,cipher])
   const body={action:'novelPut',mode:'novel',token,base:rev-1}
   if(width>block){
     check(batch.length===1)
     const {ref}=batch[0]
     // Reuse the exact randomized envelope, even after process death.
     const packet=await prepareTransfer({...context,origin:purpose},[stamp,ref.id],null,false,
       async()=>({parts,index:'chapter',data:ref.key}))
     ref.key=packet.data
     if(packet.tag){body.tag=packet.tag;body.count=packet.count}
     else body.parts=parts
   }else body.parts=parts
   // Keep the proposed keys before sending. Only a matching receipt from
   // novelHave can make a proposed reference reusable after a restart.
   const refs=[...completed,...batch.map(({ref})=>[ref.id,ref])]
   await cached(store,'pages',await seal(purpose,rev,{stamp,refs}))
   const result=await post(body)
   check(result?.rev===rev-1)
   for(const {ref} of batch)completed.set(ref.id,ref)
   batch=[]
   width=0
 }
 return {
   prior:id=>completed.get(id),
   async add(ref,cipher){
     const n=cipher.length+64
     if(width+n>block)await flush()
     batch.push({ref,cipher})
     width+=n
     if(width>=block)await flush()
   },
   flush
 }
}
