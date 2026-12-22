// Standalone development harness. Dedicated app storage and a single instance.
import {app} from 'electron'
import {mkdirSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'


const publicTest=existsSync(new URL('./public-test.txt',import.meta.url))
const profile=publicTest?'Magua Local 2':'Magua Link 2'
const data=resolve(process.env.MAGUA_TEST_HOME||join(app.getPath('appData'),profile))
process.env.MAGUA_TEST_HOME=data
app.setName(profile)
mkdirSync(data,{recursive:true})
app.setPath('userData',data)
if(!app.requestSingleInstanceLock())app.quit()
else app.whenReady().then(async()=>{const {open}=await import('./host.mjs');await open()})
app.on('window-all-closed',()=>app.quit())
