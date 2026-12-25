// This CI-only, three-process smoke uses Electron's real Keychain provider.
import {app,safeStorage} from 'electron'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {modelStore} from '../resources/companion/device-files.mjs'
import {desktopSession} from '../resources/companion/account/session.mjs'
import {randomUUID} from 'node:crypto'

assert.equal(process.platform,'darwin')
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
const mode=process.argv.at(-1)
assert(['guest','reopen','signed-out'].includes(mode))
const root=process.env.MAGUA_KEYCHAIN_PROBE_ROOT
assert(root.startsWith(join(process.env.RUNNER_TEMP,'magua-keychain-')))
const port=Number(process.env.MAGUA_KEYCHAIN_PROBE_PORT)
assert(Number.isInteger(port)&&port>0&&port<=65535)
const partition=join(root,mode)
mkdirSync(partition,{recursive:true})
// Hosted Intel guests may have no accelerated display. Only the isolated
// probe uses software rendering. The mounted app keeps its native defaults.
if(mode==='signed-out')app.disableHardwareAcceleration()
app.setName('Magua Sandbox Probe')
app.setPath('userData',partition)
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
  const endpoint='http://127.0.0.1:'+port+'/account/v1'
  const accounts=join(root,'accounts')
  const device=modelStore(join(root,'roleplay'),safeStorage)
  const prefs=JSON.stringify({limit:0,paused:[]})
  if(mode==='guest'){
    const guest=await desktopSession(accounts,undefined,safeStorage,endpoint)
    assert.equal((await guest('register',{name:'sailor',password:randomUUID()})).restart,true)
    await device.save('synthetic-local-only',prefs)
  }else if(mode==='reopen'){
    const active=JSON.parse(readFileSync(join(accounts,'active.json'),'utf8'))
    const reopened=await desktopSession(accounts,active.uid,safeStorage,endpoint)
    assert.equal((await reopened('state')).name,'sailor')
    await reopened('sync',{mode:'novel',format:1,generation:0,records:[]})
    assert.equal(await device.status(),prefs)
    assert.equal(await device.key('@magua:on-device'),'synthetic-local-only')
    await device.forget()
    assert.equal((await reopened('logout')).restart,true)
  }else{
    assert.deepEqual(JSON.parse(readFileSync(join(accounts,'active.json'),'utf8')),{})
    const guest=await desktopSession(accounts,undefined,safeStorage,endpoint)
    assert.equal((await guest('state')).name,'')
    await assert.rejects(guest('sync',{mode:'novel',format:1,generation:0,records:[]}))
    assert.equal(await device.status(),'')
    assert.equal(await device.key('@magua:on-device'),undefined)
    const {checkRestoredChat}=await import('./mac-chat-restore.mjs')
    await checkRestoredChat(root,guest)
  }
  writeFileSync(join(root,mode+'.ok'),'ok',{flag:'wx',mode:0o600})
  console.log('MAC_KEYCHAIN_OK',mode)
  app.exit(0)
}).catch(error=>{
  console.error('Mac Keychain check failed',mode,error.name,mode==='signed-out'?error.message:'')
  app.exit(1)
})
