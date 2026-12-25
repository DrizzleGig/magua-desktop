// node --import tsx --test apps/desktop/tests/mac-profile-recovery.test.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {MacAccountTransition,openMacProfile,switchFromMacChat} from '../src/mac-account-lifecycle.ts'
import {macAccountId} from '../src/mac-workspace-command.ts'
import {desktopSession} from '../resources/companion/account/session.mjs'
import {service} from '../../companion/account/server.mjs'

async function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'mac-profile-test-'))
  const file=join(root,'active.json')
  const server=service(join(root,'isolated.sqlite'),{signup:true}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port+'/account/v1'
  const vault=new Map()
  const safe={
    locked:false,readFails:false,writeFails:false,
    async isAsyncEncryptionAvailable(){return !this.locked},
    async encryptStringAsync(text){
      if(this.writeFails)throw Error('device write failed')
      const handle=randomUUID()
      vault.set(handle,text)
      return Buffer.from(handle)
    },
    async decryptStringAsync(bytes){
      if(this.readFails)throw Error('device read failed')
      return {result:vault.get(bytes.toString()),shouldReEncrypt:false}
    }
  }
  const guest=await desktopSession(root,undefined,safe,url,'darwin')
  const credentials={name:'island',password:randomUUID()}
  await guest('register',credentials)
  const uid=macAccountId(file)
  const open=report=>desktopSession(root,uid,safe,url,'darwin',report)
  const profile=show=>openMacProfile({uid,file,unreadable:false,show,open})
  return {root,file,safe,open,profile,uid,url,credentials,vault}
}

test('locked Keychain and a transient read failure both retry in the original partition',async t=>{
  const {safe,profile,file,uid}=await setup(t)
  const original=readFileSync(file)
  safe.locked=true
  let attempts=0
  const result=await profile(async box=>{
    assert.deepEqual(readFileSync(file),original)
    assert.equal(box.defaultId,0)
    assert.equal(box.cancelId,1)
    if(!attempts){
      assert.deepEqual(box.buttons,['重试','退出麻瓜'])
      safe.locked=false
      safe.readFails=true
    }else{
      assert.match(box.detail,/权限/)
      safe.readFails=false
    }
    assert.ok(++attempts<=2)
    return {response:0}
  })
  assert.equal(attempts,2)
  assert.equal(result.kind,'opened')
  assert.deepEqual(await result.session('state'),{name:'island'})
  assert.equal(macAccountId(file),uid)
  assert.deepEqual(readFileSync(file),original)
})

test('quitting while locked leaves the same selector for the next launch',async t=>{
  const {safe,profile,file}=await setup(t)
  const original=readFileSync(file)
  safe.locked=true
  assert.deepEqual(await profile(async()=>({response:1})),{kind:'quit'})
  assert.deepEqual(readFileSync(file),original)
  safe.locked=false
  assert.equal((await profile(assert.fail)).kind,'opened')
})

test('expired offline access never starts the account and disconnect requires a second decision',async t=>{
  const {profile,file,vault}=await setup(t)
  for(const [handle,text] of vault)vault.set(handle,JSON.stringify({...JSON.parse(text),until:1}))
  const original=readFileSync(file)
  const answers=[2,0,1]
  const cancelled=await profile(async box=>{
    if(answers.length===2) assert.equal(box.cancelId,0)
    else assert.match(box.detail,/已过期/)
    return {response:answers.shift()}
  })
  assert.equal(cancelled.kind,'quit')
  assert.deepEqual(readFileSync(file),original)
  const replies=[2,1]
  const confirmed=await profile(async()=>({response:replies.shift()}))
  assert.equal(confirmed.kind,'relaunch')
  assert.equal(existsSync(file),false)
})

test('changing the selector during confirmation does not remove the newer profile',async t=>{
  const {file,safe,profile}=await setup(t)
  safe.readFails=true
  const replacement=JSON.stringify({uid:randomUUID(),sealed:'AA==',protection:'mac-keychain-v1'})
  let seen=0
  const result=await profile(async()=>{
    if(!seen++)return {response:2}
    writeFileSync(file,replacement)
    return {response:1}
  })
  assert.equal(result.kind,'relaunch')
  assert.equal(readFileSync(file,'utf8'),replacement)
})

test('a repaired selector at startup requires a new process before opening a Host',async t=>{
  const {file}=await setup(t)
  const old=readFileSync(file)
  writeFileSync(file,'{')
  const result=await openMacProfile({file,uid:undefined,unreadable:true,open:assert.fail,
    show:async()=>{writeFileSync(file,old);return {response:0}}})
  assert.equal(result.kind,'relaunch')
  assert.deepEqual(readFileSync(file),old)
})

