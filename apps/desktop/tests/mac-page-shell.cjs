// This file is copied into a fresh throwaway directory by mac-page-recovery.
const {app,BrowserWindow,ipcMain,session} = require('electron')
const {join,basename} = require('node:path')
const {existsSync,readFileSync,writeFileSync,renameSync} = require('node:fs')
const {setTimeout:pause} = require('node:timers/promises')
const assert = require('node:assert/strict')
assert(basename(__dirname).startsWith('magua-page-'))
const data = JSON.parse(readFileSync(join(__dirname,'input.json'),'utf8'))
const {phase,part} = data
const file = name=>join(__dirname,phase+'.'+name)
const mark = name=>writeFileSync(file(name),'1',{flag:'wx'})
app.setPath('userData',join(__dirname,'profile'))
app.setPath('sessionData',join(__dirname,'profile'))
app.disableHardwareAcceleration()
async function wait(fn,label) {
  for(let i=0;i<220;i++) {
    if(await fn()) return
    await pause(50)
  }
  throw Error('timeout '+label)
}
async function check() {
  await app.whenReady()
  session.defaultSession.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!details.url.startsWith('file:///')}))
  const win = new BrowserWindow({show:false,webPreferences:{
    backgroundThrottling:false,contextIsolation:true,nodeIntegration:false,sandbox:true,preload:join(__dirname,'preload.cjs')
  }})
  const view = win.webContents
  const run = js=>view.executeJavaScript(js)
  let submissions = 0
  ipcMain.on('head',e=>{
    assert(e.sender===view && e.senderFrame===view.mainFrame)
    e.returnValue=data
  })
  ipcMain.handle('commit',async(e,x)=>{
    assert(e.sender===view && e.senderFrame===view.mainFrame)
    assert(['lost','ack'].includes(phase) && ++submissions===1)
    writeFileSync(file('tmp'),JSON.stringify(x))
    renameSync(file('tmp'),file('request'))
    await wait(()=>existsSync(file('ok')),'host receipt')
    return JSON.parse(readFileSync(file('receipt'),'utf8'))
  })
  await win.loadFile(join(__dirname,'index.html'))
  await run(`
    window.button=name=>[...document.querySelectorAll('button')].find(b=>b.textContent===name)
    window.area=()=>document.querySelector('textarea')
    window.command=(key,repeat=false)=>!area().dispatchEvent(new KeyboardEvent('keydown',{key,metaKey:true,repeat,bubbles:true,cancelable:true}))
    window.confirm=()=>true
    true
  `)
  const visible = name=>run('!!button('+JSON.stringify(name)+')')
  const click = async name=>{
    await wait(()=>visible(name),name)
    await run('button('+JSON.stringify(name)+').click()')
  }
  const held = ()=>run('window.inspect().then(state=>state.page?.text??null)')
  const cut = async()=>{
    mark('cut')
    await pause(60000)
    throw Error('expected parent interruption')
  }
  if(phase==='proposal') {
    const {header,pages,last}=data.preview
    const loaded = async index=>{
      await wait(()=>run('!!document.querySelector(".m-duo") && !button("checkProposal").disabled'),'proposal '+index)
      assert.equal(await run('document.querySelector(".m-duo article:last-child p").textContent'),pages[index].text)
    }
    await loaded(0)
    await click('nextPart')
    await wait(()=>visible('retry'),'stale proposal')
    assert(await run('button("checkProposal").disabled && !document.querySelector(".m-duo")'))
    await click('retry')
    await loaded(1)
    await click('chapterEnd')
    await loaded(last)
    assert.deepEqual(await run('window.reads'),[0,1,1,last])
    assert(await run('window.requested===undefined'))
    await click('checkProposal')
    assert.equal(await run('window.requested'),header.id)
    assert.equal(await held(),null)
    assert.equal(submissions,0)
    mark('done')
    return app.exit(0)
  }
  await wait(()=>run("!!document.querySelector('dialog[open] .m-paper')"),'page')
  if(phase==='history') {
    assert(await run("document.querySelector('.m-paper').textContent")===part.text)
    assert(!await visible('editPage') && !await visible('restorePage') && !await visible('savePage'))
    assert.equal(await held(),null)
  } else if(phase==='older'||phase==='full') {
    const label = phase==='older'?'pageOlder':'pageFullDraft'
    await wait(()=>run('document.body.textContent.includes('+JSON.stringify(label)+')'),label)
    assert(!await visible('restorePage') && !await visible('editPage'))
    await click('export')
    assert(await run('window.exported')===(phase==='older'?data.previous:'其他窗口'))
    if(phase==='older') {
      await click('discard')
      await wait(()=>visible('editPage'),'explicit discard')
      assert.equal(await held(),null)
    }
  } else {
    await click(phase==='lost'?'restorePage':'editPage')
    await wait(()=>run('!!area()'),'editor')
    const focus = ()=>run('area().focus(); area().setSelectionRange(area().value.length,area().value.length)')
    await focus()
    view.debugger.attach('1.3')
    const input = (method,params)=>view.debugger.sendCommand('Input.'+method,params)
    const markText = async text=>{
      await input('imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length})
      await wait(()=>run('area().value.endsWith('+JSON.stringify(text)+')'),'marked text')
    }
    if(phase==='marked'||phase==='draft') {
      assert.equal(await held(),null)
      if(phase==='marked') {
        await markText('du')
        const before = await held()
        assert(before===null,'unconfirmed IME text entered the page journal')
        for(const key of ['s','f']) assert(await run('command('+JSON.stringify(key)+')'))
        assert(!await visible('nextPart') && !await visible('prevPart'))
        await click('close')
        assert(await run('!!area()'))
        await run('area().blur()')
        await pause(120)
        assert.equal(await held(),null)
        assert(await run('area().value')===part.text.replace(/\r\n?/g,'\n'))
        await focus()
        await markText('kou')
        await run("window.dispatchEvent(new Event('pagehide'))")
        await pause(80)
        assert.equal(await held(),null)
        await run('area().blur()')
        await focus()
      } else {
        await markText('dukou')
        await input('insertText',{text:'渡口'})
        await wait(async()=>await held()===data.previous,'confirmed draft')
      }
      await markText('wei')
      assert(await run("command('s')&&command('f')"))
      assert(await held()===(phase==='draft'?data.previous:null))
      assert.equal(submissions,0)
      return cut()
    }
    if(phase==='lost') {
      assert(await held()===data.previous)
      assert(await run('area().value')===data.previous.replace(/\r\n?/g,'\n'))
    } else if(phase==='compete') {
      await run('window.compete()')
      await input('insertText',{text:'本窗口'})
      await wait(()=>run("document.body.textContent.includes('pageRisk')"),'competing journal')
      await click('export')
      assert(await run('window.exported')===part.text+'本窗口')
      assert.equal(await held(),'其他窗口')
      await run('window.full()')
    } else {
      assert.equal(phase,'ack')
      assert.equal(await held(),null)
      await input('insertText',{text:'灯'})
      await wait(async()=>await held()===part.text+'灯','new edit')
    }
    if(phase!=='compete') {
      assert(await run("command('s',true)"))
      assert.equal(submissions,0)
      assert(await run("command('s')"))
      await wait(()=>run('window.saved===true'),'one receipt')
      assert.equal(await run('window.receipts'),1)
      assert.equal(await held(),null)
      assert.equal(submissions,1)
    }
  }
  if(phase!=='ack') assert.equal(submissions,0)
  mark('done')
  app.exit(0)
}
check().catch(error=>{
  writeFileSync(file('error'),String(error.stack).slice(0,500))
  app.exit(1)
})
