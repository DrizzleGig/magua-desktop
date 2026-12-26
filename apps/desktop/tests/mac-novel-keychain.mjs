// A loopback service is restarted in place. Only the fresh Electron processes open Keychain.
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {login} from '../../companion/account/client.mjs'
import {service} from '../../companion/account/server.mjs'
import {chapterStep,largeFixture} from './mac-novel-peer.mjs'

const native=process.platform==='darwin'
if(native){
  assert.equal(process.env.GITHUB_ACTIONS,'true')
  assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
}else{
  assert.equal(process.platform,'win32')
  assert.equal(process.env.MAGUA_DEV_ROLE,'Mac')
  assert(!process.env.GITHUB_ACTIONS)
  assert(!process.env.MAGUA_ACCOUNT_API)
}
const root=mkdtempSync(join(resolve(native?process.env.RUNNER_TEMP:process.env.MAGUA_TEST_HOME),'magua-novel-'))
mkdirSync(join(root,'profile'))
const password=randomUUID()
const handles=new Map()
const mock={
  isAsyncEncryptionAvailable:async()=>true,
  async encryptStringAsync(text){
    const key=randomUUID()
    handles.set(key,text)
    return Buffer.from(key)
  },
  async decryptStringAsync(data){return {result:handles.get(data.toString()),shouldReEncrypt:false}}
}
async function phase(step){
  const secret=step==='legacy'||step==='renew'?password:''
  if(native){
    const electron=createRequire(import.meta.url)('electron')
    const child=spawn(electron,[join(import.meta.dirname,'mac-novel-peer.mjs'),root,String(port),step],{
      env:{...process.env,MAGUA_TEST_SECRET:secret},stdio:['ignore','inherit','inherit'],
      timeout:90000,killSignal:'SIGKILL',
    })
    const [code]=await once(child,'close')
    assert.equal(code,0,step)
    assert.equal(readFileSync(join(root,step+'.ok'),'utf8'),'ok')
  }else await chapterStep(root,url,step,secret,mock)
  console.log(native?'MAC_ELECTRON_NOVEL_PHASE_OK':'WINDOWS_SIMULATED_NOVEL_PHASE_OK',step)
}
async function start(port,chapters,delta=false){
  const server=service(join(root,'test.sqlite'),{signup:true,chapters,delta}).listen(port,'127.0.0.1')
  await once(server,'listening')
  return server
}
async function stop(server){
  if(!server.listening)return
  const closed=once(server,'close')
  server.close()
  server.closeAllConnections()
  await closed
}
let server=await start(0,false)
const port=server.address().port
const url='http://127.0.0.1:'+port+'/account/v1'
try{
  await phase('legacy')
  await stop(server)
  server=await start(port,true)
  const peer=await login(url,'harbor09',password,false,{cache:null})
  const blank=()=>({mode:'novel',format:1,generation:0,records:[]})
  const first=(await peer.sync(blank(),randomUUID)).next
  assert.equal(first.records[0].units[0].text,'初稿的第一章')
  const originalIds=first.records[0].units.map(entry=>entry.id)
  first.records[0].units[0].text='另一台设备修改了第一章'
  first.records[0].units[0].revision++
  first.resume.revision=first.records[0].units[0].revision
  first.resume.cursor=4
  const updated=(await peer.sync(first,randomUUID)).next
  assert.equal(updated.online.rev,2)
  await phase('upgrade')
  await peer.revokeOthers()
  await phase('renew')
  await phase('edit')
  await phase('reopen')
  const cold=await login(url,'harbor09',password,false,{cache:null})
  const other=(await cold.sync(blank(),randomUUID)).next
  assert.equal(other.records.length,1)
  assert.equal(other.records[0].id,first.records[0].id)
  assert.deepEqual(other.records[0].units.map(entry=>entry.id),originalIds)
  assert.deepEqual(other.records[0].units.map(entry=>entry.text),['另一台设备修改了第一章','在原来的第二章续写'])
  assert.equal(other.resume.cursor,6)
  assert.equal(other.online.rev,4)
  await stop(server)
  server=await start(port,true,true)
  // A newly connected peer enables paged storage before the Mac reopens its old ticket.
  const writer=await login(url,'harbor09',password,false,{cache:null})
  const upgraded=(await writer.sync(blank(),randomUUID)).next
  upgraded.records[0].units[1].text=largeFixture(false)
  upgraded.records[0].units[1].revision++
  await writer.sync(upgraded,randomUUID)
  await phase('large')
  await phase('lost')
  await stop(server)
  server=await start(port,true,true)
  await phase('resume')
  await phase('final')
  const reader=await login(url,'harbor09',password,false,{cache:null})
  const verified=(await reader.sync(blank(),randomUUID)).next
  assert.equal(verified.records.length,1)
  assert.deepEqual(verified.records[0].units.map(entry=>entry.id),originalIds)
  assert.equal(verified.records[0].units[0].text,'另一台设备修改了第一章')
  assert(verified.records[0].units[1].text===largeFixture(true))
  assert.equal(verified.resume.cursor,6)
  console.log(native?'MAC_DELTA_RECEIPT_RESTART_OK':'WINDOWS_SIMULATED_DELTA_RECEIPT_RESTART_OK')
  console.log(native?'MAC_NOVEL_KEYCHAIN_PEER_READBACK_OK':'WINDOWS_SIMULATED_NOVEL_PEER_READBACK_OK')
}finally{
  await stop(server)
  handles.clear()
}
