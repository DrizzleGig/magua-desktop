/** Test copies contain only runtime resources. Neither guest code nor Skill files can request tools. */
import {toolSnapshot, type TrialTool, type WorkshopMessage} from '@magua/workspace-core/tool-transfer'
import type {CreativeProjectInput as Project} from '@magua/api-novel/types'
import {runLeaveGuard} from '../workspace/leave-guard.ts'
import type {Mode} from './Foundation.tsx'
import type {Words} from './words.ts'
import type {TrialCopy} from '../desktop-workspace.ts'

declare const __MAGUA_TRIAL_WORKER__:string
export type Offer=Extract<WorkshopMessage,{type:'offer'}>
export type RequestLink={from:Mode;id:string;title:string;body:string;kind:TrialTool['kind']}
export type Result={hits:number;examples:string[];loaded:string[]}
export type Receipt={digest:string;stamp:string;at:string;count:number}
export const requestKey='magua.author.toolRequest.'
export const reportKey='magua.author.toolTests.'
export const receivedKey='magua.author.feedback.'
export const toolKey=(t:TrialTool)=>t.kind+'/'+t.name

export async function fingerprint(data:unknown){
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)))
  return Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join('')
}

export function artifact(p:Project){
  const m=p.manifest, kind=m.kind==='skill'?'skill':'plugin'
  if(m.permissions.execution!=='disabled'||m.permissions.network!=='disabled')throw Error('Unsupported permissions')
  const files:Record<string,string>={}
  for(const path of m.files){
    if(/^(?:samples\/|tests?\/|tests?\.json$)/i.test(path))continue
    if(kind==='plugin'&&!/\.(js|json)$/u.test(path)&&!path.startsWith('assets/'))continue
    if(!Object.hasOwn(p.files,path))throw Error(path)
    files[path]=p.files[path]!
  }
  return toolSnapshot({name:m.name,version:m.version,description:m.description,kind,files})
}

export function rules(t:TrialTool){
  const rule=JSON.parse(t.files['rules.json']??'{"term":"","skipDialogue":false}')
  if(typeof rule?.term!=='string'||typeof rule?.skipDialogue!=='boolean'||rule.term.length>256||
    (rule.expected!==undefined&&(!Number.isSafeInteger(rule.expected)||rule.expected<0)))throw Error('rules.json · term / skipDialogue / expected')
  return {term:rule.term,skip:rule.skipDialogue,expected:rule.expected as number|undefined}
}

/** Expand explicit relative references only, reject cycles and oversize expansions before model access. */
export function skillPlan(t:TrialTool){
  const trace=new Set<string>()
  let budget=1800
  function render(file:string,ancestors:string[]):string{
    if(ancestors.includes(file)||!Object.hasOwn(t.files,file))throw Error([...ancestors,file].join(' → '))
    const body=t.files[file]!
    budget-=body.length+1
    if(budget<0)throw Error('SKILL.md + resources > 1800')
    trace.add(file)
    return body.replace(/\{\{file:([^}]+)\}\}/gu,(_,path:string)=>render(path.trim(),[...ancestors,file]))
  }
  const header=t.files['SKILL.md']?.replace(/\r/g,'').match(/^---\n([\s\S]*?)\n---\n([\s\S]+)$/u)
  if(!header||!header[2]?.trim()||header[1]?.match(/^name:\s*(\S+)\s*$/mu)?.[1]!==t.name||!/^description:[ \t]*\S/mu.test(header[1]!))throw Error('SKILL.md · name / description / instructions')
  let instructions=render('SKILL.md',[])
  if(t.files['prompt.md']&&!trace.has('prompt.md')&&!instructions.includes(t.files['prompt.md'].trim())){
    instructions+='\n'+render('prompt.md',[])
  }
  return {instructions,loaded:[...trace]}
}

export function trialWorker(){
  const url=URL.createObjectURL(new Blob([__MAGUA_TRIAL_WORKER__],{type:'text/javascript'}))
  try{return new Worker(url)}finally{URL.revokeObjectURL(url)}
}

export function runPlugin(tool:TrialTool,chapters:TrialCopy['chapters'],signal:AbortSignal,w:Words):Promise<Result>{
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const options=rules(tool)
    const worker=trialWorker()
    const finish=(error?:string,output?:Result)=>{
      worker.terminate()
      clearTimeout(limit)
      signal.removeEventListener('abort',abort)
      if(output)resolve(output)
      else reject(Error(error||w.ruleError))
    }
    const abort=()=>finish(w.cancel)
    const limit=setTimeout(()=>finish(w.vmTimeout),5500)
    signal.addEventListener('abort',abort,{once:true})
    worker.onmessage=({data}:{data:Result|{error:string}})=>'error' in data?finish(data.error):finish(undefined,data)
    worker.onmessageerror=worker.onerror=()=>finish(w.ruleError)
    try{worker.postMessage({files:tool.files,chapters,...options})}catch{finish(w.ruleError)}
  })
}

