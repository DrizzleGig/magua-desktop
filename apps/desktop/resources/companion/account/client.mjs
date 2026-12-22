import {localTicket} from './ticket.mjs'
import {empty} from '../friends/library.mjs'
import {backup,openBackup} from '../friends/backup.mjs'

const bytes=s=>new TextEncoder().encode(s)
function encode(a){
 let out=''
 for(let i=0;i<a.length;i+=16384)out+=String.fromCharCode(...a.subarray(i,i+16384))
 return btoa(out)
}
const digest=async obj=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(JSON.stringify(obj)))))
const pack=(mode,rev,uid)=>bytes(JSON.stringify(['magua-1',uid,mode,rev]))
/** Probe only on an explicit account action. A server can never replace the built-in origin. */
export async function availability(url){
 const response=await fetch(url,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'availability'}),signal:AbortSignal.timeout(5500)})
 if(!response.ok)throw Error('账号服务暂时不可用')
 const reply=await response.json()
 if(reply?.protocol!=='magua-account-v1'||typeof reply.signup!=='boolean')throw Error('账号服务版本不符')
 return {signup:reply.signup}
}
export async function login(url,name,password,register=false,{offline=false,remember=false,cache=localTicket,resume,protect}={}){
 const post=async fields=>{
   const response=await fetch(url,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
     headers:{'Content-Type':'application/json'},body:JSON.stringify(fields),signal:AbortSignal.timeout(20000)})
   if(!response.ok)throw Error(({401:'账号或密码不正确，或登录已过期',403:'注册暂未开放',409:'账号已存在或云端版本不符',413:'书架超过大小限制',429:'请求过多，请稍后重试'})[response.status]||'服务暂不可用')
   return response.json()
 }
 name=name.trim().toLowerCase()
 if(!/^[a-z0-9_]{4,32}$/.test(name)||(!resume&&(password.length<12||password.length>128)))throw Error('账号需 4 至 32 位英文、数字或下划线，密码需 12 至 128 位')
 if(offline&&!cache)throw Error('此设备未提供离线解锁存储')
 const accountKey=await digest([url,name])
 const record=resume?resume:offline?await cache(accountKey):await post({action:register?'register':'login',name,password})
 if(!record&&offline)throw Error('这台设备尚未开启离线解锁，请联网登录后勾选')
 const {uid,salt}=record
 if(!/^[a-f0-9-]{36}$/.test(uid)||typeof salt!=='string'||salt.length!==43)throw Error('无法验证服务')
 let key
 if(resume){
   key=await crypto.subtle.importKey('raw',Buffer.from(resume.deviceKey,'base64'),'AES-GCM',false,['encrypt','decrypt'])
 }else{
   const material=await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveKey'])
   password=''
   key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes('magua-shelf-1:'+salt),iterations:600000},material,{name:'AES-GCM',length:256},!!protect,['encrypt','decrypt'])
 }
 async function seal(mode,rev,value){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:pack(mode,rev,uid)},key,bytes(JSON.stringify(value)))
   return encode(iv)+encode(new Uint8Array(cipher))
 }
 async function unseal(mode,rev,value){
   const data=Uint8Array.from(atob(value),x=>x.charCodeAt(0))
   const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:pack(mode,rev,uid)},key,data.slice(12))
   return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(raw))
 }
 let ticket=record.token
 let cacheWarning=false
 if(offline){
   try{
     const opened=await unseal('ticket:'+accountKey,1,record.cipher)
     if(!(opened.expires>Date.now()))throw Error()
     ticket=opened.token
   }catch{throw Error('无法离线解锁，请检查密码或联网后重新登录')}
 }
 if(!/^[a-zA-Z0-9_-]{43}$/.test(ticket))throw Error('登录状态异常')
 const token=ticket
 if(protect)await protect({uid,salt,token,name,deviceKey:Buffer.from(await crypto.subtle.exportKey('raw',key)).toString('base64')})
 if(!offline&&cache){
   try{
     // Never cache a password or raw session. Explicit sign-out deletes this device's shortcut.
     const cipher=remember?await seal('ticket:'+accountKey,1,{token,expires:Date.now()+7*86400000}):null
     await cache(accountKey,remember?{uid,salt,cipher}:null)
   }catch{cacheWarning=true}
 }
 return {uid,id:name,offline,cacheWarning,async revokeOthers(){
   await post({action:'revokeOthers',token})
 },async logout(){
   const removal=cache?cache(accountKey,null):Promise.resolve()
   const revoked=post({action:'logout',token}).catch(()=>null)
   await removal
   return revoked
 },async sync(db,makeId){
   const mode=db.mode
   const local=project(db),base=db.online||{rev:0,hashes:{}}
     const hashes=await fingerprints(local)
     const dirty=JSON.stringify(hashes)!==JSON.stringify(base.hashes)
     const body={action:'sync',token,mode,base:base.rev}
     if(dirty)body.data=await seal(mode,base.rev+1,local)
     const reply=await post(body)
     if(!reply.data){
       if(reply.rev!==base.rev+(dirty?1:0))throw Error('服务返回版本错误')
       if(!dirty)return null
       const next=restore(db,local,makeId)
       next.online={rev:reply.rev,hashes}
       return {next,conflict:false,updated:false}
     }
     if(!Number.isSafeInteger(reply.rev)||reply.rev<=base.rev)throw Error('版本异常，原稿已保留')
     const cloud=await unseal(mode,reply.rev,reply.data)
     const remote=project(restore(db,cloud,makeId))
     const other=await fingerprints(remote)
     const merged=merge(local,remote,base.hashes,hashes,other,makeId)
     // Persist merged data before attempting any network write. A stale UI cannot publish a fork.
     const next=restore(db,merged.value,makeId)
     next.online={rev:reply.rev,hashes:other}
     const retry=JSON.stringify(await fingerprints(project(next)))!==JSON.stringify(other)
     return {next,updated:true,conflict:merged.conflict,retry}
 }}
}

