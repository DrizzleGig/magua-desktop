// Based on the normal-start alpha.5 mounted-image acceptance probe.
// Run on a disposable public macOS Actions runner with no author profiles.
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {setTimeout as pause} from 'node:timers/promises'
import assert from 'node:assert/strict'
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
assert.equal(process.platform,'darwin')
const [, , exe, registry,launch='first']=process.argv
const port=({first:19381,reopen:19382,copy:19383})[launch]
assert(Number.isInteger(port))
const accounts=join(registry,'../../Magua Mac 2 Preview Accounts')
const marker=join(process.env.RUNNER_TEMP,'magua-mounted-'+process.env.GITHUB_SHA)
if(launch==='first'){
 assert(!existsSync(registry))
 assert(!existsSync(accounts))
 assert(!existsSync(marker))
}else{
 assert.equal(readFileSync(marker,'utf8'),registry)
 assert(!existsSync(join(accounts,'active.json')))
 assert(existsSync(join(registry,'workspaces/ws-novel/library')))
}
assert(!process.env.MAGUA_PANEL_SMOKE)
const start=performance.now()
const epoch=Date.now()
const app=spawn(exe,['--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port],{stdio:['ignore','pipe','pipe'],env:{...process.env,ELECTRON_ENABLE_LOGGING:'1',MAGUA_MAC_STARTUP_TRACE:'1'}})
let trace=''
for(const output of [app.stdout,app.stderr])output.on('data',b=>{trace+=b})
const running=()=>{if(app.exitCode!==null||app.signalCode)throw Error('Application exited early')}
async function until(check,label,limit=125){
 for(let i=0;i<limit;i++){
  running()
  const v=await check()
  if(v)return v
  await pause(800)
 }
 throw Error(label)
}
const pages=async()=>{try{return await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(2500)})).json()}catch{return []}}
async function inspect(target,expression){
 const socket=new WebSocket(target.webSocketDebuggerUrl)
 try{
  const {promise,resolve,reject}=Promise.withResolvers()
  socket.addEventListener('error',()=>reject(Error('debug connection')))
  socket.addEventListener('close',()=>reject(Error('window navigation')))
  socket.addEventListener('open',()=>socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}})))
  socket.addEventListener('message',e=>{const msg=JSON.parse(e.data);if(msg.id===1)resolve(msg.result?.result?.value)})
  return await Promise.race([promise,pause(4000,false)])
 }catch{return false}finally{socket.close()}
}
async function page(expression,child=false){
 for(const item of await pages()){
  if(child?!item.url.includes('/companion/web/index.html'):!item.url.startsWith('dsh-app://app/'))continue
  const value=await inspect(item,expression)
  if(value)return value
 }
 return false
}
try{
 if(launch==='first')for(const mode of ['novel','roleplay','fanfic','creative'])await until(()=>existsSync(join(registry,'workspaces','ws-'+mode)),mode)
 await until(()=>existsSync(join(registry,'workspaces/ws-novel/library')),'library')
 if(launch==='first')console.log('MAC_LIBRARY_READY_MS',Math.round(performance.now()-start))
 running()
 console.log('Normal launch and book library OK')
 const report=await until(()=>page(`(async()=>{
 const modes=Array.from(document.querySelectorAll('button[data-mode]')).filter(b=>b.offsetWidth)
 if(modes.length!==4||modes.some(x=>x.disabled||x.closest('[inert]')))return null
 const bridge=window.dshDesktopWorkspace
 if(typeof bridge?.account!=='function')return null
 const cards=Date.now()
 const account=(await bridge.account('state'))?.name===''
 return {cards,checked:Date.now(),version:bridge.productVersion,account,modes:modes.map(x=>x.dataset.mode).sort(),images:modes.reduce((n,x)=>n+x.querySelectorAll('img,picture').length,0)}
 })()`),'main card screen')
 console.log('HOME',report)
 assert.deepEqual(report.modes,['creative','fanfic','novel','roleplay'])
 assert.equal(report.images,0)
 assert.equal(report.account,true)
 assert.equal(report.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version)
 assert(!/uncaught exception|error in main process|failed to start host/i.test(trace))
 const elapsed=Math.round(performance.now()-start)
 console.log('DESKTOP_HOME_OK', 'launch_to_home_ms',elapsed)
 const phases={}
 for(const [,name,stamp] of trace.matchAll(/MAGUA_START (module|ready|profile|registry|window|release|prepared|host|connected|shown) (\d{13})/g)){
   phases[name]??=Number(stamp)-epoch
 }
 console.log('MAC_STARTUP_MS',launch,JSON.stringify({...phases,cards:report.cards-epoch,
   accountMs:report.checked-report.cards,probeMs:Date.now()-report.checked,total:elapsed}))
 if(launch!=='first'){
   const dir=join(registry,'workspaces/ws-novel/library')
   assert(readdirSync(dir,{recursive:true}).some(f=>f.split('/').at(-2)==='chapters'&&f.endsWith('.json')&&JSON.parse(readFileSync(join(dir,f),'utf8')).content==='雾里传来一声汽笛。'))
   const saved=JSON.parse(readFileSync(join(registry,'workspaces/ws-roleplay/friends/friends.json'),'utf8')).friends
   assert(Object.values(saved.drafts).includes('云端试写。\n\n等船靠岸再见。'))
   console.log('MAC_EXISTING_PROFILE_OK',launch)
 }else{
 const click = async (selector)=>until(()=>page(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||!el.offsetWidth||el.disabled)return false;el.click();return true})()`),selector,45)
 const enter = async (selector,content)=>until(()=>page(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||!el.offsetWidth||el.disabled||el.readOnly)return false;el.focus();Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(content)});el.dispatchEvent(new Event('input',{bubbles:true}));return true})()`),selector,45)
 await click('button[data-mode="novel"]')
 await click('main.m-book .m-opening [data-action="write"]')
 await enter('dialog[open] form.m-row input','渡口测试')
 await click('dialog[open] form.m-row button.m-solid')
 await until(()=>page(`document.documentElement.dataset.platform==='darwin'&&!!document.querySelector('.m-sheet textarea:read-write')`),'Mac editor ready',45)
 // Real packaged renderer, synthetic DOM composition and shortcut events.
 const editorState=()=>page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   return {platform:document.documentElement.dataset.platform,space:field?.closest('[data-space]')?.dataset.space,
     active:document.activeElement===field,room:!!field?.closest('[data-page=room]'),
     dialog:!!document.querySelector('dialog[open]'),modal:!!document.querySelector('[aria-modal=true]')}
 })()`)
 assert.equal(await page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   field.focus()
   field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'wei')
   field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:true}))
   return true
 })()`),true)
 await until(()=>page(`document.querySelector('.m-sheet textarea')?.value==='wei'`),'marked range',10)
 assert.equal(await page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'wei'}))
   field.blur()
   return true
 })()`),true)
 await pause(750)
 console.log('MAC_EDITOR_AFTER_BLUR',await editorState())
 assert.equal(await page(`document.querySelector('.m-sheet textarea')?.value===''`),true)
 console.log('MAC_MOUNTED_IMPLICIT_END_ON_BLUR_CANCELLED')
 const composing=await page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   field.focus()
   field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'雾里传来一声qi')
   field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:true}))
   const consumed=['f','s'].map(key=>!field.dispatchEvent(new KeyboardEvent('keydown',{key,metaKey:true,bubbles:true,cancelable:true})))
   return consumed
 })()`)
 console.log('MAC_PREEDIT_SHORTCUT_STATE',await editorState())
 assert.deepEqual(composing,[true,true])
 await pause(900)
 assert.equal(await page(`!document.querySelector('dialog[open]')&&document.querySelector('.m-sheet textarea')?.value==='雾里传来一声qi'`),true)
 assert.equal(await page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'雾里传来一声汽笛。')
   field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'汽笛。'}))
   return true
 })()`),true)
 await until(()=>page(`document.querySelector('.m-sheet textarea')?.value==='雾里传来一声汽笛。'`),'composition commit',15)
 console.log('MAC_MOUNTED_PREEDIT_SHORTCUTS_GUARDED')
 await pause(1500)
 await click('main.m-book .m-bar .m-bookmenu + small + button')
 await pause(800)
 await click('main.m-book .m-bar button:first-child')
 await click('button[data-mode="novel"]')
 const library=join(registry,'workspaces','ws-novel','library')
 await until(()=>readdirSync(library,{recursive:true}).some(f=>f.split(/[/\\\\]/).at(-2)==='chapters'&&f.endsWith('.json')&&JSON.parse(readFileSync(join(library,f),'utf8')).content==='雾里传来一声汽笛。'),'saved chapter on disk',14)
 console.log('SAVED_CHAPTER_ON_DISK')
 await until(()=>page(`document.querySelector('.m-sheet textarea')?.value==='雾里传来一声汽笛。'`),'reopen editor',45)
 assert.equal(await page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   field.focus()
   return !field.dispatchEvent(new KeyboardEvent('keydown',{key:'f',metaKey:true,bubbles:true,cancelable:true}))
 })()`),true)
 await until(()=>page(`document.activeElement.matches('dialog[open] input.m-fill')`),'Command-F focus',15)
 await enter('dialog[open] input.m-fill','汽笛')
 const search=ime=>page(`(()=>{
   const field=document.querySelector('dialog[open] input.m-fill')
   return [field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:${ime},bubbles:true,cancelable:true}))]
 })()`)
 assert.deepEqual(await search(true),[true])
 assert.deepEqual(await search(false),[false])
 await until(()=>page(`(()=>{
   const match=[...document.querySelectorAll('dialog[open] button.m-list')].find(el=>el.querySelector('small')?.textContent.includes('汽笛'))
   if(!match)return false
   match.click()
   return true
 })()`),'full text match',25)
 await until(()=>page(`(()=>{
   const field=document.querySelector('.m-sheet textarea')
   return !document.querySelector('dialog[open]')&&field?.value.slice(field.selectionStart,field.selectionEnd)==='汽笛'
 })()`),'selected matching text',15)
 console.log('MAC_MOUNTED_COMMAND_F_IME_SEARCH_SELECTION_OK')
 await click('main.m-book .m-bar button:first-child')
 await until(()=>page(`document.querySelectorAll('button[data-mode]').length===4`),'return from novel',45)
 console.log('NORMAL_CREATE_WRITE_REOPEN_OK')
 await page(`(()=>{document.querySelector('button[data-mode="roleplay"]').click();return true})()`)
 const child=await until(()=>page(`!![...document.body.children].find(el=>el.shadowRoot?.querySelector('[data-act="add"]'))`,true),'role view')
 console.log('ROLE_VIEW_OK',child)
 const created=await page(`(async()=>{
 const root=[...document.body.children].find(el=>el.shadowRoot?.querySelector('[data-act="add"]')).shadowRoot
 const click=a=>root.querySelector('[data-act="'+a+'"]').click()
 click('add')
 await new Promise(r=>setTimeout(r,300))
 root.querySelector('#book').value='0'
 root.querySelector('#book').dispatchEvent(new Event('change'))
 root.querySelector('#name').value='裴舟'
 click('confirmAdd')
 return true
 })()`,true)
 assert(created)
 const file=join(registry,'workspaces','ws-roleplay','friends','friends.json')
 await until(()=>existsSync(file)&&Object.values(JSON.parse(readFileSync(file,'utf8')).friends.people).some(p=>p.name==='裴舟'),'friend not saved')
 console.log('FRIEND_SAVED')
 const draft='云端试写。\n\n等船靠岸再见。'
 await until(()=>page(`!![...document.body.children].find(el=>el.shadowRoot?.querySelector('#draft'))`,true),'chat composer')
 const saved=await page(`(async()=>{
   const input=[...document.body.children].find(el=>el.shadowRoot?.querySelector('#draft')).shadowRoot.querySelector('#draft')
   input.focus()
   input.value=${JSON.stringify(draft)}
   input.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
   input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true}))
   const refused=await window.__maguaMacQuit(true)
   input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true}))
   input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,bubbles:true,composed:true}))
   const flushed=await window.__maguaMacQuit(true)
   const resumed=await window.__maguaMacQuit(false)
   return [refused,flushed,resumed,document.body.inert,input.value]
 })()`,true)
 assert.deepEqual(saved,[false,true,true,false,draft])
 const local=JSON.parse(readFileSync(file,'utf8')).friends
 assert.equal(Object.keys(local.people).length,1)
 assert(Object.values(local.drafts).includes(draft))
 console.log('MAC_MOUNTED_COMPOSITION_GUARD_AND_MULTILINE_DRAFT_OK')
 await page(`(()=>{[...document.body.children].find(el=>el.shadowRoot?.querySelector('[data-act="home"]')).shadowRoot.querySelector('[data-act="home"]').click();return true})()`,true)
 await until(async()=>!(await pages()).some(x=>x.url.includes('/companion/web/index.html'))&&await page(`document.querySelectorAll('button[data-mode]').length===4`),'return to card screen')
 await pause(3500)
 running()
 console.log('CHAT_RETURN_OK')
 await click('button[data-mode="novel"]')
 await until(()=>page(`document.querySelector('main.m-book .m-opening h1')?.textContent==='渡口测试'&&document.querySelector('main.m-book .m-opening p')?.textContent==='雾里传来一声汽笛。'`),'reopen book after leaving workspace',45)
 await click('main.m-book .m-opening [data-action="write"]')
 await until(()=>page(`document.querySelector('.m-sheet textarea')?.value==='雾里传来一声汽笛。'`),'chapter readback after switching',45)
 console.log('FROM_CHAT_BACK_TO_CHAPTER_OK')
 // Use the real IPC and renderer, including the save/drain guard. Never retry a creation on CDP timeout.
 assert(await page(`(()=>{
   window.maguaSnapshotProbe={pending:true}
   const snapshot=window.dshDesktopWorkspace.snapshot
   ;(async()=>{
     const original=await snapshot('list')
     if(original.error||original.active!=='ws-novel'||original.rows.length)throw Error()
     const saved=await snapshot('save')
     if(saved.error||saved.rows.length!==1)throw Error()
     const id=saved.rows[0].id
     if((await snapshot('verify',id)).error)throw Error()
     const restored=await snapshot('restore',id)
     const copies=restored.spaces.filter(s=>s.id.startsWith('copy-'))
     if(restored.active!==original.active||copies.length!==1||copies[0].ready)throw Error()
     window.maguaSnapshotProbe={copy:copies[0].id}
   })().catch(()=>{window.maguaSnapshotProbe={failed:true}})
   return true
 })()`))
 const copy=await until(()=>page('window.maguaSnapshotProbe?.pending?null:window.maguaSnapshotProbe'),'snapshot restore',60)
 assert.match(copy.copy,/^copy-[a-f0-9]{16}$/)
 for(const id of ['ws-novel',copy.copy]){
   const root=join(registry,'workspaces',id,'library')
   assert(readdirSync(root,{recursive:true}).some(f=>f.split('/').at(-2)==='chapters'&&f.endsWith('.json')&&JSON.parse(readFileSync(join(root,f),'utf8')).content==='雾里传来一声汽笛。'))
 }
 console.log('MAC_PACKAGED_SNAPSHOT_AND_SEPARATE_COPY_OK')
 writeFileSync(marker,registry,{flag:'wx',mode:0o600})
 }
}catch(e){
 console.log('Targets',(await pages()).map(x=>x.type+' '+x.url.split(/[?#]/)[0].split('/').at(-1).slice(0,50)))
 console.log(trace.split('\n').filter(l=>/failed|error|workspace|unknown/i.test(l)&&!/token|key=|passwor|Authorization/i.test(l)).slice(-10).map(l=>l.slice(0,165)))
 throw e
}finally{
 if(app.exitCode===null&&!app.signalCode){
  app.kill('SIGTERM')
  await Promise.race([once(app,'exit'),pause(5000)])
  if(app.exitCode===null&&!app.signalCode){
   const exited=once(app,'exit')
   app.kill('SIGKILL')
   await exited
  }
 }
}
