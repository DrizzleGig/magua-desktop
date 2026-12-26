// The service sees opaque ciphertext handles only. Titles, chapter IDs,
// locators and plaintext fingerprints all live inside the sealed index.
import {chapterWriter,fetchTransfer,finishSeries} from './transfer.mjs'
import {bytes,digest} from './projection.mjs'

const limit=8*1024*1024
const slot=(book,id)=>'novel-chapter-1:'+book+':'+id
const catalog='novel-index-1'
const idPattern=/^[a-f0-9]{32}$/
const hashPattern=/^[A-Za-z0-9+/]{43}=$/

function requireValue(ok){
 if(!ok)throw Object.assign(Error('章节同步校验失败，已保留本机稿件'),{code:'NOVEL_PART_INVALID'})
}
export function checkNovelSize(value,large=false,pages=false,reuse,usage){
 const header={...value,books:value.books.map(book=>({...book,units:[]}))}
 let size=bytes(JSON.stringify(header)).length
 let storage=0
 for(const book of value.books){
   size+=Math.max(0,book.units.length-1)
   for(const unit of book.units){
     const n=unit.text===null?reuse?.[unit.id]?.bytes:bytes(JSON.stringify(unit)).length
     requireValue(Number.isSafeInteger(n)&&n>0)
     size+=n
     storage+=4*Math.ceil((n+28)/3)
     if(pages&&(n>3*limit||storage>128*1024*1024))
       throw Object.assign(Error('单章或账号存储超过限制，已保留本机稿件'),{code:'NOVEL_SHELF_LIMIT'})
   }
 }
 if(usage)usage.bytes=size
 if(pages&&size>3*limit)return 'paged'
 if(size>(large?3*limit:limit))
   throw Object.assign(Error('书架超过大小限制，已保留本机稿件'),{code:'NOVEL_SHELF_LIMIT'})
 return size>limit
}
function addId(ids,id){
 requireValue(typeof id==='string'&&idPattern.test(id)&&!ids.has(id))
 ids.add(id)
}

const head='novel-position-1'
const signature=(books,hashes)=>digest(books.map(b=>[b.id,b.title,b.units.map(u=>[u.id,hashes[u.id]])]))

async function readHead(reply,unseal){
 requireValue(reply.novelSync===2&&typeof reply.data==='string'&&reply.data.length<=3000000)
 const info=await unseal(head,reply.rev,reply.data)
 requireValue(info?.mode==='novel'&&hashPattern.test(info.signature)&&hashPattern.test(info.catalog))
 requireValue(Number.isSafeInteger(info.since)&&info.since>0&&info.since<=reply.rev)
 requireValue(Array.isArray(info.current)&&info.current.length<=8192)
 return info
}
// A position-only update reseals the head but reuses the very same encrypted
// catalog. Never infer authorship from a matching title, prefix or revision.
export async function retainsUpload(reply,unseal,since,catalogs){
 if(!catalogs.length||reply.novelSync!==2||reply.rev<=since)return false
 const head=await readHead(reply,unseal)
 return head.since===since&&catalogs.includes(head.catalog)
}
function withPosition(books,info){
 requireValue(info.current.length===books.length)
 const resumed=books.map((book,i)=>{
   const current=info.current[i]
   requireValue(book.units.some(u=>u.id===current))
   return {...book,current}
 })
 return {mode:'novel',books:resumed,resume:info.resume}
}
async function readIndex(reply,info,{post,token,unseal}){
 let cipher=reply.index
 if(!cipher){
   // A base that already has the catalog gets only the new position. Fetch
   // the older sealed catalog if local edits require a three-way merge.
   const full=await post({action:'syncNovel',mode:'novel',base:0,token})
   requireValue(full.rev===reply.rev&&full.data===reply.data)
   cipher=full.index
 }
 requireValue(typeof cipher==='string'&&cipher.length<=3000000&&await digest(cipher)===info.catalog)
 const index=await unseal(catalog,info.since,cipher)
 requireValue(index?.mode==='novel'&&Array.isArray(index.books))
 const ids=new Set(),refs=new Set(),hashes=Object.create(null)
 for(const book of index.books){
   addId(ids,book?.id)
   requireValue(typeof book.title==='string'&&Array.isArray(book.units)&&book.units.length)
   for(const unit of book.units){
     addId(ids,unit?.id)
     requireValue(typeof unit.key==='string'&&hashPattern.test(unit.key)&&!refs.has(unit.key))
     requireValue(Number.isSafeInteger(unit.rev)&&unit.rev>=1&&unit.rev<=info.since)
     requireValue(typeof unit.hash==='string'&&hashPattern.test(unit.hash))
     if(unit.spans!==undefined){
       requireValue(reply.paged===1&&Array.isArray(unit.spans)&&unit.spans.length>0&&unit.spans.length<=1024)
       let length=0
       for(const part of unit.spans){
         requireValue(typeof part?.hash==='string'&&hashPattern.test(part.hash)&&
           typeof part.key==='string'&&hashPattern.test(part.key)&&!refs.has(part.key)&&part.key!==unit.key&&
           Number.isSafeInteger(part.rev)&&part.rev>=1&&part.rev<=unit.rev&&
           Number.isSafeInteger(part.length)&&part.length>=1&&part.length<=131073&&
           Number.isSafeInteger(part.size)&&part.size>0&&part.size<=2*1024*1024)
         length+=part.length
         refs.add(part.key)
       }
       requireValue(length<=3*limit)
     }
     refs.add(unit.key)
     hashes[unit.id]=unit.hash
     requireValue(refs.size<=8192)
   }
 }
 requireValue(await signature(index.books,hashes)===info.signature)
 return index
}

