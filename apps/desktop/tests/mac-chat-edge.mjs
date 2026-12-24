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
  let exited=false,failSave=false
  await page.exposeFunction('bridge',async m=>{
    switch(m.op){
      case 'state':return pc('state')
      case 'load':return state()?JSON.stringify(state()):null
      case 'modelStatus':return ''
      case 'sync':return pc('sync',m.payload)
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
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await wait(()=>room(state())?.memo==='周五的蓝伞')
  assert.equal(state().friends.nickname,'小舟Phone')
  await page.getByText('周五见',{exact:true}).first().waitFor()
  console.log('EDGE_AUTOMATIC_RETURN_AND_DISK_OK')
  await page.reload()
  await page.getByText('周五见',{exact:true}).first().waitFor()
  failSave=true
  await page.locator('#draft').fill('待重试草稿')
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(true)),false)
  assert.equal(await page.evaluate(()=>document.body.inert),false)
  assert.equal(await page.locator('#draft').inputValue(),'待重试草稿')
  assert(!exited)
  failSave=false
  await page.locator('#draft').fill('断网草稿')
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(true)),true)
  assert(Object.values(state().friends.drafts).includes('断网草稿'))
  assert.equal(await page.evaluate(()=>window.__maguaMacQuit(false)),true)
  assert.equal(await page.evaluate(()=>document.body.inert),false)
  await page.reload()
  await page.locator('#draft').waitFor()
  assert.equal(await page.locator('#draft').inputValue(),'断网草稿')
  console.log('EDGE_QUIT_FLUSH_AND_RESTORE_OK')
  await page.keyboard.press('Meta+BracketLeft')
  await wait(()=>exited)
  assert.deepEqual(errors,[])
  console.log('EDGE_REOPEN_AND_COMMAND_BACK_OK')
}finally{
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
