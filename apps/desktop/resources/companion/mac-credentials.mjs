// Called only in the main process after Electron is ready. An inaccessible
// Keychain must never cause a replacement secret or plaintext fallback.
import {randomUUID} from 'node:crypto'
import {mkdirSync,renameSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'

/** Publish a complete private record in the destination directory. */
export function writePrivate(path,bytes){
  const root=dirname(path)
  mkdirSync(root,{recursive:true,mode:0o700})
  const temp=join(root,randomUUID()+'.tmp')
  writeFileSync(temp,bytes,{flag:'wx',mode:0o600,flush:true})
  renameSync(temp,path)
}

/** Keep the macOS asynchronous API separate from the Windows ticket adapter. */
export function macCredentials(safe){
  async function available(){
    try{return await safe.isAsyncEncryptionAvailable()===true}
    catch(error){return false} // Caller blocks login and offers a Keychain retry.
  }
  async function seal(text){
    if(!await available())throw Error('系统安全存储不可用，请解锁 Mac 钥匙串后重试')
    const bytes=await safe.encryptStringAsync(text)
    if(!Buffer.isBuffer(bytes)||!bytes.length)throw Error('系统安全存储未能保存，请重试')
    return bytes
  }
  async function open(bytes){
    if(!await available())throw Error('系统安全存储不可用，请解锁 Mac 钥匙串后重试')
    const {result,shouldReEncrypt}=await safe.decryptStringAsync(bytes)
    if(typeof result!=='string'||!result)throw Error('系统安全存储无法读取')
    return {text:result,rotate:shouldReEncrypt===true}
  }
  return {available,seal,open}
}
