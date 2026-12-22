// Public macOS preview. Its renderer has no access to the desktop registry or the private relay.
import {app,BrowserWindow,ipcMain,dialog,nativeImage} from 'electron'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {mkdirSync,readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {readCompletion} from './stream.mjs'
const base=fileURLToPath(new URL('.',import.meta.url))
const data=join(app.getPath('userData'),'portable')
const index=pathToFileURL(join(base,'web','index.html')).href
let panel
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
export async function open(){
  if(panel&&!panel.isDestroyed()){panel.show();panel.focus();return}
  const win=new BrowserWindow({width:980,height:800,minWidth:355,minHeight:520,show:false,
    title:'观月 · 好友聊天与随身书架',
    webPreferences:{partition:'portable-isolated',preload:join(base,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,devTools:false}})
  panel=win
  let generating
  win.on('page-title-updated',event=>event.preventDefault())
  win.once('closed',()=>{
    generating?.controller.abort()
    ipcMain.removeHandler('magua:preview')
    panel=undefined
  })
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
  win.once('ready-to-show',()=>{if(process.env.MAGUA_PANEL_HEADLESS!=='1')win.show()})
  ipcMain.handle('magua:preview',async(e,m)=>{
    if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||e.senderFrame.url!==index)throw Error()
    switch(m.op){
      case 'load':case 'save':return store(m)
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
  await win.loadURL(index)
  if(process.env.GITHUB_ACTIONS==='true'&&process.env.MAGUA_PANEL_SMOKE==='1'){
    if(existsSync(join(data,'shelves')))throw Error('Use an empty smoke profile')
    const ok=await win.webContents.executeJavaScript(`(async()=>{
      const ready=async test=>{for(let i=0;i<100;i++){if(test())return true;await new Promise(r=>setTimeout(r,100))}throw Error('Missing pane')}
      const tile='[data-do="enter"][data-index="2"]'
      await ready(()=>document.querySelector(tile))
      document.querySelector(tile).click()
      await ready(()=>[...document.body.children].some(el=>el.shadowRoot?.querySelector('[data-act="add"]')))
      const chat=[...document.body.children].find(el=>el.shadowRoot?.querySelector('[data-act="add"]')).shadowRoot
      const click=name=>chat.querySelector('[data-act="'+name+'"]').click()
      click('add')
      await ready(()=>chat.querySelector('#book'))
      chat.querySelector('#book').value='0'
      chat.querySelector('#book').dispatchEvent(new Event('change'))
      chat.querySelector('#name').value='裴舟'
      click('confirmAdd')
      await ready(()=>chat.querySelector('#draft'))
      return true
    })()`)
    for(let i=0;i<80;i++){
      const raw=store({mode:'roleplay',op:'load'})
      if(raw&&Object.values(JSON.parse(raw).friends.people).some(p=>p.name==='裴舟'))break
      if(i===79)throw Error('Profile was not saved')
      await new Promise(r=>setTimeout(r,100))
    }
    if(ok)console.log('MAGUA_PANEL_OK')
  }
}
