"use strict";
(() => {
  // apps/companion/stream.mjs
  async function readCompletion(body, emit) {
    let unfinished = "", total = 0, answer = "", stopped = false;
    for await (const block of body.pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))) {
      total += block.length;
      if (total > 2e6) throw Error("Response too large");
      const lines = (unfinished + block).split("\n");
      unfinished = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (raw === "[DONE]") {
          if (!stopped || !answer.trim()) throw Error("Incomplete message");
          return answer;
        }
        const event = JSON.parse(raw);
        if (event.error) throw Error("Provider error");
        const choice = event.choices?.[0];
        if (!choice) continue;
        if (stopped || choice.finish_reason != null && choice.finish_reason !== "stop") throw Error("Unexpected finish");
        const text = choice.delta?.content;
        if (text) {
          if (typeof text !== "string" || answer.length + text.length > 12e3) throw Error("Invalid chunk");
          answer += text;
          emit(text);
        }
        if (choice.finish_reason === "stop") stopped = true;
      }
    }
    throw Error("Unexpected end of stream");
  }

  // apps/companion/web-model.mjs
  var pending = /* @__PURE__ */ new Map();
  window.maguaWebModel = async ({ id, op, key, text, target }) => {
    if (op === "cancelReply") {
      pending.get(target)?.abort();
      return "ok";
    }
    if (!["model", "modelStream"].includes(op) || pending.size) throw Error("\u8BF7\u7B49\u4E0A\u4E00\u6761\u56DE\u590D\u7ED3\u675F");
    if (!/^[!-~]{1,256}$/.test(key || "") || typeof text !== "string" || text.length > 1e5) throw Error("\u8BF7\u68C0\u67E5\u6A21\u578B\u5BC6\u94A5\u6216\u7F29\u77ED\u5185\u5BB9");
    const stream = op === "modelStream";
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 9e4);
    pending.set(id, control);
    try {
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        mode: "cors",
        redirect: "error",
        referrerPolicy: "no-referrer",
        credentials: "omit",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        signal: control.signal,
        body: JSON.stringify({ model: "deepseek-flash", messages: [{ role: "user", content: text }], stream, max_tokens: 2048 })
      });
      if (!response.ok) throw Error();
      if (stream) return await readCompletion(response.body, (part) => window.maguaChunk(id, part));
      const choice = (await response.json()).choices?.[0];
      if (choice?.finish_reason !== "stop" || !choice.message?.content?.trim()) throw Error();
      return choice.message.content;
    } catch {
      throw Error("\u6CA1\u6709\u6536\u5230\u5B8C\u6574\u56DE\u590D\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u3001\u5BC6\u94A5\u548C\u4F59\u989D\u3002\u5DF2\u53D1\u51FA\u7684\u8BF7\u6C42\u53EF\u80FD\u8BA1\u8D39\u3002");
    } finally {
      pending.delete(id);
      clearTimeout(timer);
    }
  };
})();

'use strict';(function(){
window.maguaBrowser=true
// The local preview uses no service worker.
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

const valid=mode=>['novel','fanfic','roleplay','creative','agent'].includes(mode)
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
 throw Error('这项操作暂未在网页版开放')
}
window.MaguaNative={isCompanion:()=>true,postMessage(raw){
 const msg=JSON.parse(raw)
 handle(msg).then(value=>window.maguaResult(msg.id,true,value),e=>window.maguaResult(msg.id,false,e.message))
}}
})()
