// One disposable Mac profile across real Electron launches. All user content is synthetic.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {desktopSession} from '../resources/companion/account/session.mjs'

const id=()=>randomUUID().replaceAll('-','')
const name='harbor09'
const steps=['legacy','upgrade','renew','edit','reopen','large','lost','resume','final']
const read=file=>JSON.parse(readFileSync(file,'utf8'))

export function largeFixture(changed){
  const text=Array.from({length:12},(_,i)=>String.fromCharCode(0x4e00+i).repeat(131071)+'🌉').join('')
  const at=Math.floor(text.length/2)
  return changed?text.slice(0,at)+'渡口的灯火'+text.slice(at):text
}

export async function chapterStep(root,url,step,password,safe){
  assert(steps.includes(step))
  assert.match(url,/^http:\/\/127\.0\.0\.1:[0-9]+\/account\/v1$/)
  const vault=join(root,'accounts')
  const file=join(vault,'active.json')
  const local=join(root,'synthetic-book.json')
  if(step==='legacy'){
    const guest=await desktopSession(vault,undefined,safe,url,'darwin')
    assert.equal((await guest('register',{name,password})).restart,true)
  }
  const uid=read(file).uid
  assert.equal(read(file).protection,'mac-keychain-v1')
  // Simulate an unavailable provider before touching the real encrypted selector.
  if(step==='upgrade'){
    const before=readFileSync(file),saved=readFileSync(local)
    let reason
    const locked={isAsyncEncryptionAvailable:async()=>false}
    const session=await desktopSession(vault,uid,locked,url,'darwin',value=>{reason=value})
    assert.equal(session,null)
    assert.equal(reason,'locked')
    assert(before.equals(readFileSync(file))&&saved.equals(readFileSync(local)))
  }
  const session=await desktopSession(vault,uid,safe,url,'darwin')
  assert(session)
  assert.equal((await session('state')).name,name)
  if(step==='renew'){
    const original=readFileSync(file),saved=readFileSync(local)
    await assert.rejects(session('sync',read(local)),{code:'ACCOUNT_REAUTH_REQUIRED'})
    assert.equal((await session('state')).reauthRequired,true)
    await assert.rejects(session('login',{name,password:randomUUID()}))
    assert(original.equals(readFileSync(file))&&saved.equals(readFileSync(local)))
    assert.equal((await session('login',{name,password})).restart,true)
    assert(read(file).uid===uid)
    return
  }
  const previous=globalThis.fetch,trace=[]
  globalThis.fetch=async(endpoint,request)=>{
    assert.equal(endpoint,url)
    const msg=JSON.parse(request.body)
    assert.equal(msg.mode,'novel')
    const response=await previous(endpoint,request)
    trace.push({action:msg.action,status:response.status,write:!!msg.data,
      parts:msg.parts?.filter(pair=>pair.length===2).length})
    if(step==='lost'&&msg.action==='novelPut'&&response.ok){
      await response.arrayBuffer()
      throw Error('lost synthetic acknowledgement')
    }
    return response
  }
  try{
    const exchange=async book=>{
      for(let turn=0;turn<4;turn++){
        const reply=await session('sync',book)
        if(!reply)return book
        assert(!reply.conflict)
        book=reply.next
        if(!reply.retry)return book
      }
      throw Error('unstable checkpoint')
    }
    let book
    if(step==='lost'){
      const pending=read(local)
      const unit=pending.records[0].units[1]
      unit.text=largeFixture(true)
      unit.revision++
      writeFileSync(local,JSON.stringify(pending),{mode:0o600,flush:true})
      await assert.rejects(exchange(pending),/lost synthetic acknowledgement/)
      assert.equal(trace.filter(x=>x.action==='novelPut').length,1)
      const staged=readdirSync(join(vault,uid)).filter(p=>p.endsWith('.sealed'))
      assert(staged.length>0)
      for(const f of staged)assert(!readFileSync(join(vault,uid,f),'utf8').includes('渡口的灯火'))
      return
    }
    if(step==='legacy'){
      const units=['初稿的第一章','初稿的第二章'].map((text,n)=>({id:id(),name:'第'+(n+1)+'章',text,notes:'',revision:1}))
      const entry={id:id(),title:'潮汐',current:units[0].id,units}
      book=await exchange({mode:'novel',format:1,generation:0,records:[entry],
        resume:{book:entry.id,unit:units[0].id,revision:1,cursor:1}})
      assert(trace.some(x=>x.action==='sync'&&x.write))
    }else{
      book=await exchange(read(local))
      const entry=book.records[0]
      assert.equal(book.records.length,1)
      assert.equal(entry.units.length,2)
      assert.equal(entry.units[0].text,'另一台设备修改了第一章')
      assert.equal(book.resume.unit,entry.units[0].id)
      if(step==='upgrade'){
        assert(trace.some(x=>x.action==='sync'&&x.status===426))
        assert(trace.some(x=>x.action==='syncNovel'&&x.status===200))
        assert(!trace.some(x=>x.write))
        assert.equal(book.resume.cursor,4)
      }
      if(step==='edit'){
        assert.equal(book.resume.cursor,4)
        entry.units[1].text='在原来的第二章续写'
        entry.units[1].revision++
        book=await exchange(book)
        assert.deepEqual(trace.filter(x=>x.write).map(x=>x.parts),[1])
        trace.length=0
        book.resume.cursor=6
        book=await exchange(book)
        assert.deepEqual(trace.filter(x=>x.write).map(x=>x.parts),[0])
        assert(!trace.some(x=>x.action==='novelParts'))
      }
      if(step==='large'){
        assert(entry.units[1].text===largeFixture(false))
        assert(trace.some(x=>x.action==='novelRead'))
        assert(!trace.some(x=>x.write))
      }
      if(step==='resume'||step==='final'){
        assert(entry.units[1].text===largeFixture(true))
        assert(!trace.some(x=>x.action==='novelPut'))
        if(step==='resume')assert(trace.some(x=>x.action==='novelHave'))
        else assert(!trace.some(x=>x.write))
      }
      if(step==='reopen'){
        assert.equal(entry.units[1].text,'在原来的第二章续写')
        assert.equal(book.resume.cursor,6)
        assert(!trace.some(x=>x.write))
      }
    }
    writeFileSync(local,JSON.stringify(book),{mode:0o600,flush:true})
  }finally{globalThis.fetch=previous}
}

if(process.versions.electron){
  assert.equal(process.platform,'darwin')
  assert.equal(process.env.GITHUB_ACTIONS,'true')
  assert.equal(process.env.GITHUB_REPOSITORY,'DrizzleGig/magua-desktop')
  const {app,safeStorage}=await import('electron')
  const [root,port,step]=process.argv.slice(-3)
  assert(/^[1-9][0-9]{0,4}$/.test(port)&&Number(port)<=65535)
  const url='http://127.0.0.1:'+port+'/account/v1'
  assert.equal(dirname(root),resolve(process.env.RUNNER_TEMP))
  assert(basename(root).startsWith('magua-novel-'))
  app.setName('Magua Novel Probe')
  app.setPath('userData',join(root,'profile'))
  app.on('window-all-closed',()=>{})
  app.whenReady().then(async()=>{
    await chapterStep(root,url,step,process.env.MAGUA_TEST_SECRET,safeStorage)
    writeFileSync(join(root,step+'.ok'),'ok',{flag:'wx',mode:0o600})
    app.exit(0)
  }).catch(error=>{
    console.error('Mac chapter probe stopped',step,error.name,error.code??'')
    app.exit(1)
  })
}
