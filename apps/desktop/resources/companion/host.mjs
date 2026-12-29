// This view belongs to the active roleplay workspace and has no novel or profile selector.
import {WebContentsView,ipcMain,dialog,nativeImage,safeStorage,powerMonitor} from 'electron'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {mkdirSync,readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {modelStore,readSelectedFile,saveMacStoryNote} from './device-files.mjs'
import {readCompletion} from './stream.mjs'
const base=fileURLToPath(new URL('.',import.meta.url))
const index=pathToFileURL(join(base,'web','index.html')).href

function store(dir,{op,text,base:expected}){
  const file=join(dir,'friends.json')
  const raw=existsSync(file)?readFileSync(file,'utf8'):null
  if(op==='load')return raw
  const next=JSON.parse(text)
  if(!Number.isSafeInteger(expected)||(raw===null?0:JSON.parse(raw).generation)!==expected||next.generation!==expected+1||next.mode!=='roleplay'||Buffer.byteLength(text)>8388608)throw Error()
  mkdirSync(dir,{recursive:true})
  const temp=file+'.'+randomUUID()
  writeFileSync(temp,text,{flag:'wx',mode:0o600,flush:true})
  renameSync(temp,file)
  return 'ok'
}

export async function open(parent,dir,access,active,onQuitGuard){
  const model=modelStore(dir,safeStorage)
  if(!active())throw Error('请先进入角色对话')
  const view=new WebContentsView({webPreferences:{partition:'friends-'+randomUUID(),preload:join(base,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,devTools:false}})
  const wc=view.webContents
  let generating,done,finished=false
  const end=new Promise(resolve=>{done=resolve})
  const layout=()=>{
    if(parent.isDestroyed())return
    const {width,height}=parent.getContentBounds()
    const top=process.platform==='darwin'?48:process.platform==='win32'?36:0
    view.setBounds({x:0,y:top,width,height:Math.max(1,height-top)})
  }
  const ready=()=>!finished&&active()&&!wc.isDestroyed()&&!parent.isDestroyed()&&wc.getURL()===index
  const focusChat=()=>{
    if(ready()&&parent.isFocused()&&!wc.isFocused())wc.focus()
  }
  let restoreTimer
  const cancelRestore=()=>{
    clearTimeout(restoreTimer)
    restoreTimer=undefined
  }
  const wakeChat=()=>{
    if(!ready()||!parent.isVisible()||parent.isMinimized())return false
    cancelRestore()
    void wc.executeJavaScript("window.dispatchEvent(new Event('magua:mac-resume'))")
      .catch(()=>{ /* A closing view needs no wakeup. The next focus also schedules sync. */ })
    return true
  }
  const restoreChat=()=>{
    // Cocoa can report restore before the window is visible. Retry only the
    // visibility check, for at most two seconds. Never reveal the window.
    cancelRestore()
    const delays=[32,64,128,256,512,1000]
    const whenVisible=()=>{
      if(!ready()||wakeChat())return
      const delay=delays.shift()
      if(delay!==undefined)restoreTimer=setTimeout(whenVisible,delay)
    }
    whenVisible()
  }
  const finish=(target='home')=>{
    if(finished)return
    finished=true
    generating?.controller.abort()
    ipcMain.removeHandler('magua:preview')
    if(process.platform==='darwin'){
      parent.off('focus',focusChat)
      cancelRestore()
      parent.off('show',restoreChat)
      parent.off('restore',restoreChat)
      parent.off('hide',cancelRestore)
      parent.off('minimize',cancelRestore)
      powerMonitor.off('unlock-screen',wakeChat)
      powerMonitor.off('resume',wakeChat)
    }
    parent.off('resize',layout)
    parent.off('closed',close)
    if(!parent.isDestroyed()){
      parent.webContents.off('did-start-navigation',navigate)
      parent.contentView.removeChildView(view)
      if(process.platform==='darwin'&&parent.isFocused()&&!parent.webContents.isDestroyed())parent.webContents.focus()
    }
    if(!wc.isDestroyed())wc.close()
    done(target)
  }
  const close=()=>finish()
  const navigate=(_e,_url,inPlace,main)=>{if(main&&!inPlace)close()}
  parent.once('closed',close)
  parent.webContents.on('did-start-navigation',navigate)
  parent.on('resize',layout)
  wc.once('destroyed',close)
  wc.on('render-process-gone',close)
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
  ipcMain.handle('magua:preview',async(e,m)=>{
    if(finished||!active()||e.sender!==wc||e.senderFrame!==wc.mainFrame||e.senderFrame.url!==index)throw Error()
    switch(m.op){
      case 'load':case 'save':return store(dir,m)
      case 'modelStatus':return model.status()
      case 'rememberModel':return model.save(m.key,m.prefs)
      case 'forgetModel':return model.forget()
      case 'state':return access('state')
      case 'sync':{
        if(m.payload?.mode!=='roleplay')throw Error()
        try{return await access('sync',m.payload)}
        catch(error){
          if(error?.code==='ACCOUNT_REAUTH_REQUIRED')return {reauthRequired:true}
          if(error?.code==='ROLEPLAY_UPGRADE_REQUIRED')return {upgradeRequired:true}
          throw error
        }
      }
      case 'exit':setImmediate(()=>finish(m.to==='old'?'old':'home'));return 'ok'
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
        const credential=await model.key(m.key)
        if(!credential||finished||!active())throw Error()
        controller.signal.throwIfAborted()
        const reply=await fetch('https://api.deepseek.com/chat/completions',{
          method:'POST',redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(90000),controller.signal]),
          headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},
          body:JSON.stringify({model:'deepseek-flash',stream,messages:[{role:'user',content:m.text}],max_tokens:2048})})
        if(!reply.ok)throw Error()
        if(stream){
          const text=await readCompletion(reply.body,part=>wc.send('magua:chunk',m.id,part,false))
          controller.signal.throwIfAborted()
          // Keep the final acknowledgement in the same ordered queue as its deltas.
          wc.send('magua:chunk',m.id,text,true)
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
        const choice=await dialog.showOpenDialog(parent,{properties:['openFile'],filters:[{name:'头像',extensions:['png','jpg','jpeg','webp']}]})
        if(choice.canceled)return null
        if(finished||!active())throw Error()
        const file=readSelectedFile(choice.filePaths[0])
        const image=nativeImage.createFromBuffer(file)
        if(image.isEmpty())throw Error()
        const {width,height}=image.getSize(),size=Math.min(width,height)
        const crop=image.crop({x:Math.floor((width-size)/2),y:Math.floor((height-size)/2),width:size,height:size})
        return 'data:image/jpeg;base64,'+crop.resize({width:160}).toJPEG(85).toString('base64')
      }
      case 'pick':{
        const pick=await dialog.showOpenDialog(parent,{properties:['openFile'],filters:[{name:'稿件',extensions:['json','md','txt']}]})
        if(pick.canceled)return null
        if(finished||!active())throw Error()
        const file=pick.filePaths[0],raw=readSelectedFile(file)
        return JSON.stringify({name:file.split(/[\\/]/).pop(),text:new TextDecoder('utf-8',{fatal:true}).decode(raw)})
      }
      case 'export':{
        if(process.platform==='darwin'&&typeof m.name==='string'&&m.name.startsWith('Magua-story-')){
          return saveMacStoryNote(m,options=>dialog.showSaveDialog(parent,options),ready)
        }
        const target=await dialog.showSaveDialog(parent,{defaultPath:typeof m.name==='string'&&/^Magua-[a-z]+-\d+\.json$/.test(m.name)?m.name:'Magua-test.'+(m.name.endsWith('.json')?'json':'md')})
        if(target.canceled)return null
        if(finished||!active()||typeof m.text!=='string')throw Error()
        writeFileSync(target.filePath,m.text,{flag:'wx',mode:0o600,flush:true})
        return 'ok'
      }
      default:throw Error()
    }
  })
  try{
    parent.contentView.addChildView(view)
    layout()
    await wc.loadURL(index)
    if(process.platform==='darwin'&&!ready()){finish();return await end}
    if(process.platform==='darwin'){
      parent.on('focus',focusChat)
      // Restoring a minimized window and unlocking a running Mac can skip show/resume.
      // The visible chat coalesces these signals before retrying.
      parent.on('show',restoreChat)
      parent.on('restore',restoreChat)
      parent.on('hide',cancelRestore)
      parent.on('minimize',cancelRestore)
      powerMonitor.on('unlock-screen',wakeChat)
      powerMonitor.on('resume',wakeChat)
    }
    if(process.platform==='darwin'&&onQuitGuard)onQuitGuard(async freeze=>{
      if(finished||wc.isDestroyed()||wc.getURL()!==index||!active())return false
      return await wc.executeJavaScript('window.__maguaMacQuit?.('+(freeze?'true':'false')+')')===true
    })
    wc.focus()
    if(process.env.GITHUB_ACTIONS==='true'&&process.env.MAGUA_PANEL_SMOKE==='1'){
      await wc.executeJavaScript(`(async()=>{
        const ready=async fn=>{for(let i=0;i<120;i++){const v=fn();if(v)return v;await new Promise(resolve=>setTimeout(resolve,100))}throw Error('Missing controls')}
        const chat=await ready(()=>[...document.body.children].find(el=>el.shadowRoot?.querySelector('[data-act="add"]'))?.shadowRoot)
        const click=name=>chat.querySelector('[data-act="'+name+'"]').click()
        click('add')
        await ready(()=>chat.querySelector('#book'))
        chat.querySelector('#book').value='0'
        chat.querySelector('#book').dispatchEvent(new Event('change'))
        chat.querySelector('#name').value='裴舟'
        click('confirmAdd')
        await ready(()=>chat.querySelector('#draft'))
      })()`)
      for(let i=0;i<80;i++){
        const raw=store(dir,{op:'load'})
        if(raw&&Object.values(JSON.parse(raw).friends.people).some(p=>p.name==='裴舟'))break
        if(i===79)throw Error('Contact not saved')
        await new Promise(r=>setTimeout(r,100))
      }
      console.log('MAGUA_PANEL_OK')
      finish()
    }
    return await end
  }finally{finish()}
}