export function testCases(p:Project,t:TrialTool){
  const spec:unknown=JSON.parse(p.files['tests.json']??'{}')
  if(!spec||typeof spec!=='object'||Array.isArray(spec)||Object.keys(spec).some(k=>!Object.hasOwn(p.samples,k)))throw Error('tests.json · samples')
  if(!p.manifest.samples.length)throw Error('samples')
  return p.manifest.samples.map(path=>{
    const sample=p.samples[path]
    if(!sample?.trim()||(t.kind==='skill'&&sample.length>12000))throw Error(path)
    const test=Object.hasOwn(spec,path)?(spec as Record<string,unknown>)[path]:undefined
    if(t.kind==='plugin'){
      const hits=test??(path==='samples/input.md'?rules(t).expected:undefined)
      if(hits!==undefined&&(typeof hits!=='number'||!Number.isSafeInteger(hits)||hits<0))throw Error('tests.json · '+path)
      return {sample,path,hits,contains:[] as string[]}
    }
    if(test!==undefined&&(!Array.isArray(test)||test.some(v=>typeof v!=='string'||!v.trim())))throw Error('tests.json · '+path)
    return {sample,path,hits:undefined,contains:(test??[]) as string[]}
  })
}

/** Include all authoring files and samples in the validation stamp, even though they never accompany a transfer. */
export async function stamp(p:Project){
  const pairs=(files:Readonly<Record<string,string>>)=>Object.keys(files).sort().map(k=>[k,files[k]])
  return fingerprint([artifact(p),p.manifest.files,p.manifest.samples,pairs(p.files),pairs(p.samples)])
}

export async function tested(p:Project){
  const record=JSON.parse(localStorage.getItem(reportKey+p.manifest.name)??'null') as Receipt|null
  return record&&record.stamp===await stamp(p)&&record.digest===await fingerprint(artifact(p))?record:undefined
}

export async function sendTo(to:Mode,message:WorkshopMessage,w:Words){
  if(!await runLeaveGuard())throw Error(w.saveFirst)
  if(!await window.dshDesktopWorkspace?.sendWorkshop?.(to,{...message,confirmed:true}))throw Error(w.blocked)
}

/** Atomic, partition-local active and previous trial snapshots. No plugin is registered with the Host. */
export type Slot={id:string;revision:string;active:Offer;previous?:Offer;enabled:boolean;at:string}
async function withStore<T>(op:(store:IDBObjectStore,set:(value:T)=>void,fail:(e:Error)=>void)=>void):Promise<T>{
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open('magua-trial-tools',1)
    db.onupgradeneeded=()=>db.result.createObjectStore('slots',{keyPath:'id'})
    db.onerror=()=>reject(db.error)
    db.onsuccess=()=>{
      const connection=db.result
      const tx=connection.transaction('slots','readwrite')
      let value:T
      tx.oncomplete=()=>{connection.close();resolve(value)}
      tx.onabort=()=>{connection.close();reject(tx.error??Error('Transaction aborted'))}
      const fail=(e:Error)=>{reject(e);tx.abort()}
      try{op(tx.objectStore('slots'),v=>{value=v},fail)}catch(e){fail(Error(String(e)))}
    }
  })
}

export const slots=()=>withStore<Slot[]>((store,set)=>{
  const get=store.getAll()
  get.onsuccess=()=>set(get.result as Slot[])
})

export async function verifyOffer(offer:Offer){
  const tool=toolSnapshot(offer.tool)
  if(await fingerprint(tool)!==offer.digest)throw Error('Tool version mismatch')
  if(tool.kind==='skill')skillPlan(tool)
  else rules(tool)
  return tool
}

export async function changeSlot(old:Slot|undefined,action:'remove'|'rollback'|'toggle'|Offer,w:Words){
  const offer=typeof action==='object'?action:undefined
  const id=offer?toolKey(await verifyOffer(offer)):old?.id
  if(!id||old&&old.id!==id)throw Error(w.newer)
  if(action==='rollback'){
    if(!old?.previous)throw Error(w.newer)
    await verifyOffer(old.previous)
  }
  if(action==='toggle'&&old&&!old.enabled)await verifyOffer(old.active)
  await withStore<boolean>((store,set,fail)=>{
    const read=store.get(id)
    read.onsuccess=()=>{
      const current=read.result as Slot|undefined
      if(current?.revision!==old?.revision){fail(Error(w.newer));return}
      if(action==='remove')store.delete(id)
      else{
        const next={id,revision:crypto.randomUUID(),at:new Date().toISOString()}
        if(offer){
          if(current?.active.digest===offer.digest){fail(Error(w.alreadyThere));return}
          store.put({...next,active:offer,enabled:true,...(current&&{previous:current.active})})
        }else if(current&&action==='rollback'&&current.previous){
          store.put({...next,active:current.previous,previous:current.active,enabled:current.enabled})
        }else if(current&&action==='toggle')store.put({...current,...next,enabled:!current.enabled})
        else {fail(Error(w.newer));return}
      }
      set(true)
    }
  })
  const confirmed=(await slots()).find(s=>s.id===id)
  if(action==='remove'?confirmed:!confirmed||confirmed.revision===old?.revision)throw Error(w.newer)
  if(confirmed)await verifyOffer(confirmed.active)
}