test('failure to persist a rotated ticket leaves the prior ticket usable',async t=>{
  const {file,safe,profile}=await setup(t)
  const original=readFileSync(file)
  const read=safe.decryptStringAsync.bind(safe)
  safe.decryptStringAsync=async b=>({...await read(b),shouldReEncrypt:true})
  safe.writeFails=true
  assert.equal((await profile(async()=>({response:1}))).kind,'quit')
  assert.deepEqual(readFileSync(file),original)
  safe.writeFails=false
  assert.equal((await profile(assert.fail)).kind,'opened')
  assert.notDeepEqual(readFileSync(file),original)
})

test('a cancelled quit and a rejected draft save do not sign out the old window',async t=>{
  const {file,open,uid}=await setup(t)
  const current=await open()
  const events=[]
  const operation=new MacAccountTransition()
  let canQuit=false,canSave=false
  const change=()=>operation.run({
    current:()=>true,
    confirm:async()=>{events.push('confirm');return canQuit},
    freeze:async()=>{events.push('save');return canSave},
    change:async()=>{events.push('logout');return current('logout')},
    resume:assert.fail,
    restart:()=>events.push('restart')
  })
  assert.match((await change()).error,/取消/)
  assert.equal(operation.pending,false)
  canQuit=true
  assert.match((await change()).error,/保存/)
  assert.deepEqual(await current('state'),{name:'island'})
  assert.equal(macAccountId(file),uid)
  assert.equal(operation.pending,false)
  canSave=true
  assert.deepEqual(await change(),{restart:true})
  assert.equal(operation.pending,true)
  assert.equal(macAccountId(file),undefined)
  assert.deepEqual(events,['confirm','confirm','save','confirm','save','logout','restart'])
})

test('wrong password, failed credential write, and a duplicate click cannot freeze the guest editor',async t=>{
  const {file,credentials,open,root,url,safe}=await setup(t)
  const original=readFileSync(file)
  await (await open())('logout')
  const guest=await desktopSession(root,undefined,safe,url,'darwin')
  const change=new MacAccountTransition()
  let unfreezes=0
  const attempt=password=>change.run({
    current:()=>true,confirm:async()=>true,freeze:async()=>true,
    change:()=>guest('login',{name:credentials.name,password}),
    resume:async()=>{unfreezes++},restart:()=>{}
  })
  const failed=attempt(randomUUID())
  assert.match((await attempt(credentials.password)).error,/稍候/)
  await assert.rejects(failed,/密码/)
  safe.writeFails=true
  await assert.rejects(attempt(credentials.password),/device write failed/)
  assert.equal(unfreezes,2)
  assert.equal(macAccountId(file),undefined)
  safe.writeFails=false
  assert.equal((await attempt(credentials.password)).restart,true)
  assert.equal(macAccountId(file),JSON.parse(original).uid)
})

test('a workspace change during save thaws the old editor without changing the account',async()=>{
  let valid=true,thawed=false
  const change=new MacAccountTransition()
  const result=await change.run({confirm:async()=>true,current:()=>valid,
    freeze:async()=>{valid=false;return true},change:assert.fail,
    resume:async()=>{thawed=true},restart:assert.fail})
  assert(result.error)
  assert(thawed)
  assert(!change.pending)
})

test('a workspace menu switch drains the chat view first and thaws it on cancellation',async()=>{
  const events=[]
  let saved=false
  const swap=()=>switchFromMacChat({
    active:()=>true,
    guard:async freeze=>{events.push(freeze?'save':'resume');return saved},
    switchWorkspace:async()=>{events.push('switch');return false}
  })
  assert.equal(await swap(),false)
  saved=true
  assert.equal(await swap(),false)
  assert.deepEqual(events,['save','resume','save','switch','resume'])
})

test('no switch during chat startup or while a different chat replaces the old one',async()=>{
  assert.equal(await switchFromMacChat({guard:undefined,active:()=>true,switchWorkspace:assert.fail}),false)
  let live=true
  assert.equal(await switchFromMacChat({
    guard:async freeze=>{assert(freeze);live=false;return true},active:()=>live,switchWorkspace:assert.fail
  }),false)
})

test('a failed workspace load can be retried without losing the composer',async()=>{
  let frozen=false
  await assert.rejects(switchFromMacChat({
    active:()=>true,guard:async value=>{frozen=value;return true},
    switchWorkspace:async()=>{throw Error('host could not open')}
  }),/host could not open/)
  assert(!frozen)
})
