// Run on Windows with the workspace's Playwright and an isolated headless Edge.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {service} from '../../companion/account/server.mjs'
import {login} from '../../companion/account/client.mjs'
import {desktopSession} from '../resources/companion/account/session.mjs'
import {empty} from '../../companion/friends/library.mjs'

const {chromium}=createRequire(new URL('../../web/package.json',import.meta.url))('playwright')
const root=mkdtempSync(join(tmpdir(),'magua-mac-edge-'))
const file=join(root,'friends.json')
const state=()=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null
const chat=()=>({mode:'roleplay',format:1,generation:0,records:[],friends:empty()})
const id=()=>randomUUID().replaceAll('-','')
const vault=new Map()
const safe={isAsyncEncryptionAvailable:async()=>true,
  async encryptStringAsync(text){const name=id();vault.set(name,text);return Buffer.from(name)},
  async decryptStringAsync(bytes){return {result:vault.get(bytes.toString()),shouldReEncrypt:false}}}
const server=service(join(root,'local.sqlite'),{signup:true}).listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try{
  const url='http://127.0.0.1:'+server.address().port+'/account/v1'
  const name='sailor',password=randomUUID()
  const guest=await desktopSession(root,undefined,safe,url,'darwin')
  await guest('register',{name,password})
  const uid=JSON.parse(readFileSync(join(root,'active.json'),'utf8')).uid
  const pc=await desktopSession(root,uid,safe,url,'darwin')
  const phone=await login(url,name,password)
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:1040,height:690}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  let exited=false,failSave=false,syncAttempts=0
  await page.exposeFunction('bridge',async m=>{
    switch(m.op){
      case 'state':return pc('state')
      case 'load':return state()?JSON.stringify(state()):null
      case 'modelStatus':return ''
      case 'sync':syncAttempts++;return pc('sync',m.payload)
      case 'save':{
        if(failSave)throw Error('synthetic disk error')
        assert.equal(m.base,state()?.generation||0)
        assert.equal(JSON.parse(m.text).generation,m.base+1)
        writeFileSync(file,m.text)
        return 'ok'
      }
      case 'exit':exited=true;return 'ok'
      default:throw Error('Unexpected operation '+m.op)
    }
  })
  await page.addInitScript(()=>{
    window.MaguaNative={macOS:true,windows:false,deviceCredentials:()=>true,isCompanion:()=>true,postMessage:raw=>{
      const m=JSON.parse(raw)
      window.bridge(m).then(v=>window.maguaResult(m.id,true,v),()=>window.maguaResult(m.id,false,'本机拦截'))
    }}
  })
  await page.goto(new URL('../resources/companion/web/index.html',import.meta.url).href)
  const act=k=>page.locator('[data-act="'+k+'"]').first().click()
  await act('add')
  await page.locator('#book').selectOption('0')
  await page.locator('#name').fill('林溪')
  await act('confirmAdd')
  const field=page.locator('#draft')
  await field.fill('周五带蓝伞')
  await field.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true}))
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,composed:true}))
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true}))
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,bubbles:true,composed:true}))
  })
  assert.equal(await field.inputValue(),'周五带蓝伞')
  await field.press('Shift+Enter')
  assert.equal(await field.inputValue(),'周五带蓝伞\n')
  await field.press('Enter')
  const wait=async fn=>{
    for(let n=0;n<100;n++){
      const value=await fn()
      if(value)return value
      await new Promise(resolve=>setTimeout(resolve,150))
    }
    throw Error('Expected saved state did not arrive')
  }
  const room=db=>db&&Object.values(db.friends.rooms)[0]
  await wait(()=>room(state())?.messages.some(m=>m[1]==='周五带蓝伞'))
  await field.blur()
  const phoneData=await wait(async()=>{
    const db=(await phone.sync(chat(),id))?.next
    if(room(db)?.messages.some(m=>m[1]==='周五带蓝伞'))return db
  })
  assert.equal(room(phoneData).messages.filter(m=>m[1]==='周五带蓝伞').length,1)
  console.log('EDGE_IME_AND_AUTO_UPLOAD_OK')
  room(phoneData).memo='周五的蓝伞'
  room(phoneData).messages.push(['self','周五见',id()])
  phoneData.friends.nickname='小舟Phone'
  await phone.sync(phoneData,id)
  const beforeWake=syncAttempts
  await page.evaluate(()=>window.dispatchEvent(new Event('magua:mac-resume')))
  await wait(()=>room(state())?.memo==='周五的蓝伞')
  assert(syncAttempts>beforeWake)
  assert.equal(state().friends.nickname,'小舟Phone')
  await page.getByText('周五见',{exact:true}).first().waitFor()
  console.log('EDGE_AUTOMATIC_RETURN_AND_DISK_OK')
  // A network update must not take a reader from an earlier line to the newest message.
  const latest=(await phone.sync(chat(),id)).next
  const partner=Object.keys(latest.friends.people)[0]
  for(let index=0;index<96;index++)room(latest).messages.push([partner,'合成来信 '+index,id()])
  const sent=(await phone.sync(latest,id)).next
  const wake=()=>page.evaluate(()=>window.dispatchEvent(new Event('magua:mac-resume')))
  await wake()
  await page.getByText('合成来信 95',{exact:true}).first().waitFor({state:'attached'})
  const messages=page.locator('#messages')
  const bottom=()=>messages.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight)
  assert(await bottom()<24,'readers at the latest line should stay there')
  await page.setViewportSize({width:965,height:560})
  await messages.evaluate(el=>{el.scrollTop=Math.round(el.scrollHeight*.28)})
  const reading=()=>messages.evaluate(el=>{
    const top=el.getBoundingClientRect().top
    const row=[...el.querySelectorAll('.message')].find(m=>m.getBoundingClientRect().bottom>top+1)
    return {line:row?.querySelector('.bubble')?.textContent,offset:Math.round(row.getBoundingClientRect().top-top)}
  })
  const before=await reading()
  if(process.env.MAGUA_EDGE_EVIDENCE)await messages.screenshot({path:join(process.env.MAGUA_EDGE_EVIDENCE,'reading-before.png')})
  assert(before.line&&await bottom()>400)
  room(sent).messages.push([partner,'新消息到了',id()])
  const appended=(await phone.sync(sent,id)).next
  await wake()
  await page.getByText('新消息到了',{exact:true}).first().waitFor({state:'attached'})
  const after=await reading()
  if(process.env.MAGUA_EDGE_EVIDENCE)await messages.screenshot({path:join(process.env.MAGUA_EDGE_EVIDENCE,'reading-after.png')})
  assert.equal(after.line,before.line,'background sync should keep the same line visible')
  assert(Math.abs(after.offset-before.offset)<=2,'avoid jumping within the visible line')
  console.log('MAC_READING_OFFSET_DELTA_PX',after.offset-before.offset)
  await messages.evaluate(el=>{el.scrollTop=el.scrollHeight})
  room(appended).messages.push([partner,'继续跟随',id()])
  await phone.sync(appended,id)
  await wake()
  await page.getByText('继续跟随',{exact:true}).first().waitFor({state:'attached'})
  assert(await bottom()<24)
  console.log('MAC_HISTORY_SCROLL_AND_NEWEST_FOLLOW_OK')
  await page.reload()
  await page.getByText('周五见',{exact:true}).first().waitFor()
  failSave=true
  await page.locator('#draft').fill('待重试草稿')
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(true)),false)
  assert.equal(await page.evaluate(()=>document.body.inert),false)
  assert.equal(await page.locator('#draft').inputValue(),'待重试草稿')
  assert(!exited)
  failSave=false
  const lines='断网草稿\n第二行，未发送。\n\n保留空行'
  await page.locator('#draft').fill(lines)
  await page.locator('#draft').evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true})))
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(true)),false)
  assert.equal(await page.locator('#draft').inputValue(),lines)
  await page.locator('#draft').evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true})))
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(true)),true)
  assert(Object.values(state().friends.drafts).includes(lines))
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(false)),true)
  assert.equal(await page.evaluate(()=>document.body.inert),false)
  await page.reload()
  await page.locator('#draft').waitFor()
  assert.equal(await page.locator('#draft').inputValue(),lines)
  console.log('EDGE_QUIT_FLUSH_AND_RESTORE_OK')
  await page.keyboard.press('Meta+BracketLeft')
  await wait(()=>exited)
  assert.deepEqual(errors,[])
  console.log('EDGE_REOPEN_AND_COMMAND_BACK_OK')
}finally{
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
