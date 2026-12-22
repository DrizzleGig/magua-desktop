// Friend and manuscript cold-start test, only bundled in the verification app.
// Use the real Swift disk bridge with synthetic namespaces. No live account or provider.
if(typeof window.MaguaAvailability!=='function'||typeof crypto.subtle?.deriveKey!=='function')return 'client-missing'
const previous=window.maguaResult
let n=900000
async function store(op,vault,text){
 const id=++n
 return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{window.maguaResult=previous;reject(Error('storage timeout'))},5000)
   window.maguaResult=(key,ok,value)=>{
     if(key!==id)return previous(key,ok,value)
     clearTimeout(timer)
     window.maguaResult=previous
     resolve({ok,value})
   }
   window.webkit.messageHandlers.magua.postMessage(JSON.stringify({id,op,vault,mode:'novel',text,base:0}))
 })
}
const A='875b0ab9-b07b-4653-b102-1143844690b1',B='a37ad01c-d640-409c-b2bd-522f59d6a313'
const record=JSON.stringify({format:1,generation:1,mode:'novel',records:[]})
if((await store('load','../guest')).ok||(await store('load',null)).ok)return 'invalid-account-accepted'
const other=await store('load',B)
if(!other.ok||other.value!==null)return 'second-account-not-empty'
const first=await store('load',A)
if(!first.ok)return 'account-inaccessible'
if(first.value===null&&!(await store('save',A,record)).ok)return 'account-write-failed'
if((await store('load',A)).value!==record||(await store('load',B)).value!==null)return 'account-isolation-failed'
const sleep=()=>new Promise(resolve=>setTimeout(resolve,60))
async function until(fn){
 for(let i=0;i<120;i++){
  const v=fn()
  if(v)return v
  await sleep()
 }
 throw Error("required control did not appear")
}
const q=s=>document.querySelector(s)
async function click(s){(await until(()=>q(s))).click();await sleep()}
const d=name=>'[data-do="'+name+'"]'
const text='合成手稿在冷启动后仍可读取'
await click('[data-do="enter"][data-index="2"]')
const root=await until(()=>Array.from(document.body.children).find(x=>x.shadowRoot)?.shadowRoot)
const f=selector=>root.querySelector(selector)
async function tap(action){(await until(()=>f('[data-act="'+action+'"]'))).click();await sleep()}
await until(()=>f('#inbox'))
const existing=!!f('.chatrow')
if(!existing){
 await tap('add')
 f('#book').value='0'
 f('#book').dispatchEvent(new Event('change'))
 f('#name').value='裴舟'
 await tap('confirmAdd')
 await until(()=>f('#draft'))
 f('#draft').value='明天去渡口'
 f('#draft').dispatchEvent(new Event('input',{bubbles:true}))
 await tap('send')
 await until(()=>f('#context'))
 await tap('close')
}else if(!f('#rows').textContent.includes('明天去渡口'))return 'friend-mismatch'
await tap('home')
await click(d('enter'))
await until(()=>q(d('new')))
if(existing!==(first.value!==null))return 'incomplete-relaunch'
if(existing){
 await click(d('open'))
 return (await until(()=>q('#page'))).value===text?'reopened':'mismatch'
}
await click(d('new'))
q('#title').value='渡口'
await click(d('create'))
const page=await until(()=>q('#page'))
page.value=text
page.dispatchEvent(new Event('input',{bubbles:true}))
await until(()=>q('#status').textContent==='已存本机')
return 'saved'
