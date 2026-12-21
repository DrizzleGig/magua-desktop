/** Profile-local review copies, separate from the Host's authoritative project. */
import type { CreativeProjectInput as Project } from '@magua/api-novel/types'
import { sameProject } from './projectComparison.ts'

export const postSlot='magua.author.projectFor.'
export const backSlot='magua.author.backToPost'
export const commentsSlot='magua.author.postReplies.'
type Version={at:string;project:Project}
const slot=(name:string)=>'magua.author.saves.'+name

export function revisions(name:string):Version[]{
  const rows:unknown=JSON.parse(localStorage.getItem(slot(name))??'[]')
  return Array.isArray(rows)?rows.filter(r=>typeof r.at==='string'&&r.project?.manifest?.name===name):[]
}

export function snapshot(project:Project){
  const rows=revisions(project.manifest.name)
  if(rows[0]&&sameProject(rows[0].project,project))return
  localStorage.setItem(slot(project.manifest.name),JSON.stringify([{at:new Date().toISOString(),project},...rows].slice(0,8)))
}

export function changedFiles(a:Project,b:Project){
  const x={...a.files,...a.samples},y={...b.files,...b.samples}
  return [...new Set([...Object.keys(x),...Object.keys(y)])].filter(k=>x[k]!==y[k])
}

export function withLocation(source:string):string|undefined{
  if(!source.includes('function locate(text, term)')||!source.includes('{ line, number: i + 1 }'))return
  return source.replace('function locate(text, term)','function locate(text, term, chapter)')
    .replace('{ line, number: i + 1 }','{ chapter, line, number: i + 1 }')
}

export function ruleChange(source:string,patch:{term?:string;expected?:number;skipDialogue?:boolean}){
  const rule=JSON.parse(source)
  if(!rule||typeof rule!=='object'||typeof rule.term!=='string'||typeof rule.skipDialogue!=='boolean')return
  return JSON.stringify({...rule,...patch},null,2)
}