// A small insertion must not shift every later boundary. Reuse matching
// spans from both ends and split only the middle. Every version stands alone.
async function splitText(text,prior,hashOf){
 const width=131072
 const left=[],right=[]
 let start=0,end=text.length
 const match=async(ref,at)=>{
   const value=text.slice(at,at+ref.length)
   if(await hashOf(value)!==ref.hash)return
   return {hash:ref.hash,length:ref.length,value}
 }
 if(prior&&prior.length<1024){
   let i=0,j=prior.length
   while(i<j&&prior[i].length<=end-start){
     const item=await match(prior[i],start)
     if(!item)break
     left.push(item)
     start+=item.length
     i++
   }
   while(j>i&&prior[j-1].length<=end-start){
     const item=await match(prior[j-1],end-prior[j-1].length)
     if(!item)break
     right.push(item)
     end-=item.length
     j--
   }
 }
 // Absorb a short tail so appending one character doesn't create a new file per key.
 if(start<end&&left.length&&left.at(-1).length<width/2)start-=left.pop().length
 if(start<end&&right.length&&right.at(-1).length<width/2)end+=right.pop().length
 while(start<end){
   let next=Math.min(start+width,end)
   if(next<end&&/[\ud800-\udbff]/.test(text[next-1]))next++
   const value=text.slice(start,next)
   left.push({value,length:value.length,hash:await hashOf(value)})
   start=next
 }
 return left.concat(right.reverse())
}

// Keys on the wire identify randomized ciphertext. Only the authenticated
// catalog contains the source hashes, lengths, order and original revisions.
const blockSlot=(book,id)=>slot(book,id)+':piece'
const payloads=ref=>[ref,...(ref.spans??[])]
async function sealSpans(book,unit,old,writer,{seal,rev}){
 const pieces=await splitText(unit.text,old,digest)
 const available=new Map()
 for(const ref of old??[]){
   if(!available.has(ref.hash))available.set(ref.hash,[])
   available.get(ref.hash).push(ref)
 }
 const result=[]
 for(const [i,{hash,length,value}] of pieces.entries()){
   const match=available.get(hash)?.pop()
   if(match){requireValue(match.length===length);result.push(match);continue}
   const id=unit.id+':'+i
   let ref=writer.prior(id)
   if(ref){
     requireValue(ref.hash===hash&&ref.length===length&&ref.rev===rev)
   }else{
     const cipher=await seal(blockSlot(book.id,unit.id),rev,value)
     ref={id,rev,hash,length,size:cipher.length,key:await digest(cipher)}
     await writer.add(ref,cipher)
   }
   // The checkpoint name is local to this attempt. It can change when a
   // later edit moves an existing piece to another position.
   result.push({hash,length,key:ref.key,rev:ref.rev,size:ref.size})
 }
 return result
}

