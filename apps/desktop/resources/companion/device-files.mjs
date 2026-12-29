// Only the main process receives paths from a native file picker.
import {constants,closeSync,existsSync,fstatSync,openSync,readFileSync,readSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {macCredentials,writePrivate} from './mac-credentials.mjs'

/** Only a chapter number from the preview can enter the suggested file name. */
export async function saveMacStoryNote({name,text},choose,active){
  if(typeof name!=='string'||!/^Magua-story-[1-9]\d{0,14}\.txt$/.test(name)||typeof text!=='string'||!active())throw Error()
  const target=await choose({defaultPath:name,filters:[{name:'纯文本',extensions:['txt']}]})
  if(target.canceled)return null
  if(!active())throw Error()
  writeFileSync(target.filePath,text,{flag:'wx',mode:0o600,flush:true})
  return 'ok'
}

/** Bound allocation even when a selected file grows between selection and reading. */
export function readSelectedFile(path,limit=8*1024*1024){
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
  try{
    const stat=fstatSync(fd)
    if(!stat.isFile()||stat.size>limit)throw Error('请选择不超过 8 MB 的普通文件')
    const bytes=Buffer.alloc(stat.size+1)
    let offset=0
    while(offset<bytes.length){
      const count=readSync(fd,bytes,offset,bytes.length-offset,null)
      if(count===0)break
      offset+=count
    }
    if(offset!==stat.size)throw Error('读取期间文件已改变，请重新选择')
    return bytes.subarray(0,offset)
  }finally{closeSync(fd)}
}

/** Device secrets stay in this workspace. Serialize saves, reads and explicit
 * removal so a pending Keychain prompt cannot undo a subsequent removal. */
export function modelStore(dir,safe,platform=process.platform){
  const path=join(dir,'local-model.bin')
  const mac=platform==='darwin'?macCredentials(safe):null
  let pending=Promise.resolve()
  const queue=operation=>{
    const task=pending.then(operation)
    pending=task.catch(()=>undefined) // The caller owns the failure. Later requests may retry.
    return task
  }
  async function read(){
    if(!existsSync(path))return
    const bytes=readFileSync(path)
    if(mac){
      const {text,rotate}=await mac.open(bytes)
      const value=JSON.parse(text)
      if(rotate)writePrivate(path,await mac.seal(text))
      return value
    }
    if(!safe.isEncryptionAvailable())throw Error('系统安全存储不可用')
    return JSON.parse(safe.decryptString(bytes))
  }
  async function key(value){return value==='@magua:on-device'?(await read())?.key:value}
  return {
    status:()=>queue(async()=>{const prefs=(await read())?.prefs;return typeof prefs==='string'?prefs:''}),
    key:value=>queue(()=>key(value)),
    save:(value,prefs)=>queue(async()=>{
      if(typeof prefs!=='string'||prefs.length>48000)throw Error('设置无效')
      const token=await key(value),meta=JSON.parse(prefs)
      if(typeof token!=='string'||token==='@magua:on-device'||!/^[!-~]{1,256}$/.test(token)||![0,5,20,50].includes(meta.limit)||
        !Array.isArray(meta.paused)||meta.paused.some(id=>typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)))throw Error('设置无效')
      const exact=JSON.stringify({limit:meta.limit,paused:meta.paused})
      if(exact!==prefs)throw Error('设置无效')
      const text=JSON.stringify({key:token,prefs:exact})
      if(!mac&&!safe.isEncryptionAvailable())throw Error('系统安全存储不可用')
      writePrivate(path,mac?await mac.seal(text):safe.encryptString(text))
      return exact
    }),
    forget:()=>queue(()=>{if(existsSync(path))unlinkSync(path);return 'ok'}),
  }
}
