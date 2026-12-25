// The service owns a disposable database in Node. Only Electron accesses Keychain.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {service} from '../../companion/account/server.mjs'
import {createRequire} from 'node:module'

assert.equal(process.platform,'darwin')
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
const electron=createRequire(import.meta.url)('electron')
const root=mkdtempSync(join(process.env.RUNNER_TEMP,'magua-keychain-'))
const server=service(join(root,'test.sqlite'),{signup:true}).listen(0,'127.0.0.1')
try{
  await once(server,'listening')
  for(const mode of ['guest','reopen','signed-out']){
    const app=spawn(electron,[join(import.meta.dirname,'mac-keychain-probe.mjs'),mode],{
      env:{...process.env,MAGUA_KEYCHAIN_PROBE_ROOT:root,MAGUA_KEYCHAIN_PROBE_PORT:String(server.address().port)},
      stdio:['ignore','inherit','inherit'],timeout:90000,killSignal:'SIGKILL',
    })
    const [code]=await once(app,'exit')
    assert.equal(code,0,mode+' Keychain probe did not finish')
    assert.equal(readFileSync(join(root,mode+'.ok'),'utf8'),'ok')
  }
}finally{server.close()}