async function reuseSpans(ref,local){
 const reused=new Map()
 if(!ref.spans||typeof local!=='string')return reused
 const candidate=await splitText(local,ref.spans,digest)
 const byHash=new Map(candidate.map(p=>[p.hash,p.value]))
 for(const span of ref.spans){
   const value=byHash.get(span.hash)
   if(value?.length===span.length)reused.set(span.key,value)
 }
 return reused
}

function byId(books){
 const found=new Map()
 for(const book of books)for(const unit of book.units)found.set(unit.id,{book:book.id,unit})
 return found
}

/**
 * Reuse only authenticated references from the current server revision.
 * @param local - Allowlisted novel projection.
 * @param hashes - Fingerprints of the in-memory projection.
 * @param prior - Authenticated read at the exact base, if any.
 * @param context - Account-bound encryption functions and next revision.
 * @returns Sealed catalog and changed ciphertexts for a single atomic write.
 */
export async function packChapters(local,hashes,prior,context){
 const {rev,seal,unseal}=context
 let before
 if(rev>1){
   requireValue(prior?.rev===rev-1)
   if(prior.novelSync===1){
     // A partial local library cannot establish the first split catalog.
     const old=byId(context.legacy.books),now=byId(local.books)
     for(const [id,ref] of old)requireValue(now.get(id)?.book===ref.book)
   }else before=await readHead(prior,unseal)
 }
 const stamp=await signature(local.books,hashes)
 const current=local.books.map(b=>b.current)
 const view={mode:'novel',signature:stamp,current,resume:local.resume}
 if(context.pages)view.bytes=context.bytes
 if(before?.signature===stamp){
   withPosition(local.books,view)
   const data=await seal(head,rev,{...view,since:before.since,catalog:before.catalog})
   return {data,parts:[]}
 }
 const previous=before?byId((await readIndex(prior,before,context)).books):new Map()
 const paged=context.paged
 // Bind the checkpoint to the ordered manuscript, including each unit's
 // revision, content, notes and title. A cursor move changes only the head.
 // The writer still checks the account, origin, revision and server keys.
 const legacyIdentity=()=>[...(context.delta?[1]:[]),hashes,local.books.map(b=>[b.id,b.units.map(u=>u.id)])]
 const writer=paged?await chapterWriter(context,context.delta?['pieces-v2',stamp]:legacyIdentity(),
   context.delta?legacyIdentity:undefined):null
 let unitCount=0
 const ids=new Set(),books=[],parts=[]
 for(const book of local.books){
   addId(ids,book.id)
   requireValue(typeof book.title==='string'&&book.units.some(u=>u.id===book.current))
   const units=[]
   for(const unit of book.units){
     addId(ids,unit.id)
     requireValue(++unitCount<=8192&&[unit.name,unit.notes].every(x=>typeof x==='string')&&
       (typeof unit.text==='string'||unit.text===null&&context.reuse?.[unit.id])&&
       Number.isSafeInteger(unit.revision)&&unit.revision>0)
     const old=previous.get(unit.id)
     const hash=hashes[unit.id]
     if(old?.book===book.id&&old.unit.hash===hash){
       units.push(old.unit)
       parts.push([old.unit.key])
     }else{
       // A deferred unit can only reuse its authenticated catalog entry.
       requireValue(typeof unit.text==='string')
       const spans=writer&&context.delta&&unit.text.length>=262144?
         await sealSpans(book,unit,old?.unit.spans,writer,context):null
       let ref=writer?.prior(unit.id)
       if(!ref){
         const cipher=await seal(slot(book.id,unit.id),rev,spans?{...unit,text:null}:unit)
         const key=await digest(cipher)
         ref={id:unit.id,hash,rev,key}
         if(writer){
           ref.size=cipher.length
           await writer.add(ref,cipher)
         }else parts.push([key,cipher])
       }
       requireValue(ref.hash===hash&&ref.rev===rev)
       units.push(spans?{...ref,spans}:ref)
     }
     if(old)requireValue(old.book===book.id)
     previous.delete(unit.id)
   }
   books.push({id:book.id,title:book.title,units})
 }
 // A failed library scan must not remove cloud chapters.
 requireValue(!previous.size)
 if(writer)await writer.flush()
 const index=await seal(catalog,rev,{mode:'novel',books})
 const data=await seal(head,rev,{...view,since:rev,catalog:await digest(index)})
 if(writer){
   const refs=books.flatMap(b=>b.units)
   const parts=refs.flatMap(u=>payloads(u).map(p=>[p.key]))
   if(index.length>3000000||parts.length>8192)
     throw Object.assign(Error('分块目录超过限制，已保留本机稿件'),{code:'NOVEL_SHELF_LIMIT'})
   return {data,index,parts,paged:true,...(refs.some(u=>u.spans)?{pieces:true}:{})}
 }
 return {data,index,parts}
}
// Batches are bounded by the expected size of the referenced ciphertexts.
// Legacy references without a recorded size are requested individually.
async function* download(reply,missing,context){
 const series={count:0}
 let batch=[],size=0
 for(const ref of missing){
   const n=ref.size??reply.sizes?.[ref.key]??36*1024*1024
   requireValue(Number.isSafeInteger(n)&&n>0&&n<=36*1024*1024)
   if(batch.length&&size+n>4*1024*1024){
     yield await fetchTransfer(reply,batch,context,series)
     batch=[]
     size=0
   }
   batch.push(ref.key)
   size+=n
 }
 if(batch.length)yield await fetchTransfer(reply,batch,context,series)
 await finishSeries(reply,context,series)
}

