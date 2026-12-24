// Only the main process holds an account session. The renderer sees a display name and scoped data.
import {readFileSync} from 'node:fs'
import {macCredentials,writePrivate} from '../mac-credentials.mjs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {login,availability} from './client.mjs'

const endpoint='https://sync.maguanovel.com/account/v1'
const valid=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
const id=()=>randomUUID().replaceAll('-','')
// On Windows, Electron keeps the OSCrypt key in a different Local State
// for each isolated renderer partition. The guest and the account must
// keep their separate storage, while still being able to reopen one ticket.
// Use the same Windows user's DPAPI context across both processes. No
// ticket, password or key is placed in command-line arguments or temp files.
export function windowsTicket(action,bytes){
 if(process.platform!=='win32'||!['Protect','Unprotect'].includes(action)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>16384)throw Error('系统安全存储不可用')
 const program=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const script=[
   "$ErrorActionPreference='Stop'",
   'Add-Type -AssemblyName System.Security',
   '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
   "$purpose=[Text.Encoding]::UTF8.GetBytes('magua-account-ticket-v1')",
   '$result=[System.Security.Cryptography.ProtectedData]::'+action+'($data,$purpose,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
   '[Console]::Out.Write([Convert]::ToBase64String($result))'
 ].join(';')
 try{
   const encoded=execFileSync(program,['-NoLogo','-NonInteractive','-NoProfile','-Command',script],{
     input:bytes.toString('base64'),encoding:'ascii',windowsHide:true,timeout:20000,maxBuffer:32768,stdio:['pipe','pipe','pipe']
   })
   if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw Error()
   return Buffer.from(encoded,'base64')
 }catch{throw Error('无法访问 Windows 用户安全存储，请检查本机安全设置后再试')}
}
export async function desktopSession(root,uid,safe,url=endpoint,platform=process.platform){
 const mac=platform==='darwin'?macCredentials(safe):null
 const path=join(root,'active.json')
 let owner,busy=false,changing=false
 const persist=record=>writePrivate(path,JSON.stringify(record))
 if(uid){
   try{
     const record=JSON.parse(readFileSync(path,'utf8'))
     if(!valid(uid)||record.uid!==uid||(!mac&&!safe.isEncryptionAvailable()))throw Error()
     if(mac&&record.protection!==undefined&&record.protection!=='mac-keychain-v1')throw Error()
     const blob=Buffer.from(record.sealed,'base64')
     const opened=mac?await mac.open(blob):null
     const raw=opened?.text??(record.protection==='windows-user-v1'?windowsTicket('Unprotect',blob).toString('utf8'):safe.decryptString(blob))
     const secret=JSON.parse(raw)
     if(secret.uid!==uid||!(secret.until>Date.now())||secret.url!==url)throw Error()
     owner=await login(url,secret.name,'',false,{resume:secret})
     if(mac&&opened.rotate){
       const sealed=await mac.seal(raw)
       persist({uid,sealed:sealed.toString('base64'),protection:'mac-keychain-v1'})
     }
   }catch{
     // Never use a signed-in library after a damaged, expired or unavailable device ticket.
     if(!mac)persist({})
     return null
   }
 }
 async function access(command,body){
   if(changing)throw Error('正在切换账号')
   if(command==='state')return {name:owner?.id||''}
   if(command==='check')return availability(url)
   if(command==='sync'){
     if(!owner||!['novel','roleplay'].includes(body?.mode))throw Error('请登录')
     return owner.sync(body,id)
   }
   if(busy)throw Error('请稍候')
   busy=true
   try{
     if(command==='logout'&&owner){
       persist({})
       changing=true
       await owner.logout().catch(()=>undefined)
       return {restart:true}
     }
     if(command==='revoke'&&owner){await owner.revokeOthers();return {done:true}}
     if(!owner&&['register','login'].includes(command)){
       if(mac?!await mac.available():!safe.isEncryptionAvailable())throw Error('系统安全存储不可用，请解锁后重试')
       if(typeof body?.name!=='string'||typeof body.password!=='string')throw Error('请填写账号密码')
       const state=await availability(url)
       if(command==='register'&&!state.signup)throw Error('注册暂未开放')
       await login(url,body.name,body.password,command==='register',{protect:async secret=>{
         if(!valid(secret.uid))throw Error('账号标识无效')
         const raw=JSON.stringify({...secret,url,until:Date.now()+7*86400000})
         if(mac){
           const sealed=await mac.seal(raw)
           persist({uid:secret.uid,sealed:sealed.toString('base64'),protection:'mac-keychain-v1'})
           return
         }
         const windows=platform==='win32'&&!!process.versions.electron
         const sealed=windows?windowsTicket('Protect',Buffer.from(raw,'utf8')):safe.encryptString(raw)
         persist({uid:secret.uid,sealed:sealed.toString('base64'),...(windows?{protection:'windows-user-v1'}:{})})
       }})
       changing=true
       return {restart:true}
     }
     throw Error('请先退出当前账号')
   }finally{busy=false}
 }
 return access
}
