// Only the main process holds an account session. The renderer sees a display name and scoped data.
import {clearTransfer} from './transfer.mjs'
import {readFileSync,statSync,unlinkSync} from 'node:fs'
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
// One encrypted checkpoint per account and workspace. No ticket or text is
// stored here. The main process owns the path and the durable rename.
function uploadJournal(root,uid,mode){
 const file=join(root,uid,'pending-'+mode+'-v1.sealed')
 return {
   load(){
     try{
       if(statSync(file).size>2048)return null
       return readFileSync(file,'utf8')
     }catch(error){
       if(error?.code==='ENOENT')return null
       throw Error('请检查本机同步记录的读取权限')
     }
   },
   save(value){writePrivate(file,value)},
   transfer(slot,value){
     if(mode!=='novel'||!/^(?:up|pages|r(?:[0-9]|[1-9][0-9]|1[0-8][0-9]|19[01])|p(?:[0-9]|[12][0-9]|3[0-5]))$/.test(slot))throw Error('invalid-cache-slot')
     const path=join(root,uid,'novel-transfer-v1-'+slot+'.sealed')
     try{
       if(value===null){unlinkSync(path);return}
       if(value!==undefined){writePrivate(path,JSON.stringify(value));return}
       const stat=statSync(path)
       if(stat.size>(slot==='up'?48:3)*1024*1024||Date.now()-stat.mtimeMs>7*86400000){
         unlinkSync(path)
         return
       }
       return JSON.parse(readFileSync(path,'utf8'))
     }catch(error){if(error?.code!=='ENOENT')throw error}
   }
 }
}
export async function desktopSession(root,uid,safe,url=endpoint,platform=process.platform,reportMacIssue){
 const mac=platform==='darwin'?macCredentials(safe):null
 const path=join(root,'active.json')
 let owner,busy=false,changing=false
 const persist=record=>writePrivate(path,JSON.stringify(record))
 if(uid){
   let issue='storage'
   try{
     const original=readFileSync(path,'utf8')
     issue='invalid'
     const record=JSON.parse(original)
     if(!valid(uid)||record.uid!==uid||(!mac&&!safe.isEncryptionAvailable()))throw Error()
     if(mac&&record.protection!==undefined&&record.protection!=='mac-keychain-v1')throw Error()
     const blob=Buffer.from(record.sealed,'base64')
     issue='keychain'
     const opened=mac?await mac.open(blob):null
     issue='invalid'
     const raw=opened?.text??(record.protection==='windows-user-v1'?windowsTicket('Unprotect',blob).toString('utf8'):safe.decryptString(blob))
     const secret=JSON.parse(raw)
     if(secret.uid!==uid||secret.url!==url||(mac&&!Number.isFinite(secret.until)))throw Error()
     if(!(secret.until>Date.now())){issue='expired';throw Error()}
     owner=await login(url,secret.name,'',false,{resume:secret})
     if(mac){
       issue='storage'
       if(readFileSync(path,'utf8')!==original)throw Error()
     }
     if(mac&&opened.rotate){
       issue='keychain'
       const sealed=await mac.seal(raw)
       issue='storage'
       if(readFileSync(path,'utf8')!==original)throw Error()
       persist({uid,sealed:sealed.toString('base64'),protection:'mac-keychain-v1'})
     }
   }catch(error){
     if(mac&&reportMacIssue){
       if(issue==='keychain'&&!await mac.available())issue='locked'
       reportMacIssue(issue)
     }
     // Never use a signed-in library after a damaged, expired or unavailable device ticket.
     return null
   }
 }
 async function access(command,body){
   if(changing)throw Error('正在切换账号')
   if(command==='state')return {name:owner?.id||'',...(owner?.novelPages?{novelPages:true}:{}),...(owner?.novelLarge?{novelLarge:true}:{}),...(owner?.reauthRequired?{reauthRequired:true}:{})}
   if(command==='check')return availability(url)
   if(command==='sync'){
     if(!owner||!['novel','roleplay'].includes(body?.mode))throw Error('请登录')
     const result=await owner.sync(body,id,uploadJournal(root,owner.uid,body.mode))
     if(result?.next&&body.mode==='novel'&&owner?.novelLarge)return {...result,novelLarge:true,...(owner.novelPages?{novelPages:true}:{})}
     return result
   }
   if(busy)throw Error('请稍候')
   busy=true
   try{
     if(command==='logout'&&owner){
       persist({})
       changing=true
       await clearTransfer(uploadJournal(root,owner.uid,'novel').transfer)
       await owner.logout().catch(()=>undefined)
       return {restart:true}
     }
     if(command==='revoke'&&owner){await owner.revokeOthers();return {done:true}}
     const renewing=owner?.reauthRequired&&command==='login'
     if(renewing||(!owner&&['register','login'].includes(command))){
       if(mac?!await mac.available():!safe.isEncryptionAvailable())throw Error('系统安全存储不可用，请解锁后重试')
       if(typeof body?.name!=='string'||typeof body.password!=='string')throw Error('请填写账号密码')
       if(renewing&&body.name.trim().toLowerCase()!==owner.id)throw Error('账号不符，请重新登录原账号')
       const state=await availability(url)
       if(command==='register'&&!state.signup)throw Error('注册暂未开放')
       await login(url,body.name,body.password,command==='register',{expectedUid:owner?.uid,protect:async secret=>{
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
