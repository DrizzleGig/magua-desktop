'use strict';(function(){
window.maguaBrowser=true
if('serviceWorker' in navigator&&location.pathname.startsWith('/try/'))navigator.serviceWorker.register('./offline.js',{scope:'./',updateViaCache:'none'}).catch(()=>{})
window.maguaPlatform='2.0 · 浏览器本机体验'
function portrait(){
 return new Promise((resolve,reject)=>{
   const file=document.createElement('input')
   file.type='file';file.accept='image/jpeg,image/png'
   file.oncancel=()=>resolve(null)
   file.onchange=async()=>{
     try{
       const input=file.files[0]
       if(!input)return resolve(null)
       if(!['image/jpeg','image/png'].includes(input.type)||input.size>8388608)throw Error('请选 8 MB 内的 JPG 或 PNG')
       const image=await createImageBitmap(input)
       const canvas=document.createElement('canvas')
       canvas.width=canvas.height=160
       const side=Math.min(image.width,image.height)
       canvas.getContext('2d').drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,160,160)
       image.close()
       resolve(canvas.toDataURL('image/jpeg',0.85))
     }catch(e){reject(e)}
   }
   file.click()
 })
}

const valid=mode=>['novel','fanfic','roleplay','creative'].includes(mode)
function storage({op,mode,text,base,vault}){
 if(vault!==undefined&&!/^[a-f0-9-]{36}$/.test(vault))throw Error('账号标识异常')
 const key=vault?vault+'/'+mode:mode
 return new Promise((resolve,reject)=>{
   if(!valid(mode))return reject(Error('工作区不正确'))
   const failed=()=>reject(Error('浏览器存储不可用，请保留输入并备份'))
   const open=indexedDB.open('magua-public-trial-2',1)
   open.onerror=open.onblocked=failed
   open.onupgradeneeded=()=>open.result.createObjectStore('shelves')
   open.onsuccess=()=>{
     const db=open.result
     const tx=db.transaction('shelves',op==='load'?'readonly':'readwrite')
     const store=tx.objectStore('shelves')
     const get=store.get(key)
     tx.onabort=tx.onerror=()=>{db.close();failed()}
     tx.oncomplete=()=>{db.close();resolve(op==='load'?get.result??null:'ok')}
     get.onsuccess=()=>{
       if(op==='load')return
       try{
         const previous=JSON.parse(get.result??'null')
         const next=JSON.parse(text)
         if(next.mode!==mode||next.generation!==base+1||(previous?.generation??0)!==base||new TextEncoder().encode(text).length>8388608)return tx.abort()
         store.put(text,key)
       }catch{tx.abort()}
     }
   }
 })
}
async function handle(msg){
 const {op,name,text}=msg
 if(op==='model'||op==='modelStream'||op==='cancelReply')return window.maguaWebModel(msg)
 if(op==='load'||op==='save')return storage(msg)
 if(op==='portrait')return portrait()
 if(op==='export'){
   const a=document.createElement('a')
   a.download=name
   a.href=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}))
   document.body.append(a);a.click();a.remove()
   setTimeout(()=>URL.revokeObjectURL(a.href),60000)
   return 'ok'
 }
 if(op==='pick')return new Promise((resolve,reject)=>{
   const el=document.createElement('input')
   el.type='file';el.accept='.json,.txt,.md'
   el.oncancel=()=>resolve(null)
   el.onchange=async()=>{
     try{
       const file=el.files[0]
       if(!file)return resolve(null)
       if(file.size>8388608)throw Error('请选择 8 MB 以内的文件')
       resolve(JSON.stringify({name:file.name,text:new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}))
     }catch(e){reject(e)}
   }
   el.click()
 })
 throw Error('此网页体验只在本机运行，不接入外部服务')
}
window.MaguaNative={isCompanion:()=>true,postMessage(raw){
 const msg=JSON.parse(raw)
 handle(msg).then(value=>window.maguaResult(msg.id,true,value),e=>window.maguaResult(msg.id,false,e.message))
}}
})()
