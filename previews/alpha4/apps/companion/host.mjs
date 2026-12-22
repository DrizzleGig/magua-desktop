// Isolated Windows preview. It never opens the desktop release profile or its book library.
import {app,BrowserWindow,ipcMain,dialog,screen,safeStorage,nativeImage} from 'electron'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {mkdirSync,readFileSync,writeFileSync,existsSync,renameSync,readdirSync,unlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {fillDraft} from './dsh.mjs'
import {readCompletion} from './stream.mjs'

const base=fileURLToPath(new URL('.',import.meta.url))
const data=resolve(process.env.MAGUA_TEST_HOME||join(app.getPath('appData'),'MaguaCompanionTest'))
const url=process.env.MAGUA_ENDPOINT||'http://127.0.0.1:43127/v1'
if(!/^https:\/\/[^/?#@]+\/v1$/.test(url)&&!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(url))throw Error('需要 HTTPS 服务')
const index=pathToFileURL(join(base,'web','index.html')).href
const qr=createRequire(import.meta.url)('./qrcode.cjs')
let active, panel, readChapter
const devicePath=join(data,'installation')
/** Only short-lived relay sessions can be remembered. Bind each to the configured test endpoint. */
function sessionVault(m){
  const file=join(data,'session.bin')
  if(m.op==='forget'){
    if(existsSync(file))unlinkSync(file)
    return 'ok'
  }
  if(m.op==='remembered')return existsSync(file)?'yes':null
  if(!safeStorage.isEncryptionAvailable())throw Error()
  if(m.op==='remember'){
    if(typeof m.token!=='string'||!/^[a-zA-Z0-9_-]{32}$/.test(m.token))throw Error()
    mkdirSync(data,{recursive:true})
    const tmp=file+'.'+randomUUID()
    writeFileSync(tmp,safeStorage.encryptString(JSON.stringify({url,token:m.token})),{flush:true,flag:'wx'})
    renameSync(tmp,file)
    return 'ok'
  }
  const saved=JSON.parse(safeStorage.decryptString(readFileSync(file)))
  if(saved.url!==url)throw Error()
  return saved.token
}
function instanceId(){
  mkdirSync(data,{recursive:true})
  if(!existsSync(devicePath))writeFileSync(devicePath,randomUUID(),{flag:'wx'})
  return readFileSync(devicePath,'utf8')
}
async function remote(request,activation){
  if(existsSync(join(base,'public-test.txt')))throw Error('公开测试版仅支持本机使用')
  if(existsSync(join(base,'windows.sealed'))){
    return (await import('./private-link.mjs')).request(data,safeStorage,activation,request)
  }
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),
    redirect:'error',signal:AbortSignal.timeout(8000)})
  return r.json()
}
function store({mode,vault,op,text,base:expected}){
  if(!['novel','fanfic','roleplay','creative'].includes(mode)||vault!==undefined&&!/^[a-f0-9-]{36}$/.test(vault))throw Error()
  const dir=join(data,'shelves',vault||'guest',mode), file=join(dir,'shelf.json')
  const raw=existsSync(file)?readFileSync(file,'utf8'):null
  if(op==='load')return raw
  const next=JSON.parse(text)
  if((raw===null?0:JSON.parse(raw).generation)!==expected||next.generation!==expected+1||next.mode!==mode||Buffer.byteLength(text)>8388608)throw Error()
  mkdirSync(dir,{recursive:true})
  const temp=file+'.'+randomUUID()
  writeFileSync(temp,text,{flag:'wx',flush:true})
  renameSync(temp,file)
  return 'ok'
}
// Keep recovered drafts separate from all manuscript shelves, including the test novel.
function archiveFolder(uid){
  if(typeof uid!=='string'||!/^[a-f0-9-]{36}$/.test(uid)||!safeStorage.isEncryptionAvailable())throw Error()
  return join(data,'draft-copies',uid,'novel')
}
function keepDraft(uid,job,chapter){
  if(!/^[a-f0-9-]{36}$/.test(job))throw Error()
  const dir=archiveFolder(uid)
  mkdirSync(dir,{recursive:true})
  const file=join(dir,job+'.draft')
  const record=JSON.stringify({...chapter,at:Date.now()})
  writeFileSync(file,safeStorage.encryptString(record),{flag:'wx',flush:true})
  if(safeStorage.decryptString(readFileSync(file))!==record)throw Error()
}
async function archives({session,copyId:id}){
  const reply=await remote({action:'owner',session})
  const dir=archiveFolder(reply.data?.uid)
  if(!existsSync(dir))return []
  const read=name=>JSON.parse(safeStorage.decryptString(readFileSync(join(dir,name))))
  if(id!==undefined){
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error()
    return read(id+'.draft')
  }
  return readdirSync(dir).filter(name=>/^[a-f0-9-]{36}\.draft$/.test(name)).map(name=>{
    const {title,name:chapter,at,rev}=read(name)
    return {id:name.slice(0,-6),title,name:chapter,at,rev}
  }).sort((a,b)=>b.at-a.at)
}
async function execute(win,{job,session}){
  if(active)throw Error()
  const controller=new AbortController()
  active={job,controller}
  const send=async action=>{
    const reply=await remote({action,session,job})
    if(reply.error)throw Error()
    return reply.data
  }
  let timer,started=false
  try{
    const preview=await send('inspect')
    // The native dialog belongs to the local user. The phone cannot approve an operation.
    const decision=(await dialog.showMessageBox(win,{type:'question',title:'Magua 联动测试',buttons:[preview.archive?'填写并保存副本':'试填一次','取消'],cancelId:1,defaultId:1,
        message:preview.archive?'允许核对后在这台电脑的联动草稿箱保存第 '+preview.rev+' 版吗？':'允许在独立草稿窗口填写这份副本吗？',detail:preview.title+' · '+preview.name+'\n'+preview.text.slice(0,200)+'\n仅此一次，不会发表。'})).response
    if(decision!==0){await send('stop');return}
    controller.signal.throwIfAborted()
    const s=await send('start')
    started=true
    if(JSON.stringify(s)!==JSON.stringify(preview))throw Error()
    const poll=async()=>{
      try{await send('check')}catch{controller.abort()}
      if(!controller.signal.aborted)timer=setTimeout(poll,800)
    }
    timer=setTimeout(poll,800)
    const echo=await fillDraft({helper:join(base,'win-x64','dsh-cua-windows.exe'),box:join(base,'MaguaDraft.exe'),
      signal:controller.signal,text:s.text,checkpoint:()=>send('check')})
    if(echo!==s.text)throw Error()
    controller.signal.throwIfAborted()
    if(s.archive){
      const {uid}=await send('commit')
      controller.signal.throwIfAborted()
      keepDraft(uid,job,{...s,text:echo})
    }
    await send('verified')
    return 'ok'
  }catch(e){
    if(started)await send('failed').catch(()=>{})
    throw e
  }finally{controller.abort();clearTimeout(timer);active=undefined}
}
/** A dev desktop may offer a single immutable chapter via an explicit review action. */
export async function open(reader){
  readChapter=reader
  if(panel&&!panel.isDestroyed()){panel.show();panel.focus();return}

  const simulated=!reader&&process.argv.includes('--phone-ui')
  const split=simulated||process.argv.includes('--windows-ui')
  const {x,y,width,height}=screen.getPrimaryDisplay().workArea
  const panelWidth=Math.min(425,Math.max(340,Math.floor(width*0.34)))
  const area=split?{
    x:simulated?x+width-panelWidth-10:x+10,y:y+12,
    width:simulated?panelWidth:Math.min(980,width-panelWidth-32),height:Math.min(900,height-24)
  }:{width:900,height:880}
  const win=new BrowserWindow({...area,minWidth:335,minHeight:500,show:false,autoHideMenuBar:true,
    title:existsSync(join(base,'public-test.txt'))?'麻瓜 Magua · 2.0 测试版':'Magua 2.0 · 联动测试',
    webPreferences:{additionalArguments:reader?['--desktop-link']:simulated?['--phone-ui']:[],partition:existsSync(join(base,'account-test.txt'))?'persist:magua-account-test':'magua-link-isolated',preload:join(base,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,devTools:false}})
  panel=win
  let generating
  win.on('page-title-updated',event=>event.preventDefault())
  win.once('closed',()=>{
    generating?.controller.abort()
    active?.controller.abort()
    ipcMain.removeHandler('magua:preview')
    panel=readChapter=undefined
  })
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
  win.once('ready-to-show',()=>{if(process.env.MAGUA_TEST_WINDOW!=='1')win.show()})
  ipcMain.handle('magua:preview',async(e,m)=>{
    if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||e.senderFrame.url!==index)throw Error()
    switch(m.op){
      case 'load':case 'save':return store(m)
      case 'remembered':case 'remember':case 'forget':case 'resume':
        if(existsSync(join(base,'public-test.txt')))throw Error('公开测试版仅支持本机使用')
        return sessionVault(m)
      case 'cancelReply':
        if(generating?.id===m.target)generating.controller.abort()
        return 'ok'
      case 'modelStream':
      case 'model':{
        if(generating||!Number.isSafeInteger(m.id))throw Error()
        if(typeof m.text!=='string'||m.text.length>100000||typeof m.key!=='string'||!/^[!-~]{1,256}$/.test(m.key))throw Error()
        const controller=new AbortController(),stream=m.op==='modelStream'
        generating={id:m.id,controller}
        try{
        const reply=await fetch('https://api.deepseek.com/chat/completions',{
          method:'POST',redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(90000),controller.signal]),
          headers:{Authorization:'Bearer '+m.key,'Content-Type':'application/json'},
          body:JSON.stringify({model:'deepseek-flash',stream,messages:[{role:'user',content:m.text}],max_tokens:2048})})
        if(!reply.ok)throw Error()
        if(stream){
          const text=await readCompletion(reply.body,part=>win.webContents.send('magua:chunk',m.id,part,false))
          controller.signal.throwIfAborted()
          // Keep the final acknowledgement in the same ordered queue as its deltas.
          win.webContents.send('magua:chunk',m.id,text,true)
          return
        }
        const choice=(await reply.json()).choices?.[0]
        if(choice?.finish_reason!=='stop')throw Error()
        const message=choice.message?.content
        if(typeof message!=='string'||!message.trim())throw Error()
        return message
        }finally{generating=undefined}
      }
      case 'portrait':{
        const choice=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'头像',extensions:['png','jpg','jpeg','webp']}]})
        if(choice.canceled)return null
        const file=readFileSync(choice.filePaths[0])
        if(file.length>8388608)throw Error()
        const image=nativeImage.createFromBuffer(file)
        if(image.isEmpty())throw Error()
        const {width,height}=image.getSize(),size=Math.min(width,height)
        const crop=image.crop({x:Math.floor((width-size)/2),y:Math.floor((height-size)/2),width:size,height:size})
        return 'data:image/jpeg;base64,'+crop.resize({width:160}).toJPEG(85).toString('base64')
      }
      case 'qr':{
        if(!/^\d{8}$/.test(m.pin))throw Error()
        const code=qr(0,'M')
        code.addData(m.pin,'Numeric');code.make()
        return code.createSvgTag(6,24)
      }
      case 'desktopChapter':return readChapter?.()??null
      case 'archives':if(simulated)throw Error()
        return archives(m)
      case 'relay':{
        const actions=simulated?['pair','offer']:['invite','approve','inspect']
        if(!simulated && m.request.action==='signup' && !m.request.invitation &&
           process.env.MAGUA_PILOT_INVITATION && url==='http://127.0.0.1:43128/v1'){
          m.request.invitation=readFileSync(process.env.MAGUA_PILOT_INVITATION,'utf8').trim()
        }
        if(!['signup','login','resume','recover','save','list','get','revoke','status','unlink','stop','heartbeat','market',...actions].includes(m.request.action))throw Error()
        return JSON.stringify(await remote({...m.request,kind:simulated?'android':'windows',installation:instanceId()},m.activation))
      }
      case 'draft':if(simulated)throw Error()
        return execute(win,m)
      case 'stop':if(active?.job===m.job)active.controller.abort()
        return 'ok'
      case 'pick':{
        const pick=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'稿件',extensions:['json','md','txt']}]})
        if(pick.canceled)return null
        const file=pick.filePaths[0],raw=readFileSync(file)
        if(raw.length>8388608)throw Error()
        return JSON.stringify({name:file.split(/[\\/]/).pop(),text:new TextDecoder('utf-8',{fatal:true}).decode(raw)})
      }
      case 'export':{
        const target=await dialog.showSaveDialog(win,{defaultPath:typeof m.name==='string'&&/^Magua-[a-z]+-\d+\.json$/.test(m.name)?m.name:'Magua-test.'+(m.name.endsWith('.json')?'json':'md')})
        if(target.canceled)return null
        writeFileSync(target.filePath,m.text,{flag:'wx'})
        return 'ok'
      }
      default:throw Error()
    }
  })
  try {await win.loadURL(index)}catch(e){win.destroy();throw e}
}
