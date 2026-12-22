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
 let version=0
 const schedule=(ms=650)=>{
   clearTimeout(timer)
   if(state.name&&!closed)timer=setTimeout(cycle,ms)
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
   if(state.name)ui?.progress('待同步')
   void flush().then(()=>schedule(),()=>ui?.fault('保存失败，请保留窗口并重试'))
 }
 let flight
 function cycle(leaving=false){
   if(!flight)flight=exchange(leaving).finally(()=>{flight=undefined})
   return flight
 }
 async function exchange(leaving){
   if(closed||!state.name)return
   if(requesting||(!leaving&&ui.editing())){schedule(1800);return}
   requesting=true
   let delay=12000
   try{
     await flush()
     const stamp=version
     const result=await call('sync',{payload:db})
     if(closed)return
     if(stamp!==version||ui.editing()){delay=900;return}
     if(result){
       if(result.updated)ui.refresh(result.next.friends)
       db.online=result.next.online
       dirty++
       await flush()
       if(result.retry)delay=150
       if(result.conflict)ui.notify('发现两份不同记录，已保留两个版本')
     }
     if(stamp===version)ui.progress(result?.retry?'待同步':'已同步')
   }catch{if(!closed)ui.progress('本机保留 · 等待重试')}
   finally{requesting=false;schedule(delay)}
 }
 ui=window.MaguaFriends({db,call,save,flush,authenticated:false,automatic:state.name?'正在同步':'仅在本机',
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
 window.addEventListener('online',()=>schedule(80))
 window.addEventListener('focus',()=>schedule(80))
 schedule(20)
}
document.querySelector('#return').onclick=()=>void call('exit')
start().catch(()=>{document.querySelector('#status span').textContent='无法读取聊天记录，已保留原文件。'})
