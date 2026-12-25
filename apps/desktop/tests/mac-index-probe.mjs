// The persistent Electron partition is real. A tiny fixture models the book Host's create/write boundary.
import {app,BrowserWindow,ipcMain} from 'electron'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import assert from 'node:assert/strict'

assert.equal(process.platform,'darwin')
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
const [root,phase]=process.argv.slice(-2)
assert.equal(dirname(root),join(process.env.RUNNER_TEMP,'.').replace(/\/$/,''))
assert(basename(root).startsWith('magua-index-'))
assert(['cut','reopen','again'].includes(phase))
const file=join(root,'chapter.json')
const read=()=>JSON.parse(readFileSync(file,'utf8'))
app.setName('Magua Index Probe')
app.setPath('userData',root)
app.setPath('sessionData',root)
app.disableHardwareAcceleration()
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{
    sandbox:true,contextIsolation:true,partition:'persist:isolated-novel',preload:join(root,'preload.cjs'),
  }})
  const view=win.webContents
  const handle=(name,fn)=>ipcMain.handle('test:'+name,(event,...args)=>{
    assert.equal(event.sender,view)
    assert.equal(event.senderFrame,view.mainFrame)
    return fn(...args)
  })
  handle('read',()=>existsSync(file)?read():null)
  handle('create',ticket=>{
    assert.equal(phase,'cut','attempted to create a duplicate after restart')
    assert.match(ticket,/^[0-9a-f-]{36}$/)
    const data={id:'b'.repeat(32),bookId:'a'.repeat(32),revision:1,title:'渡口',content:'',syncReceipt:ticket}
    writeFileSync(file,JSON.stringify(data),{flag:'wx',flush:true})
    writeFileSync(join(root,'before-reply'),'created',{flag:'wx',flush:true})
    process.kill(process.pid,'SIGKILL')
  })
  handle('write',content=>{
    const current=read()
    assert.equal(current.revision,1)
    assert.equal(phase,'reopen')
    const saved={...current,revision:2,content}
    writeFileSync(file,JSON.stringify(saved),{flush:true})
    return saved
  })
  await win.loadFile(join(root,'index.html'))
  const result=await view.executeJavaScript(`(async()=>{
    const {syncBooks}=await import('./book-sync.js')
    const lib=window.library
    document.documentElement.dataset.platform=lib.platform
    const book='a'.repeat(32),remote='d'.repeat(32)
    const first={id:'c'.repeat(32),bookId:book,revision:1,title:'雾',content:'灯亮了。'}
    const status=await syncBooks({
      store:localStorage,canApply:()=>true,
      books:{
        listBooks:async()=>[{id:book,title:'海岸'}],
        listChapters:async()=>[first,await lib.read()].filter(Boolean),
        readChapter:async(_b,c)=>c===first.id?first:lib.read(),
        createChapter:async(_b,_title,ticket)=>lib.create(ticket),
        writeChapter:async(_b,_id,text)=>lib.save(text),
      },
      exchange:async()=>({updated:true,conflict:false,next:{
        mode:'novel',online:{rev:1,hashes:{}},
        records:[{id:book,title:'海岸',current:remote,units:[
          {id:first.id,name:first.title,text:first.content,revision:1,notes:''},
          {id:remote,name:'渡口',text:'小船靠岸。',revision:1,notes:''}
        ]}]
      }})
    })
    const index=JSON.parse(localStorage.getItem('magua.author.sync.v1'))
    return [lib.platform,status,Object.keys(index.units).length,index.units['b'.repeat(32)].remote,!!index.creating]
  })()`)
  assert.deepEqual(result,['darwin','updated',2,'d'.repeat(32),false])
  assert.equal(read().content,'小船靠岸。')
  assert.equal(read().revision,2)
  writeFileSync(join(root,phase+'.ok'),'ok',{flag:'wx'})
  app.exit(0)
}).catch(error=>{console.error('Index probe failed',error.message);app.exit(1)})