// Deliberate allowlist. Raw manuscript sources, drafts, candidate replies, keys and local histories stay put.
// The last edit is a locator, never a second copy of the text. A mismatched revision drops it.
function locator(books,mark){
 if(!mark)return null
 const book=books.find(b=>b.id===mark.book)
 const unit=book?.units.find(u=>u.id===mark.unit)
 if(!unit||unit.revision!==mark.revision||!Number.isSafeInteger(mark.cursor)||mark.cursor<0||mark.cursor>unit.text.length)return null
 return {book:book.id,unit:unit.id,revision:unit.revision,cursor:mark.cursor}
}
export function project(db){
 if(db.mode==='novel')return {mode:'novel',resume:locator(db.records,db.resume),books:db.records.map(({id,title,current,units})=>({
   id,title,current,units:units.map(({id,name,text,notes,revision})=>({id,name,text,notes,revision}))}))}
 if(db.mode!=='roleplay')throw Error('该空间不参与同步')
 return {mode:'roleplay',...JSON.parse(backup(db.friends||empty()))}
}
export function restore(db,value,makeId){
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
       if(![name,text,notes].every(s=>typeof s==='string')||!Number.isSafeInteger(revision)||revision<1)throw Error('章节内容异常')
       const before=old?.units.find(t=>t.id===u.id)
       const history=before&&before.text!==text?[before.text,...before.history].slice(0,25):before?.history||[]
       return {id:u.id,input:'',proposal:null,messages:[],...before,history,name,text,revision,notes}
     })}
   })
   return {...db,records,resume:locator(records,value.resume)}
 }
 const state=openBackup(JSON.stringify(value),makeId,true)
 const old=db.friends||empty()
 state.sources=old.sources
 state.drafts=old.drafts
 for(const [id,r] of Object.entries(state.rooms)){
   if(old.rooms[id])r.evidence=old.rooms[id].evidence||{}
   if(old.people[id]&&state.people[id])state.people[id].art=old.people[id].art
 }
 return {...db,friends:state}
}
const profileFields=['name','avatar']
const roomFields=['bg','memo','pins','remark','photo']
async function fingerprints(val){
 const entries=[]
 if(val.mode==='novel'){
   if(val.resume)entries.push(['resume',val.resume])
   for(const b of val.books){
     entries.push([b.id,[b.title,b.current]])
     for(const u of b.units)entries.push([u.id,u])
   }
 }else{
   if(val.owner.name||val.owner.avatar){
     entries.push(['profile',val.owner])
     for(const field of profileFields)if(val.owner[field])entries.push(['profile:'+field,val.owner[field]])
   }
   for(const r of val.rooms){
     entries.push([r.rid,r])
     for(const field of roomFields)if(r[field]?.length)entries.push([r.rid+':'+field,r[field]])
   }
 }
 entries.sort(([a],[b])=>a.localeCompare(b))
 return Object.fromEntries(await Promise.all(entries.map(async ([id,v])=>[id,await digest(v)])))
}
// Only combine one shared history. Different casts, reading progress or diverging
// messages can change what the role knows and must still create separate branches.
function combineRoom(left,right,base,changed,both){
 const key=field=>left.rid+':'+field
 const meta=r=>JSON.stringify({...r.value,messages:[],limit:r.limit})
 if(meta(left)!==meta(right))return null
 const prefix=(x,y)=>x.length<=y.length&&x.every((m,j)=>JSON.stringify(m)===JSON.stringify(y[j]))
 const x=left.value.messages,y=right.value.messages
 if(!prefix(x,y)&&!prefix(y,x))return null
 const result={...(x.length<y.length?right:left)}
 for(const field of roomFields){
   if(JSON.stringify(left[field])===JSON.stringify(right[field]))continue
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
   if(changed('resume')&&!both('resume'))local.resume=remote.resume
   for(const book of remote.books){
     const here=local.books.find(t=>t.id===book.id)
     if(!here){local.books.push(book);continue}
     for(const unit of book.units){
       const i=here.units.findIndex(t=>t.id===unit.id)
       if(i<0)here.units.push(unit)
       else if(both(unit.id)){
         conflict=true
         here.units.push({...unit,id:makeId(),name:unit.name+' · 另一台设备的版本'})
       }else if(changed(unit.id))here.units[i]=unit
     }
     if(changed(book.id)&&!both(book.id)){here.current=book.current;here.title=book.title}
   }
 }else{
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
     if(i<0)local.rooms.push(r)
     else if(both(r.rid)){
       const original=local.rooms[i]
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
