import type { ModeId } from './types.ts'

/** Detached runtime input. No paths on disk, book copies, settings, credentials or authoring state. */
export interface TrialTool {
  name:string
  version:string
  description:string
  kind:'plugin'|'skill'
  files:Record<string,string>
}
export type WorkshopMessage =
  | {type:'request';id:string;title:string;body:string;kind:'plugin'|'skill'}
  | {type:'feedback';id:string;name:string;kind:'plugin'|'skill';state:'draft'|'checked'}
  | {type:'offer';tool:TrialTool;digest:string}
export interface Delivery {from:ModeId;to:ModeId;message:WorkshopMessage}

function record(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)
}
function text(v:unknown,max:number):v is string{
  return typeof v==='string'&&v.length<=max&&!!v.trim()&&!v.includes('\0')
}
const code=/^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Parse only in-memory modules and Skill resources. No file or URL resolution here. */
export function toolSnapshot(value:unknown):TrialTool{
  if(!record(value)||!text(value.name,80)||!code.test(value.name)||!text(value.version,64)
    ||!text(value.description,500)||!record(value.files)
    ||(value.kind!=='plugin'&&value.kind!=='skill')||Object.keys(value.files).length>32)throw Error('Invalid tool manifest')
  const files:Record<string,string>={}
  let size=0
  for(const path of Object.keys(value.files).sort()){
    const body=value.files[path]
    if(!text(body,200000)||path.length>200||! /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:js|json|md|txt)$/u.test(path)
      ||path.includes('..')||/^(samples\/|tests?\/|tests?\.json$)/iu.test(path)
      ||(value.kind==='skill'&&path.endsWith('.js')))throw Error('Invalid tool resource · '+path)
    const bytes=new TextEncoder().encode(body).length
    size+=bytes
    if(bytes>200000||size>1000000)throw Error('Tool size limit')
    if(path.endsWith('.json'))JSON.parse(body)
    files[path]=body
  }
  if(!files[value.kind==='skill'?'SKILL.md':'index.js'])throw Error('Missing tool entry')
  return {name:value.name,version:value.version,description:value.description,kind:value.kind,files}
}

/** Every direction has a different schema. Never forward the caller's object. */
export function workshopMessage(from:ModeId,to:ModeId,input:unknown):WorkshopMessage|null{
  if(from===to||!record(input)||input.confirmed!==true)return null
  if(input.type==='offer'&&from==='creative'&&typeof input.digest==='string'&&/^[0-9a-f]{64}$/u.test(input.digest)){
    try{return {type:'offer',tool:toolSnapshot(input.tool),digest:input.digest}}catch{return null}
  }
  if(!text(input.id,160)||!/^[-a-z0-9_:.]+$/iu.test(input.id)||(input.kind!=='plugin'&&input.kind!=='skill'))return null
  const {id,kind}=input
  if(input.type==='request'&&to==='creative'&&text(input.title,300)&&text(input.body,12000)){
    return {type:'request',id,kind,title:input.title,body:input.body}
  }
  if(input.type==='feedback'&&from==='creative'&&text(input.name,80)&&code.test(input.name)
    &&(input.state==='draft'||input.state==='checked')){
    return {type:'feedback',id,kind,name:input.name,state:input.state}
  }
  return null
}
