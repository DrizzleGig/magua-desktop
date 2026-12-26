// The service sees opaque ciphertext handles only. Titles, chapter IDs,
// locators and plaintext fingerprints all live inside the sealed index.
import {bytes,digest} from './projection.mjs'

const limit=8*1024*1024
const slot=(book,id)=>'novel-chapter-1:'+book+':'+id
const catalog='novel-index-1'
const idPattern=/^[a-f0-9]{32}$/
const hashPattern=/^[A-Za-z0-9+/]{43}=$/

function requireValue(ok){
 if(!ok)throw Object.assign(Error('章节同步校验失败，已保留本机稿件'),{code:'NOVEL_PART_INVALID'})
}
export function checkNovelSize(value){
 if(bytes(JSON.stringify(value)).length>limit)
   throw Object.assign(Error('书架超过大小限制，已保留本机稿件'),{code:'NOVEL_SHELF_LIMIT'})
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
     refs.add(unit.key)
     hashes[unit.id]=unit.hash
     requireValue(refs.size<=8192)
   }
 }
 requireValue(await signature(index.books,hashes)===info.signature)
 return index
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
 if(before?.signature===stamp){
   withPosition(local.books,view)
   const data=await seal(head,rev,{...view,since:before.since,catalog:before.catalog})
   return {data,parts:[]}
 }
 const previous=before?byId((await readIndex(prior,before,context)).books):new Map()
 const ids=new Set(),books=[],parts=[]
 for(const book of local.books){
   addId(ids,book.id)
   requireValue(typeof book.title==='string'&&book.units.some(u=>u.id===book.current))
   const units=[]
   for(const unit of book.units){
     addId(ids,unit.id)
     requireValue(parts.length<8192&&[unit.name,unit.text,unit.notes].every(x=>typeof x==='string')&&
       Number.isSafeInteger(unit.revision)&&unit.revision>0)
     const old=previous.get(unit.id)
     const hash=hashes[unit.id]
     if(old?.book===book.id&&old.unit.hash===hash){
       units.push(old.unit)
       parts.push([old.unit.key])
     }else{
       const cipher=await seal(slot(book.id,unit.id),rev,unit)
       const key=await digest(cipher)
       units.push({id:unit.id,hash,rev,key})
       parts.push([key,cipher])
     }
     if(old)requireValue(old.book===book.id)
     previous.delete(unit.id)
   }
   books.push({id:book.id,title:book.title,units})
 }
 // A failed library scan must not remove cloud chapters.
 requireValue(!previous.size)
 const index=await seal(catalog,rev,{mode:'novel',books})
 const data=await seal(head,rev,{...view,since:rev,catalog:await digest(index)})
 return {data,index,parts}
}

/**
 * Reassemble a single authenticated revision, reusing exact local matches.
 * @param reply - Current sealed catalog.
 * @param local - Local allowlisted novel projection.
 * @param hashes - Fingerprints of the local projection.
 * @param transport - Authenticated account channel.
 * @returns A complete projection. No partially decrypted data is published.
 */
export async function unpackChapters(reply,local,hashes,{post,token,unseal}){
 const info=await readHead(reply,unseal)
 if(await signature(local.books,hashes)===info.signature){
   const same=withPosition(local.books,info)
   checkNovelSize(same)
   return same
 }
 const index=await readIndex(reply,info,{post,token,unseal})
 const candidates=byId(local.books)
 const missing=[]
 for(const b of index.books)for(const u of b.units){
   if(candidates.get(u.id)?.book!==b.id||hashes[u.id]!==u.hash)missing.push(u.key)
 }
 let parts=Object.create(null)
 if(missing.length){
   const result=await post({action:'novelParts',mode:'novel',base:reply.rev,token,keys:missing})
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
       const cipher=parts[ref.key]
       requireValue(typeof cipher==='string'&&await digest(cipher)===ref.key)
       unit=await unseal(slot(book.id,ref.id),ref.rev,cipher)
       requireValue(unit?.id===ref.id&&await digest(unit)===ref.hash)
     }
     units.push(unit)
   }
   books.push({id:book.id,title:book.title,units})
 }
 const shelf=withPosition(books,info)
 checkNovelSize(shelf)
 return shelf
}
