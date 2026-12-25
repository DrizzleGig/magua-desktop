// A real Mac window in a disposable Electron profile. Only screen unlock is simulated.
import {app,BrowserWindow,Menu,powerMonitor} from 'electron'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {open} from '../resources/companion/host.mjs'

async function until(check,label){
  const start=Date.now()
  while(Date.now()-start<15000){
    if(await check())return
    await wait(100)
  }
  throw Error(label)
}

export async function checkRestoredChat(root,guest){
  assert.equal(process.platform,'darwin')
  assert.equal(process.env.GITHUB_ACTIONS,'true')
  assert(root.startsWith(join(process.env.RUNNER_TEMP,'magua-keychain-')))
  // Exercise Electron's native role and accelerator handling in this isolated process.
  const menu=Menu.buildFromTemplate([{role:'editMenu',submenu:[
    {role:'undo'},{role:'redo'},{role:'pasteAndMatchStyle',accelerator:'Shift+Command+V',id:'plain'},
    {role:'selectAll'},{role:'showSubstitutions'},
  ]},{role:'windowMenu'}])
  Menu.setApplicationMenu(menu)
  assert.equal(Menu.getApplicationMenu().getMenuItemById('plain').accelerator,'Shift+Command+V')
  console.log('MAC_ELECTRON_MENU_ROLES_OK')
  if(!app.dock.isVisible())await app.dock.show()
  const parent=new BrowserWindow({show:false,minimizable:true,width:980,height:630,webPreferences:{
    sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,
  }})
  await parent.loadURL('about:blank')
  const unlocks=powerMonitor.listenerCount('unlock-screen')
  const restores=parent.listenerCount('restore')
  let guard
  const trace=event=>console.log('MAC_CHAT_WINDOW',event,'minimized',parent.isMinimized(),'visible',parent.isVisible())
  const end=open(parent,join(root,'guest-view'),guest,()=>true,fn=>{guard=fn})
  try{
    await until(()=>guard,'guest chat did not open')
    const view=parent.contentView.children[0].webContents
    view.setBackgroundThrottling(false)
    const script=code=>view.executeJavaScript(code)
    await until(()=>script("window.MaguaNative?.macOS===true && document.querySelector('#status')?.hidden"),'guest UI')
    assert.equal(parent.listenerCount('restore'),restores+1)
    assert.equal(powerMonitor.listenerCount('unlock-screen'),unlocks+1)
    await script("window.wakes=0;window.addEventListener('magua:mac-resume',()=>window.wakes++)")
    const count=()=>script('window.wakes')
    powerMonitor.emit('unlock-screen')
    assert.equal(await count(),0)
    parent.show()
    app.focus({steal:true})
    parent.focus()
    assert(parent.isMinimizable())
    await until(async()=>parent.isVisible() && await count()>0,'show')
    await until(()=>parent.isFocused()&&parent.isVisible(),'active window')
    trace('shown')
    // A true isMinimized flag alone can precede completion of the Dock animation.
    let minimized=false,restored=false
    parent.once('minimize',()=>{trace('minimize-event');minimized=true})
    parent.once('restore',()=>{trace('restore-event');restored=true})
    parent.minimize()
    await until(()=>minimized&&parent.isMinimized(),'minimize event')
    const before=await count()
    powerMonitor.emit('unlock-screen')
    assert.equal(await count(),before)
    parent.restore()
    await until(()=>restored,'restore event')
    await until(()=>!parent.isMinimized()&&parent.isVisible(),'visible after restore')
    trace('restored')
    await until(async()=>await count()>before,'chat wake after restore')
    assert.equal(parent.contentView.children[0].webContents.id,view.id)
    const after=await count()
    powerMonitor.emit('unlock-screen')
    await until(async()=>await count()>after,'visible unlock')
    assert.equal(await guard(true),true)
    assert.equal(await guard(false),true)
  }catch(error){
    trace('timeout-or-error')
    console.log('MAC_CHAT_HOST_STATE','focused',parent.isFocused(),'dock',app.dock.isVisible(),'can-minimize',parent.isMinimizable())
    throw error
  }finally{
    parent.destroy()
    await end
  }
  assert.equal(powerMonitor.listenerCount('unlock-screen'),unlocks)
  assert.equal(parent.listenerCount('restore'),restores)
  console.log('MAC_NATIVE_MINIMIZE_RESTORE_SAME_CHAT_OK SIMULATED_UNLOCK_OK')
}
