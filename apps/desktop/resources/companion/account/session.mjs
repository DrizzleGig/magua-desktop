// Only the main process holds an account session. The renderer sees a display name and scoped data.
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {login,availability} from './client.mjs'

const endpoint='https://sync.maguanovel.com/account/v1'
const valid=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
const id=()=>randomUUID().replaceAll('-','')
export async function desktopSession(root,uid,safe,url=endpoint){
 const path=join(root,'active.json')
 let owner,busy=false,changing=false
 function persist(record){
   mkdirSync(root,{recursive:true,mode:0o700})
   const temp=join(root,randomUUID()+'.tmp')
   writeFileSync(temp,JSON.stringify(record),{flag:'wx',mode:0o600,flush:true})
   renameSync(temp,path)
 }
 if(uid){
   try{
     const record=JSON.parse(readFileSync(path,'utf8'))
     if(!valid(uid)||record.uid!==uid||!safe.isEncryptionAvailable())throw Error()
     const secret=JSON.parse(safe.decryptString(Buffer.from(record.sealed,'base64')))
     if(secret.uid!==uid||!(secret.until>Date.now())||secret.url!==url)throw Error()
     owner=await login(url,secret.name,'',false,{resume:secret})
   }catch{
     // Never use a signed-in library after a damaged, expired or unavailable device ticket.
     persist({})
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
       if(!safe.isEncryptionAvailable())throw Error('系统安全存储不可用')
       if(typeof body?.name!=='string'||typeof body.password!=='string')throw Error('请填写账号密码')
       const state=await availability(url)
       if(command==='register'&&!state.signup)throw Error('注册暂未开放')
       await login(url,body.name,body.password,command==='register',{protect:secret=>{
         if(!valid(secret.uid))throw Error('账号标识无效')
         const sealed=safe.encryptString(JSON.stringify({...secret,url,until:Date.now()+7*86400000}))
         persist({uid:secret.uid,sealed:sealed.toString('base64')})
       }})
       changing=true
       return {restart:true}
     }
     throw Error('请先退出当前账号')
   }finally{busy=false}
 }
 return access
}
