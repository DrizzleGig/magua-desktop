import {roleplaySync,syncShelf} from './sync.mjs'
import {localTicket} from './ticket.mjs'
import {checkNovelRevision,onlyNavigation} from './windows-books.mjs'
import {bytes,encode,digest} from './projection.mjs'
export {project,restore,merge} from './projection.mjs'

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
export async function login(url,name,password,register=false,{offline=false,remember=false,expectedUid,cache=localTicket,resume,protect}={}){
 let expired=false
 const attempts=new Map()
 const reauth=()=>Object.assign(Error('账号登录已过期，请重新登录'),{code:'ACCOUNT_REAUTH_REQUIRED'})
 const post=async fields=>{
   if(expired&&fields.token)throw reauth()
   const response=await fetch(url,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
     headers:{'Content-Type':'application/json'},body:JSON.stringify(fields),signal:AbortSignal.timeout(20000)})
   if(fields.token&&response.status===401){
     expired=true
     attempts.clear()
     throw reauth()
   }
   if(expired&&fields.token)throw reauth()
   if(fields.mode==='novel'&&response.status===426&&fields.action==='sync'){
     throw Object.assign(Error('长篇同步版本已更新，本机稿件已保留'),{code:'NOVEL_UPGRADE_REQUIRED'})
   }
   if((fields.action==='syncNovel'||fields.action==='novelParts')&&[400,426].includes(response.status)){
     throw Object.assign(Error('服务暂不支持分章同步，已保留本机稿件'),{code:'NOVEL_PROTOCOL_UNAVAILABLE'})
   }
   if(fields.action==='syncRoleplay'&&[400,426].includes(response.status)){
     throw Object.assign(Error('聊天同步需更新，已保留本机记录'),{code:'ROLEPLAY_UPGRADE_REQUIRED'})
   }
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
 // Verify the previous vault before changing either local unlock or the native selector.
 if(expectedUid!==undefined&&uid!==expectedUid)throw Error('账号不符，请保留本机资料并检查登录账号')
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
   // Preserve atob validation without building an array of one-character strings for a whole library.
   const data=Buffer.from(atob(value),'latin1')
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
 let chapters=record.novelSync===2
 if(protect)await protect({uid,salt,token,name,...(chapters?{novelSync:2}:{}),deviceKey:Buffer.from(await crypto.subtle.exportKey('raw',key)).toString('base64')})
 if(!offline&&cache){
   try{
     // Never cache a password or raw session. Explicit sign-out deletes this device's shortcut.
     const cipher=remember?await seal('ticket:'+accountKey,1,{token,expires:Date.now()+7*86400000}):null
     await cache(accountKey,remember?{uid,salt,cipher,...(chapters?{novelSync:2}:{})}:null)
   }catch{cacheWarning=true}
 }
 async function exchange(db,makeId,journal){
   if(expired)throw reauth()
   if(process.platform==='win32'&&db.mode==='novel'){
     if(db.windowsCheck!==undefined)return checkNovelRevision(db.windowsCheck,token,chapters?fields=>post({...fields,action:'syncNovel'}):post)
     if(db.windowsAutomatic){
       const hashes=await onlyNavigation(db)
       if(hashes){
         // Treat the local caret as unchanged for this read only. If another
         // device wrote, use its validated position and the normal merge.
         const view={...db,online:{rev:db.online.rev,hashes}}
         const read=fields=>{
           if(fields.data!==undefined)throw Error('unexpected-write')
           return post(fields)
         }
         return syncShelf(view,makeId,{post:read,token,seal,unseal,origin:url,chapters})
       }
     }
   }
   return syncShelf(db,makeId,{post,token,seal,unseal,attempts,journal,origin:url,chapters})
 }
 return {uid,id:name,offline,cacheWarning,roleplaySync,get reauthRequired(){return expired},async revokeOthers(){
   await post({action:'revokeOthers',token})
 },async logout(){
   const removal=cache?cache(accountKey,null):Promise.resolve()
   const revoked=post({action:'logout',token}).catch(()=>null)
   await removal
   return revoked
 },async sync(db,makeId,journal){
   try{return await exchange(db,makeId,journal)}
   catch(error){
     // A cached v1 ticket can outlive another device's first split write.
     // Only a refused legacy request may renegotiate, never a lost reply.
     if(chapters||db.mode!=='novel'||error?.code!=='NOVEL_UPGRADE_REQUIRED')throw error
     chapters=true
     return exchange(db,makeId,journal)
   }
 }}
}
