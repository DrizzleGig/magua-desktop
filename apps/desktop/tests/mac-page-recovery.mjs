// Exercise the page UI and its real IndexedDB journal across disposable Electron
// processes. The file handshake lets us cut the process after a durable write
// but before an IPC reply. No existing library or account is opened.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { NovelLibrary } from '../../../packages/magua/novel-core/src/store.ts'

const local = process.platform === 'win32' && process.argv.includes('--windows-simulation')
if (!local) {
  assert.equal(process.platform, 'darwin')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.GITHUB_REPOSITORY, 'DrizzleGig/magua-desktop')
}
const electron = local ? process.env.MAGUA_PAGE_QA_ELECTRON : createRequire(import.meta.url)('electron')
assert(electron && existsSync(electron))
const dir = mkdtempSync(join(local ? process.env.MAGUA_TEST_HOME : process.env.RUNNER_TEMP, 'magua-page-'))
const library = join(dir, 'library')
for (const sub of ['profile', 'home', 'temp', 'roaming', 'local']) mkdirSync(join(dir, sub))
const ui = resolve('packages/magua/ui')
const esbuild = createRequire(join(ui, 'package.json'))('esbuild')
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const desk = join(ui, 'src/client/desk')
const source = read(join(desk, 'Manuscript.tsx'))
function section(text, start, end) {
  const i = text.indexOf(start)
  const j = text.indexOf(end, i + start.length)
  assert(i >= 0 && j > i, start)
  return text.slice(i, j)
}
// Keep the production component private. Only its outer desk, labels, file
// picker and host transport are fixtures. Use the real modal and draft store.
const renderer = `
  import {useEffect,useRef,useState,useLayoutEffect,useMemo} from 'react'
  import {createRoot} from 'react-dom/client'
  import {chapterField,reviewPage} from './windows-chapter-view.ts'
  import {pageJournal,manuscriptDraft} from './branchDraft.ts'
  import {addLeaveGuard} from '../workspace/leave-guard.ts'
  const useDesk=()=>({w:new Proxy({},{get:(_,key)=>String(key)})})
  const Tool=({run})=><button onClick={run}>close</button>
  const download=(_,text)=>{window.exported=text}
  ${section(source,'const windowsDesktop =','const notifySave')}
  const notifySave=()=>{window.receipts++}
  window.receipts=0
  ${section(read(join(desk,'Foundation.tsx')),'export function Dialog','export function NameForm')}
  ${section(source,'async function loadPage','export type Session')}
  ${section(source,'function PageReader','function ReviewColumns')}
  const {row,part,history,preview}=window.fixture.head()
  const root='isolated-test'
  window.inspect=async()=>await pageJournal(root,row)
  window.full=async()=>await manuscriptDraft(row,{put:'整章恢复'})
  window.compete=async()=>await pageJournal(root,row,{next:{token:'independent',index:part.index,
    revision:row.revision,tag:part.tag,text:'其他窗口'}})
  const render=createRoot(document.querySelector('main'))
  const initial={row,part}
  const save=async(b,c,edit)=>window.fixture.commit({b,c,edit})
  const read=async(b,c,r,index,h)=>{
    if(b!==row.bookId||c!==row.id||r!==row.revision||h!==history||index!==part.index)throw Error('wrong preview')
    return part
  }
  if (preview) {
    window.reads=[]
    const load=async (item,page)=>{
      const part=preview.pages[page]
      if (item!==preview.header || !part) throw Error('unexpected proposal request')
      window.reads.push(page)
      // A stale reply must never enable the full review action.
      return page===1&&window.reads.length===2 ? {...part,tag:'stale'} : part
    }
    render.render(<ProposalPages current="正文" rows={[preview.header]} read={load}
      full={item=>{window.requested=item.id}} pending={false}/>)
  } else render.render(<PageReader row={row} root={root} history={history} read={read}
    initial={history?undefined:initial} close={()=>{}} save={history?undefined:save}
    saved={()=>{window.saved=true}}/>)
`
esbuild.buildSync({
  stdin:{contents:renderer,resolveDir:desk,loader:'tsx'}, jsx:'automatic',
  outfile:join(dir,'ui.js'),bundle:true,platform:'browser',target:'es2022',
})
const capture = section(read('apps/desktop/src/preload-app.ts'), '    let marked: EventTarget', '  syncWindowsAppearance()')
assert(capture.includes('e.stopImmediatePropagation()'))
const preload = esbuild.transformSync('if (true){' + capture, {loader:'ts'}).code
writeFileSync(join(dir,'preload.cjs'), `
  const {ipcRenderer,contextBridge}=require('electron')
  contextBridge.exposeInMainWorld('fixture',{head:()=>ipcRenderer.sendSync('head'),commit:x=>ipcRenderer.invoke('commit',x)})
  ${preload}
`)
writeFileSync(join(dir,'index.html'), '<!doctype html><html data-platform="darwin"><meta charset="utf-8"><main data-space="novel"></main><script src="ui.js"></script></html>')
copyFileSync(join(import.meta.dirname,'mac-page-shell.cjs'),join(dir,'main.cjs'))
writeFileSync(join(dir,'package.json'),JSON.stringify({name:'magua-page-test',version:'1.0.0',main:'main.cjs'}))

