'use strict'
window.maguaPublicTest=true
const requests=new Map()
let sequence=0
window.maguaResult=(id,ok,value)=>{
 const item=requests.get(id)
 if(!item)return
 requests.delete(id)
 if(ok)item.resolve(value)
 else item.reject(Error(value||'操作未完成'))
}
window.maguaChunk=(id,text)=>requests.get(id)?.chunk?.(text)
function call(op,data={},chunk,signal){
 const id=++sequence
 return new Promise((resolve,reject)=>{
   requests.set(id,{resolve,reject,chunk})
   signal?.addEventListener('abort',()=>void call('cancelReply',{target:id}).catch(()=>undefined),{once:true})
   try{window.MaguaNative.postMessage(JSON.stringify({id,op,...data}))}
   catch(error){requests.delete(id);reject(error)}
 })
}
async function start(){
 const state=await call('state')
 const db=Book.open('roleplay',await call('load'))
 let dirty=0,saving,timer,closed=false,requesting=false,ui
 let version=0,suspended=false,failures=0,retryAt=0
 const signIn='请返回首页点账号，重新登录并核对记忆后再接话'
 const schedule=(ms=650)=>{
   clearTimeout(timer)
   if(state.name&&!closed&&!state.reauthRequired)timer=setTimeout(cycle,Math.max(ms,retryAt-Date.now()))
 }
 const flush=async()=>{
   while(dirty){
     if(!saving)saving=(async()=>{
       const changed=dirty,generation=db.generation+1
       await call('save',{base:db.generation,text:JSON.stringify({...db,generation})})
       db.generation=generation
       if(changed===dirty)dirty=0
     })().finally(()=>{saving=undefined})
     await saving
   }
 }
 const save=()=>{
   version++;dirty++
   if(state.name&&!state.reauthRequired)ui?.progress('待同步')
   void flush().then(()=>schedule(),()=>ui?.fault('保存失败，请保留窗口并重试'))
 }
 let flight
 function cycle(leaving=false){
   if(!flight)flight=exchange(leaving).finally(()=>{flight=undefined})
   return flight
 }
 async function exchange(leaving){
   if(closed||suspended||!state.name||state.reauthRequired)return
   if(requesting||(!leaving&&ui.editing())){schedule(1800);return}
   requesting=true
   let delay=12000
   try{
     await flush()
     const stamp=version
     const result=await call('sync',{payload:db})
     if(closed||suspended)return
     if(result?.reauthRequired){
       state.reauthRequired=true
       ui.progress('请重新登录',signIn)
       return
     }
     if(result?.upgradeRequired){
       ui.progress('聊天同步需更新 · 本机已保留','聊天同步服务尚未更新，稍后会自动重试')
       return
     }
     if(stamp!==version||ui.editing()){
       if(result?.updated)ui.progress('有新内容，结束编辑后更新','正在核对记忆，请先结束编辑')
       // Remember the acknowledgement without touching newer local edits.
       if(result&&!result.updated&&result.next.online.rev===(db.online?.rev||0)+1){
         db.online=result.next.online
         dirty++
         await flush()
       }
       delay=900;return
     }
     if(result){
       if(result.updated)ui.refresh(result.next.friends)
       db.online=result.next.online
       dirty++
       await flush()
       if(result.retry)delay=150
       if(result.conflict)ui.notify('发现两份不同记录，已保留两个版本')
     }
     failures=retryAt=0
     if(stamp===version){
       if(result?.retry)ui.progress('待同步','正在确认合并结果，请稍候')
       else ui.progress('已同步','')
     }
   }catch{
     delay=Math.min(60000,1500*2**Math.min(failures++,6))
     retryAt=Date.now()+delay
     if(!closed)ui.progress('本机保留 · 等待重试','连接恢复并核对记忆后再接话')
   }
   finally{requesting=false;schedule(delay)}
 }
 if(window.MaguaNative.macOS){
   let composing=false
   // Cmd+Q drains this child separately from the author window. A network
   // round trip is not required to preserve an offline draft.
   window.__maguaMacQuit=async freeze=>{
     if(!freeze){
       document.body.inert=false
       suspended=false
       schedule()
       return true
     }
     const panel=document.activeElement?.shadowRoot
     if(composing||panel?.querySelector('dialog[open]')||(ui.editing()&&panel?.activeElement?.id!=='draft')){
       ui.fault('请先完成输入、关闭设置或停止回复，再继续')
       return false
     }
     document.body.inert=true
     suspended=true
     clearTimeout(timer)
     try{
       await flush()
       return true
     }catch(error){
       suspended=false
       document.body.inert=false
       ui.fault('聊天尚未保存，请保留窗口并重试')
       return false
     }
   }
   window.addEventListener('magua:mac-resume',()=>{
     if(closed||suspended)return
     retryAt=0
     schedule(80)
   })
   window.addEventListener('compositionstart',()=>{composing=true},true)
   window.addEventListener('compositionend',()=>{composing=false},true)
   window.addEventListener('blur',()=>{composing=false})
   window.addEventListener('keydown',e=>{
     // On a candidate commit the browser can report keyCode 229 after compositionend.
     if(composing||e.isComposing||e.keyCode===229){
       e.stopImmediatePropagation()
       return
     }
     if(e.metaKey&&!e.altKey&&!e.ctrlKey&&!e.shiftKey&&e.code==='BracketLeft'){
       e.preventDefault()
       if(!e.repeat)ui.back()
     }
     if(e.key==='Enter'&&(e.repeat||e.altKey||e.ctrlKey)&&e.composedPath()[0]?.id==='draft'){
       e.stopImmediatePropagation()
       if(e.repeat)e.preventDefault()
     }
   },true)
 }
 const device=window.MaguaDeviceModel(call)
 await device.load().catch(()=>device.reset())
 ui=window.MaguaFriends({db,call,device,save,flush,authenticated:false,automatic:state.name?'正在同步':'',syncHold:state.name?'正在核对记忆，请稍候':'',
   makeId:Book.id,leave:to=>{
     void flush().then(async()=>{
       if(state.name){
         clearTimeout(timer)
         if(flight)await flight
         await cycle(true)
         await flush()
       }
       closed=true
       clearTimeout(timer)
       await call('exit',{to})
     }).catch(()=>ui.fault('请等待本机保存完成后再退出'))
   }})
 document.querySelector('#status').hidden=true
 if(state.reauthRequired)ui.progress('请重新登录',signIn)
 window.addEventListener('offline',()=>{
   if(state.name&&!state.reauthRequired)ui.progress('离线 · 仅本机','恢复连接并核对记忆后再接话')
 })
 window.addEventListener('online',()=>{retryAt=0;schedule(80)})
 window.addEventListener('focus',()=>schedule(80))
 schedule(20)
}
document.querySelector('#return').onclick=()=>void call('exit')
start().catch(()=>{document.querySelector('#status span').textContent='无法读取聊天记录，已保留原文件。'})