async function decodeUnit(book,ref,take,unseal,reused){
 const cipher=await take(ref)
 requireValue(typeof cipher==='string'&&await digest(cipher)===ref.key)
 const unit=await unseal(slot(book.id,ref.id),ref.rev,cipher)
 if(ref.spans){
   requireValue(unit?.id===ref.id&&unit.text===null)
   const text=[]
   let used=0
   for(const part of ref.spans){
     let value=reused?.get(part.key)
     if(value===undefined){
       const body=await take(part)
       requireValue(typeof body==='string'&&body.length===part.size&&await digest(body)===part.key)
       value=await unseal(blockSlot(book.id,ref.id),part.rev,body)
       requireValue(typeof value==='string'&&value.length===part.length&&await digest(value)===part.hash)
     }
     used+=bytes(value).length
     requireValue(used<=3*limit)
     text.push(value)
   }
   unit.text=text.join('')
 }
 requireValue(unit?.id===ref.id&&await digest(unit)===ref.hash&&
   [unit.text,unit.name,unit.notes].every(x=>typeof x==='string')&&Number.isSafeInteger(unit.revision)&&unit.revision>0)
 return unit
}

// A directory view has no upload receipt and cannot be submitted as a shelf.
// Read a selected chapter only at the revision the author actually opened.
export async function openNovel(context){
 const {post,token,unseal}=context
 const reply=await post({action:'syncNovel',mode:'novel',base:0,token})
 if(!reply.rev)return null
 if(reply.novelSync!==2)throw Error('书架尚未分章，原稿已保留')
 const info=await readHead(reply,unseal)
 const index=await readIndex(reply,info,context)
 const books=withPosition(index.books,info).books
 const lookup=byId(books)
 return {rev:reply.rev,resume:info.resume,books:books.map(({id,title,current,units})=>({
   id,title,current,chapters:units.map(u=>u.id)
 })),async read(bookId,chapterId){
   const found=lookup.get(chapterId)
   requireValue(found?.book===bookId&&found)
   const ref=found.unit
   let parts
   if(reply.large===1)parts=await fetchTransfer(reply,payloads(ref).map(p=>p.key),context)
   else{
     const result=await post({action:'novelParts',mode:'novel',base:reply.rev,token,keys:[ref.key]})
     requireValue(result.rev===reply.rev)
     parts=result.parts
   }
   return decodeUnit({id:bookId},ref,p=>parts[p.key],unseal)
 }}
}


