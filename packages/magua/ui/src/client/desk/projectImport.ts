/** A project export is data. Never restore test receipts, request links or installation state. */
import type { CreativeProjectInput as Project } from '@magua/api-novel/types'

export const importLimit=2_000_000
export const projectName=(name:string)=>name.length<=48&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)

export function importProject(text:string):Project {
  const bad=():never=>{throw Error('Invalid Magua project')}
  const bytes=(s:string)=>new TextEncoder().encode(s).length
  if(bytes(text)>importLimit)return bad()
  const data:unknown=JSON.parse(text)
  if(!object(data)||!object(data.manifest))return bad()
  const {name,kind,description,permissions,version,schemaVersion}=data.manifest
  if(schemaVersion!==1||(kind!=='skill'&&kind!=='restricted-template')||
    typeof name!=='string'||!projectName(name)||typeof description!=='string'||!description.trim()||description.length>500||
    typeof version!=='string'||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)||
    !object(permissions)||permissions.network!=='disabled'||permissions.execution!=='disabled'||
    Object.keys(permissions).length!==2)return bad()
  let total=0
  const seen=new Set<string>()
  function group(list:unknown,source:unknown,sample:boolean){
    if(!object(source)||!Array.isArray(list)||!list.length||list.length>32||Object.keys(source).length!==list.length)return bad()
    const entries:Record<string,string>={}
    for(const key of list){
      if(typeof key!=='string'||key.length>240||seen.has(key.toLowerCase())||!Object.hasOwn(source,key)||
        key.startsWith('samples/')!==sample||key.split('/').some(s=>!/^[-\p{L}\p{N}_][-\p{L}\p{N}_.]*$/u.test(s)||s.endsWith('.')||s in Object.prototype))return bad()
      const body=source[key]
      if(typeof body!=='string'||!body.trim()||bytes(body)>200_000||(total+=bytes(body))>1_000_000)return bad()
      seen.add(key.toLowerCase());entries[key]=body
    }
    return entries
  }
  const files=group(data.manifest.files,data.files,false)
  const samples=group(data.manifest.samples,data.samples,true)
  if(!files['SKILL.md'])return bad()
  return {manifest:{name,kind,description,version,schemaVersion,files:Object.keys(files),samples:Object.keys(samples),
    permissions:{execution:'disabled',network:'disabled'}},files,samples}
}

export function projectCopy(p:Project,name:string):Project {
  if(!projectName(name)||name===p.manifest.name)throw Error('Invalid copy name')
  const files={...p.files}
  const source=files['SKILL.md']!
  files['SKILL.md']=source.replace(/^(---\r?\n(?:(?!---\r?\n).*\r?\n)*?name:[ \t]*)\S+/u,(_match,prefix:string)=>prefix+name)
  return {...p,manifest:{...p.manifest,name},files}
}
