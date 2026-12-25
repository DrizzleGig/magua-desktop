// Run with Node on a disposable runner. Only the child with a brand new profile is interrupted.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'

assert.equal(process.platform,'darwin')
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
const electron=createRequire(import.meta.url)('electron')
const root=mkdtempSync(join(process.env.RUNNER_TEMP,'magua-index-'))
const src=join(import.meta.dirname,'../../../packages/magua/ui/src/client/desk')
// Bundle the renderer's real import graph, including the platform adapters.
const load=createRequire(import.meta.url)
const esbuild=load(load.resolve('esbuild',{paths:[import.meta.dirname,join(process.cwd(),'node_modules/.pnpm/esbuild@0.28.2')]}))
esbuild.buildSync({
  entryPoints:[join(src,'book-sync.ts')],outfile:join(root,'book-sync.js'),
  bundle:true,format:'esm',platform:'browser',target:'es2022',
})
writeFileSync(join(root,'index.html'),'<!doctype html><html lang="zh"><meta charset="utf-8"><body>Offline receipt check</body></html>')
writeFileSync(join(root,'preload.cjs'),`
  const {ipcRenderer,contextBridge}=require('electron')
  contextBridge.exposeInMainWorld('library',{
    platform: process.platform,
    create:ticket=>ipcRenderer.invoke('test:create',ticket),
    read:()=>ipcRenderer.invoke('test:read'),
    save:content=>ipcRenderer.invoke('test:write',content)
  })
`)
for(const phase of ['cut','reopen','again']){
  const proc=spawn(electron,[join(import.meta.dirname,'mac-index-probe.mjs'),root,phase],{
    stdio:['ignore','inherit','inherit'],timeout:90000,killSignal:'SIGKILL',
  })
  const [code,signal]=await once(proc,'exit')
  if(phase==='cut'){
    assert.equal(signal,'SIGKILL')
    assert.equal(readFileSync(join(root,'before-reply'),'utf8'),'created')
  }else{
    assert.equal(code,0)
    assert.equal(readFileSync(join(root,phase+'.ok'),'utf8'),'ok')
  }
  console.log('MAC_INDEX_PHASE_OK',phase,signal??code)
}
console.log('MAC_INDEX_CRASH_REUSED_CHAPTER_OK')
