import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,existsSync,writeFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {macCredentials} from '../resources/companion/mac-credentials.mjs'
import {desktopSession} from '../resources/companion/account/session.mjs'
import {modelStore,readSelectedFile,saveMacStoryNote} from '../resources/companion/device-files.mjs'
import {empty,newRoom,storyEvidence} from '../../companion/friends/library.mjs'
import {roleNotes} from '../../companion/friends/role-task.mjs'

test('Mac story export uses the approved name and quote once, even across cancellation and a workspace switch',async()=>{
  const state=empty(),task=roleNotes(),quote='林溪看见铜钥匙'
  state.people.a={name:'林溪',book:'渡口',chapter:1,limit:1,sourceId:'bridge'}
  state.sources.bridge=['第一章\n'+quote+'。守卫藏起暗号。','第二章\n林溪看见密室。']
  state.rooms.a=newRoom('林溪',['a'])
  const hit=storyEvidence(state,'a').find(x=>x.quote===quote)
  assert(hit)
  const issue=()=>{
    const note=task.preview(state,'a',hit)
    const approved=task.approve(note.id,state,'a')
    assert.throws(()=>task.approve(note.id,state,'a'))
    return approved
  }
  const filePath=join(temp(),'Magua-story-1.txt')
  let active=true
  const save=choose=>saveMacStoryNote(issue(),choose,()=>active)
  assert.equal(await save(async()=>({canceled:true,filePath})),null)
  await assert.rejects(save(async()=>{throw Error('denied')}),/denied/)
  await assert.rejects(save(async()=>{active=false;return {filePath}}))
  active=true
  await assert.rejects(saveMacStoryNote({...issue(),name:'Magua-story-../note.txt'},async()=>({filePath}),()=>true))
  assert(!existsSync(filePath))
  const choose=async options=>{
    assert.equal(options.defaultPath,'Magua-story-1.txt')
    assert.deepEqual(options.filters[0].extensions,['txt'])
    return {filePath}
  }
  assert.equal(await save(choose),'ok')
  await assert.rejects(save(choose),{code:'EEXIST'})
  const body=readFileSync(filePath,'utf8')
  assert.equal(body,issue().text)
  assert(body.includes(quote)&&!body.includes('暗号')&&!body.includes('密室'))
})

const temp=()=>mkdtempSync(join(tmpdir(),'magua-mac-'))
function fakeSafe(){
  const secrets=new Map()
  return {
    available:true,rotate:false,
    async isAsyncEncryptionAvailable(){return this.available},
    async encryptStringAsync(text){
      if(!this.available)throw Error('locked')
      const id=randomUUID()
      secrets.set(id,text)
      return Buffer.from(id)
    },
    async decryptStringAsync(bytes){
      const result=secrets.get(bytes.toString())
      if(!this.available||!result)throw Error('locked')
      return {result,shouldReEncrypt:this.rotate}
    },
  }
}

test('Mac Keychain refusal blocks registration before contacting any service',async()=>{
  const safe=fakeSafe(),root=temp()
  safe.available=false
  const guest=await desktopSession(root,undefined,safe,'http://127.0.0.1:1','darwin')
  await assert.rejects(guest('register',{name:'winter',password:randomUUID()}),/系统安全存储/u)
  assert(!existsSync(join(root,'active.json')))
})

test('Damaged, mismatched and expired Mac tickets leave the original intact',async()=>{
  const safe=fakeSafe(),root=temp(),uid=randomUUID(),url='http://127.0.0.1:1'
  const path=join(root,'active.json')
  const sealed=(await safe.encryptStringAsync(JSON.stringify({uid,url,until:1}))).toString('base64')
  for(const record of ['{',JSON.stringify({uid,sealed}),JSON.stringify({uid:randomUUID(),sealed}),JSON.stringify({uid,sealed,protection:'windows-user-v1'})]){
    writeFileSync(path,record)
    assert.equal(await desktopSession(root,uid,safe,url,'darwin'),null)
    assert.equal(readFileSync(path,'utf8'),record)
  }
})

test('The device key is private, rotates on read and stays separate across users',async()=>{
  const safe=fakeSafe(),root=temp(),key=randomUUID(),file=join(root,'local-model.bin')
  const prefs=JSON.stringify({limit:5,paused:[]})
  const storage=modelStore(root,safe,'darwin')
  await storage.save(key,prefs)
  const initial=readFileSync(file)
  assert(!initial.includes(key))
  assert.equal(await modelStore(temp(),safe,'darwin').status(),'')
  safe.available=false
  await assert.rejects(storage.status())
  await assert.rejects(storage.save(randomUUID(),prefs))
  assert.deepEqual(readFileSync(file),initial)
  safe.available=true
  safe.rotate=true
  const reopened=modelStore(root,safe,'darwin')
  assert.equal(await reopened.status(),prefs)
  assert(!readFileSync(file).equals(initial))
  assert.equal(await reopened.key('@magua:on-device'),key)
  await Promise.all([reopened.save('@magua:on-device',prefs),reopened.forget()])
  assert(!existsSync(file))
  assert.equal(await reopened.status(),'')
})

test('Mac refuses an empty ciphertext and does not use deprecated synchronous storage',async()=>{
  const safe=fakeSafe()
  safe.encryptStringAsync=async()=>Buffer.alloc(0)
  await assert.rejects(macCredentials(safe).seal('sample'),/系统安全存储/u)
})

test('Native picker accepts a bounded Chinese filename, rejects oversize and directories',()=>{
  const root=temp(),file=join(root,'林溪 试写.txt'),text='周五见'
  writeFileSync(file,text)
  assert.equal(readSelectedFile(file,9).toString(),text)
  assert.throws(()=>readSelectedFile(file,8))
  assert.throws(()=>readSelectedFile(root))
  if(process.platform==='darwin'){
    const link=join(root,'link')
    symlinkSync(file,link)
    assert.throws(()=>readSelectedFile(link))
  }
})

test('Mac Mandarin fallback excludes network voices and can be stopped before speaking again',async()=>{
  const queue=[]
  globalThis.window={MaguaNative:{macOS:true},addEventListener(){},speechSynthesis:{
    getVoices:()=>[{localService:false,lang:'zh-CN'},{localService:true,lang:'zh-TW'}],
    speak:item=>queue.push(item),cancel:()=>queue.splice(0),
  }}
  globalThis.document={addEventListener(){}}
  globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text}}
  try{
    const voice=await import('../../companion/friends/speech.mjs')
    const button={textContent:'朗读'}
    voice.read('试读',button,assert.fail)
    assert.equal(queue[0].voice.localService,true)
    assert.equal(queue[0].lang,'zh-TW')
    voice.stop()
    assert.equal(queue.length,0)
    assert.equal(button.textContent,'朗读')
    let focused=false
    assert.throws(()=>voice.dictation({focus(){focused=true}},assert.fail),/Mac/)
    assert(focused)
  }finally{
    delete globalThis.document
    delete globalThis.window
    delete globalThis.SpeechSynthesisUtterance
  }
})