const lib = await NovelLibrary.open(library)
const {id:b} = await lib.createBook({title:'山风'})
const {id:c} = await lib.createChapter(b,{title:'初春'})
const original = '春'.repeat(32767)+'🌊\r\n'+'远山近水，白云悠悠。\r\n'.repeat(94000)+'终'
await lib.writeChapter(b,c,{content:original,baseRevision:1,source:'author'})
const pinned = await lib.inspectPage(b,c,2,1,0)
assert(pinned.text.startsWith('🌊\r\n'))
let expected = original
let revision = 2
for (const phase of ['marked','draft','lost','older','history','ack','proposal','compete','full']) {
  const cold = await NovelLibrary.open(library)
  const rows = await cold.listChapters(b)
  assert.equal(rows.length,1)
  const [row] = rows
  assert.equal(row.revision,revision)
  assert((await cold.readChapter(b,c)).content === expected)
  const history = phase === 'history' ? 2 : 0
  const part = await cold.inspectPage(b,c,revision,history?0:1,history)
  if (history) {
    assert.equal(part.tag,'')
    assert(part.text === original.slice(0,pinned.start))
  }
  let preview
  if (phase==='proposal') {
    const content='船'.repeat(32767)+'🌊\r\n'+'海风"\\\t吹过。\r\n'.repeat(54000)+'尾'
    const draft=await cold.proposeDraft(b,c,{baseRevision:revision,content})
    const reopened=await NovelLibrary.open(library)
    const [header]=await reopened.proposalIndex(b,c,revision)
    assert(header.id===draft.id && header.size===content.length && JSON.stringify(header).length<1024)
    const load=(page,tag=header.tag)=>reopened.readProposalPage(b,c,draft.id,revision,page,tag)
    await assert.rejects(load(0,'stale'))
    const last=Math.ceil(header.size/32768)-1
    const pages={}
    for (const i of [0,1,last]) {
      const page=await load(i)
      assert(page.text===content.slice(page.start,page.end))
      pages[i]=page
    }
    assert(pages[0].end===pages[1].start && pages[1].text.startsWith('🌊\r\n'))
    assert(pages[last].end===content.length)
    preview={header,pages,last}
  }
  writeFileSync(join(dir,'input.json'),JSON.stringify({row,part,history,phase,preview,previous:pinned.text+'渡口'}))
  const env = {
    ...Object.fromEntries(['SystemRoot','ComSpec','WINDIR','PATH','PATHEXT','ProgramFiles','ProgramFiles(x86)','ProgramData','LANG','TMPDIR','__CF_USER_TEXT_ENCODING'].map(k=>[k,process.env[k]])),
    APPDATA:join(dir,'roaming'),LOCALAPPDATA:join(dir,'local'),HOME:join(dir,'home'),USERPROFILE:join(dir,'home'),
    TMP:join(dir,'temp'),TEMP:join(dir,'temp'),DSH_HOME:join(dir,'home','dsh'),MAGUA_ACCOUNT_API:'',DSH_TELEMETRY_DISABLED:'1',
  }
  const proc = spawn(electron,['--user-data-dir='+join(dir,'profile'),'--disable-background-networking','--no-first-run',dir],
    {env,cwd:dir,windowsHide:true,timeout:90000,killSignal:'SIGKILL',stdio:['ignore','inherit','inherit']})
  const done = once(proc,'exit')
  const file = name=>join(dir,phase+'.'+name)
  const cut = ['marked','draft','lost'].includes(phase)
  let wrote = false
  try {
    while (proc.exitCode===null && proc.signalCode===null) {
      if (!wrote && existsSync(file('request'))) {
        assert(['lost','ack'].includes(phase))
        const request = JSON.parse(read(file('request')))
        const {edit} = request
        assert(request.b===b && request.c===c && edit.baseRevision===revision)
        const suffix = phase==='lost'?'渡口':'灯'
        assert(edit.text===part.text+suffix)
        const receipt = await cold.writeChapterPage(b,c,edit)
        expected=expected.slice(0,part.end)+suffix+expected.slice(part.end)
        assert.equal(receipt.chapter.revision,++revision)
        assert((await (await NovelLibrary.open(library)).readChapter(b,c)).content===expected)
        wrote=true
        if (phase==='lost') break
        writeFileSync(file('receipt'),JSON.stringify(receipt))
        writeFileSync(file('ok'),'1')
      }
      if (cut && existsSync(file('cut'))) break
      await pause(45)
    }
  } finally {
    if (proc.exitCode===null && proc.signalCode===null) proc.kill('SIGKILL')
  }
  const [code,signal]=await done
  if (existsSync(file('error'))) throw Error(read(file('error')).slice(0,500))
  assert.equal(wrote,phase==='lost'||phase==='ack')
  if (cut) {
    assert(phase==='lost'?wrote:existsSync(file('cut')))
    if (local) assert.notEqual(code,0)
    else assert.equal(signal,'SIGKILL')
  } else {
    assert.equal(code,0)
    assert(existsSync(file('done')))
  }
  console.log('MAC_PAGE_PHASE_OK',process.platform,process.arch,phase,revision)
}
assert.equal(revision,4)
console.log('MAC_PAGE_COLD_REOPEN_OK',revision,expected.length)
