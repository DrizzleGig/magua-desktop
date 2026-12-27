import {recoverFriends} from '../friends/recovery.mjs'
import {advance,empty} from '../friends/library.mjs'
import {backup,openBackup} from '../friends/backup.mjs'

export const bytes=s=>new TextEncoder().encode(s)
export function encode(a){
 let out=''
 for(let i=0;i<a.length;i+=16384)out+=String.fromCharCode(...a.subarray(i,i+16384))
 return btoa(out)
}
export const digest=async obj=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(JSON.stringify(obj)))))
// Deliberate allowlist. Raw manuscript sources, drafts, candidate replies, keys and local histories stay put.
// The last edit is a locator, never a second copy of the text. A mismatched revision drops it.
function locator(books,mark,reuse){
 if(!mark)return null
 const book=books.find(b=>b.id===mark.book)
 const unit=book?.units.find(u=>u.id===mark.unit)
 const length=unit?.text===null?reuse?.[unit.id]?.length:unit?.text?.length
 if(!unit||unit.revision!==mark.revision||!Number.isSafeInteger(length)||!Number.isSafeInteger(mark.cursor)||mark.cursor<0||mark.cursor>length)return null
 return {book:book.id,unit:unit.id,revision:unit.revision,cursor:mark.cursor}
}
export function project(db){
 if(db.mode==='novel')return {mode:'novel',resume:locator(db.records,db.resume,db.reuse),books:db.records.map(({id,title,current,units})=>({
   id,title,current,units:units.map(({id,name,text,notes,revision})=>({id,name,text,notes,revision}))}))}
 if(db.mode!=='roleplay')throw Error('该空间不参与同步')
 return {mode:'roleplay',...JSON.parse(backup(db.friends||empty()))}
}
export function restore(db,value,makeId,repair=true,reuse){
 if(value.mode!==db.mode||!['roleplay','novel'].includes(value.mode))throw Error('资料空间不符')
 if(db.mode==='novel'){
   const ids=new Set()
   function check(id){if(!/^[a-f0-9]{32}$/.test(id)||ids.has(id))throw Error('章节标识异常');ids.add(id)}
   const records=value.books.map(({id,title,current,units})=>{
     check(id)
     if(typeof title!=='string'||!units.some(u=>u.id===current))throw Error('作品缺少章节')
     const old=db.records.find(b=>b.id===id)
     return {id,title,source:'',current,units:units.map(u=>{
       check(u.id)
       const {name,text,revision,notes}=u
       if(text===null&&reuse?.[u.id]){
         const previous=old?.units.find(t=>t.id===u.id)
         if(previous?.text!==null||previous.name!==name||previous.notes!==notes||previous.revision!==revision)
           throw Error('章节索引已改变，请重新同步')
         return previous
       }
       if(![name,text,notes].every(s=>typeof s==='string')||!Number.isSafeInteger(revision)||revision<1)throw Error('章节内容异常')
       const before=old?.units.find(t=>t.id===u.id)
       const history=before&&before.text!==text?[before.text,...before.history].slice(0,25):before?.history||[]
       return {id:u.id,input:'',proposal:null,messages:[],...before,history,name,text,revision,notes}
     })}
   })
   const resume=locator(records,value.resume,reuse)
   const next={...db,records,resume}
   // Keep this device's own reading scroll on unrelated exchanges. A new
   // writing cursor for the same chapter supersedes its old segment/scroll.
   const local=db.phonePosition,prior=db.resume
   if(local){
     const find=books=>books.find(b=>b.units.some(u=>u.id===local.unit))?.units.find(u=>u.id===local.unit)
     const before=find(db.records),after=find(records)
     const replaced=!before||!after||after.revision!==local.revision||before.text!==after.text
     const moved=resume&&(!prior||['book','unit','revision','cursor'].some(k=>prior[k]!==resume[k]))
     if(resume?.unit===local.unit&&(moved||replaced))
       next.phonePosition={unit:resume.unit,revision:resume.revision,cursor:resume.cursor}
     else if(replaced)delete next.phonePosition
   }
   return next
 }
 const state=openBackup(JSON.stringify(value),makeId,true)
 const old=db.friends||empty()
 state.sources=old.sources
 state.drafts=old.drafts
 for(const [id,r] of Object.entries(state.rooms)){
   if(old.rooms[id])r.evidence=old.rooms[id].evidence||{}
   if(old.people[id]&&state.people[id])state.people[id].art=old.people[id].art
 }
 return {...db,friends:repair?recoverFriends(state).state:state}
}
const profileFields=['name','avatar']
const roomFields=['bg','memo','pins','remark','photo','media','learning','forgotten','card']
export async function fingerprints(val,reuse){
 const entries=[]
 if(val.mode==='novel'){
   if(val.resume)entries.push(['resume',val.resume])
   for(const b of val.books){
     entries.push([b.id,[b.title,b.current]],[b.id+':title',b.title],[b.id+':current',b.current])
     for(const u of b.units){
       if(u.text===null&&reuse?.[u.id]){
         const ref=reuse[u.id]
         entries.push([u.id,null,ref.hash],[u.id+':text',null,ref.text])
         for(const field of ['name','notes'])entries.push([u.id+':'+field,u[field]])
         continue
       }
       entries.push([u.id,u])
       for(const field of ['name','text','notes'])entries.push([u.id+':'+field,u[field]])
     }
   }
 }else{
   if(val.owner.name||val.owner.avatar){
     entries.push(['profile',val.owner])
     for(const field of profileFields)if(val.owner[field])entries.push(['profile:'+field,val.owner[field]])
   }
   for(const entry of val.album||[])entries.push(['sticker:'+entry.id,entry])
   for(const r of val.rooms){
     entries.push([r.rid,r])
     for(const field of roomFields)if(field==='card'?r.card:r[field]?.length)entries.push([r.rid+':'+field,r[field]])
   }
 }
 entries.sort(([a],[b])=>a.localeCompare(b))
 // Bound the number of encoded chapter buffers in flight on a first sync.
 const result={}
 for(let i=0;i<entries.length;i+=8){
   const group=entries.slice(i,i+8)
   const hashes=await Promise.all(group.map(([,value,known])=>known??digest(value)))
   for(let j=0;j<group.length;j++)result[group[j][0]]=hashes[j]
 }
 return result
}
// A normal daily reading tick is deterministic on either device. Do not
// promote the less advanced version when the reader set a new manual limit.
function alignedMetadata(left,right){
 const day=Math.max(left.value.people[0].day,right.value.people[0].day)
 const meta=r=>{
   const people=r.value.people.map(p=>({...p}))
   if(people.length===1){
     const copy={...people[0],limit:r.limit}
     advance(copy,day)
     people[0]={...people[0],chapter:copy.chapter,day:copy.day}
   }
   return {...r.value,people,messages:[],limit:r.limit}
 }
 const a=meta(left),b=meta(right)
 return JSON.stringify(a)===JSON.stringify(b)?a.people:null
}
// An id alone isn't proof that a message on a fork has the same meaning.
// Carry a revocation only along the exact common prefix, even on a split.
function reconcileForgotten(left,right){
 if(left.value.people.length!==1||right.value.people.length!==1)return
 if(left.value.people[0].sourceId!==right.value.people[0].sourceId)return
 if(!left.forgotten?.length&&!right.forgotten?.length)return
 const a=left.value.messages,b=right.value.messages
 const shared=new Set()
 for(let i=0;i<Math.min(a.length,b.length);i++){
   if(a[i].some((v,j)=>v!==b[i][j]))break
   shared.add(a[i][2])
 }
 const revoked=new Set([...(left.forgotten||[]),...(right.forgotten||[])].filter(id=>shared.has(id)))
 for(const entry of [left,right]){
   const ids=new Set([...(entry.forgotten||[]),...revoked])
   if(ids.size)entry.forgotten=entry.value.messages.filter(m=>ids.has(m[2])).map(m=>m[2])
   entry.pins=(entry.pins||[]).filter(id=>!ids.has(id))
 }
}
export function preserveWithdrawals(local,previous){
 const prior=new Map(previous.rooms.map(entry=>[entry.rid,entry]))
 let changed=false
 for(const entry of local.rooms){
   const other=prior.get(entry.rid)
   if(!other?.forgotten?.length)continue
   const count=entry.forgotten?.length||0
   const pinned=entry.pins?.length||0
   reconcileForgotten(entry,other)
   if((entry.forgotten?.length||0)>count||(entry.pins?.length||0)<pinned)changed=true
 }
 return changed
}
function combineRoom(left,right,base,changed,both){
 const key=field=>left.rid+':'+field
 const people=alignedMetadata(left,right)
 if(!people)return null
 const prefix=(x,y)=>x.length<=y.length&&x.every((m,j)=>JSON.stringify(m)===JSON.stringify(y[j]))
 const x=left.value.messages,y=right.value.messages
 if(!prefix(x,y)&&!prefix(y,x))return null
 const result={...(x.length<y.length?right:left)}
 result.value={...result.value,people}
 for(const field of roomFields){
   if(JSON.stringify(left[field])===JSON.stringify(right[field]))continue
   if(field==='forgotten'){
     // Any unmatched ids are on the longer side of this same history.
     result.forgotten=(x.length<y.length?right:left).forgotten
     continue
   }
   // Older local snapshots have no per-field hashes. Never guess which side cleared a note.
   if(!base[key('bg')]||both(key(field)))return null
   result[field]=changed(key(field))?right[field]:left[field]
 }
 return result
}
export function merge(local,remote,base,a,b,makeId){
 let conflict=false
 const changed=id=>a[id]!==b[id]&&b[id]!==base[id]
 const both=id=>changed(id)&&a[id]!==base[id]
 if(local.mode==='novel'){
   const fromRemote=changed('resume')&&!both('resume')
   if(fromRemote)local.resume=remote.resume
   for(const book of remote.books){
     const here=local.books.find(t=>t.id===book.id)
     if(!here){local.books.push(book);continue}
     for(const unit of book.units){
       const i=here.units.findIndex(t=>t.id===unit.id)
       if(i<0)here.units.push(unit)
       else if(both(unit.id)){
         const fields=['text','name','notes']
         const key=field=>unit.id+':'+field
         if(fields.every(field=>base[key(field)]&&!both(key(field)))){
           const copy={...here.units[i]}
           for(const field of fields)if(changed(key(field)))copy[field]=unit[field]
           copy.revision=Math.max(unit.revision,copy.revision)
           // If the locator points into a different text, do not restore a misleading caret.
           if(local.resume?.unit===unit.id&&unit.text!==here.units[i].text)local.resume=null
           here.units[i]=copy
           continue
         }
         conflict=true
         const fork=makeId()
         here.units.push({...unit,id:fork,name:unit.name+' · 另一台设备的版本'})
         if(local.resume?.book===book.id&&local.resume.unit===unit.id){
           if(fromRemote)local.resume={...local.resume,unit:fork}
           else if(a.resume===b.resume&&here.units[i].text!==unit.text)local.resume=null
         }
       }else if(changed(unit.id))here.units[i]=unit
     }
     if(changed(book.id)&&!both(book.id)){here.current=book.current;here.title=book.title}
     else if(both(book.id)&&base[book.id+':title']){
       if(both(book.id+':title'))throw Error('两台设备改了书名，请先统一书名')
       if(changed(book.id+':title'))here.title=book.title
       if(changed(book.id+':current')&&!both(book.id+':current'))here.current=book.current
     }
   }
 }else{
   // Keep images referenced by history even after removal from favourites.
   const images=new Map((local.album||[]).map(item=>[item.id,item]))
   for(const item of remote.album||[]){
     const key='sticker:'+item.id,here=images.get(item.id)
     if(here&&(here.image!==item.image||here.name!==item.name))throw Error('表情编号冲突，请保留本机记录')
     if(!here||changed(key))images.set(item.id,item)
   }
   if(images.size)local.album=[...images.values()]
   if(changed('profile')&&!both('profile'))local.owner=remote.owner
   else if(both('profile')){
     if(base.profile&&!profileFields.some(field=>base['profile:'+field]))conflict=true
     else for(const field of profileFields){
       const key='profile:'+field
       if(both(key))conflict=true
       else if(changed(key))local.owner[field]=remote.owner[field]
     }
   }
   for(const r of remote.rooms){
     const i=local.rooms.findIndex(t=>t.rid===r.rid)
     if(i<0){local.rooms.push(r);continue}
     const original=local.rooms[i]
     // A one-sided replacement from an old backup must obey the same rule.
     reconcileForgotten(original,r)
     if(both(r.rid)){
       const combined=combineRoom(original,r,base,changed,both)
       if(combined){local.rooms[i]=combined;continue}
       conflict=true
       const id=makeId()
       const value={...r.value,name:(r.value.name.slice(0,28)+' · 另一台设备')}
       if(value.people.length===1){
         value.people=[{...value.people[0],id}]
         value.messages=value.messages.map(([who,text,mid])=>[who==='self'?who:id,text,mid])
       }
       const remark=r.remark?r.remark.slice(0,23)+' · 另一台设备':''
       local.rooms.push({...r,remark,rid:id,value})
     }else if(changed(r.rid))local.rooms[i]=r
   }
 }
 return {value:local,conflict}
}
