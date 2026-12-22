// Only the simulator copy points at this job's ephemeral loopback service.
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {cpSync,readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'

export function prepare(source,url){
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(url))throw Error('Expected loopback')
 const out=join(mkdtempSync(join(tmpdir(),'magua-ios-sync-')),'phone')
 cpSync(source,out,{recursive:true,errorOnExist:true,force:false})
 function patch(file,from,to){
   const path=join(out,file)
   const text=readFileSync(path,'utf8').replaceAll('\r\n','\n')
   if(!text.includes(from))throw Error('Missing simulator fixture anchor in '+file)
   writeFileSync(path,text.replaceAll(from,()=>to))
 }
 for(const path of ['web/friends.js','web/index.html'])patch(path,'https://sync.maguanovel.com',url)
 patch('Info.plist','</dict>\n</plist>','<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict></dict>\n</plist>')
 patch('smoke.js',"const text='合成手稿在冷启动后仍可读取'",`
 const name='fixture',password='${randomUUID()}'
 const text='合成手稿在冷启动后仍可读取',edited='另一台设备接着写'
 let step='unavailable'
 const synced=()=>until(()=>q('#accountStatus')?.textContent.includes('长篇小说 · 已同步 / 角色对话 · 已同步'))
 try{
   if(!(await window.MaguaAvailability()).signup)return 'registration-closed'
   step='login-screen'
   await click(d('cloud:devices'))
   const login=await until(()=>q('#loginName'))
   login.value=name
   q('#loginPassword').value=password
   step=first.value===null?'registration':'login'
   await click(d(first.value===null?'cloud:register':'cloud:login'))
   await synced()
   step='chat'
 `)
 patch('smoke.js',".value===text?'reopened'",".value===edited?'reopened'")
 patch('smoke.js', "await until(()=>q('#status').textContent==='已存本机')\nreturn 'saved'",`
   step='upload'
   await click(d('back'))
   await click(d('back'))
   await synced()
   step='readback'
   const remote=await window.MaguaAccount(name,password)
   const db=mode=>({mode,format:1,generation:0,records:[]})
   const id=()=>crypto.randomUUID().replaceAll('-','')
   const chapter=(await remote.sync(db('novel'),id))?.next
   const chat=(await remote.sync(db('roleplay'),id))?.next
   if(!chapter||chapter.records[0]?.units[0]?.text!==text)return 'book-not-synced'
   if(!chat||!Object.values(chat.friends.rooms).some(room=>room.messages.some(row=>row[1]==='明天去渡口')))return 'friend-not-synced'
   step='remote-edit'
   const target=chapter.records[0].units[0]
   target.text=edited
   target.revision++
   if(!(await remote.sync(chapter,id)))return 'remote-edit-missing'
   await remote.logout()
   return 'saved'
 }catch{return 'failed-'+step}
 `)
 return out
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const {service}=await import(pathToFileURL(resolve(process.argv[3])))
 const server=service(':memory:',{signup:true}).listen(0,'127.0.0.1')
 await once(server,'listening')
 try{
   const path=prepare(process.argv[2],'http://127.0.0.1:'+server.address().port)
   const child=spawn('bash',['verify-simulator.sh'],{cwd:path,stdio:'inherit'})
   const [code]=await once(child,'exit')
   if(code!==0)throw Error('iPhone account test failed')
   console.log('Magua: simulator registration, encrypted book, chat and remote edit after relaunch')
 }finally{server.close()}
}