/**
 * Reassemble a single authenticated revision, reusing exact local matches.
 * @param reply - Current sealed catalog.
 * @param local - Local allowlisted novel projection.
 * @param hashes - Fingerprints of the local projection.
 * @param transport - Authenticated account channel.
 * @returns A complete projection. No partially decrypted data is published.
 */
export async function unpackChapters(reply,local,hashes,{post,token,unseal,store,large,pages,reuse,maxBytes}){
 const info=await readHead(reply,unseal)
 if(maxBytes&&info.bytes>maxBytes)
   throw Object.assign(Error('此书架超出设备空间，可按章阅读'),{code:'NOVEL_DEVICE_LIMIT'})
 if(await signature(local.books,hashes)===info.signature){
   const same=withPosition(local.books,info)
   checkNovelSize(same,large,pages,reuse)
   return same
 }
 const index=await readIndex(reply,info,{post,token,unseal})
 if(reuse){
   const cloud=byId(index.books)
   const need=Object.keys(reuse).filter(id=>cloud.get(id)?.unit.hash!==hashes[id]||cloud.get(id)?.book!==reuse[id].book)
   if(need.length)throw Object.assign(Error('章节有更新'),{code:'NOVEL_LOAD',need})
 }
 const candidates=byId(local.books)
 const missing=[],reused=new Map()
 for(const b of index.books)for(const u of b.units){
   const local=candidates.get(u.id)
   if(local?.book===b.id&&hashes[u.id]===u.hash)continue
   const available=await reuseSpans(u,local?.book===b.id?local.unit.text:null)
   if(u.spans)reused.set(u.id,available)
   for(const part of payloads(u))if(!available.has(part.key))missing.push(part)
 }
 let parts=Object.create(null)
 let batches
 if(missing.length&&reply.paged===1){
   requireValue(pages)
   batches=download(reply,missing,{post,token,store})
 }else if(missing.length&&reply.large===1){
   requireValue(large)
   parts=await fetchTransfer(reply,missing.map(u=>u.key),{post,token,store})
 }else if(missing.length){
   const result=await post({action:'novelParts',mode:'novel',base:reply.rev,token,keys:missing.map(u=>u.key)})
   requireValue(result?.rev===reply.rev&&result.parts&&typeof result.parts==='object'&&
     Object.keys(result.parts).length===missing.length)
   parts=result.parts
 }
 const books=[]
 for(const book of index.books){
   const units=[]
   for(const ref of book.units){
     let unit
     if(candidates.get(ref.id)?.book===book.id&&hashes[ref.id]===ref.hash){
       unit=candidates.get(ref.id).unit
     }else{
       const take=async part=>{
         if(batches&&!Object.hasOwn(parts,part.key))parts=(await batches.next()).value
         const cipher=parts?.[part.key]
         requireValue(typeof cipher==='string')
         delete parts[part.key]
         return cipher
       }
       unit=await decodeUnit(book,ref,take,unseal,reused.get(ref.id))
       reused.delete(ref.id)
     }
     units.push(unit)
   }
   books.push({id:book.id,title:book.title,units})
 }
 if(batches)requireValue((await batches.next()).done)
 const shelf=withPosition(books,info)
 checkNovelSize(shelf,large,pages,reuse)
 return shelf
}
