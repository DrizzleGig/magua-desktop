/** A single explicit, read-only text delivery from a novel window to its replacement creative window. */
import { authorizeCrossMode } from '@magua/workspace-core'
import type { WorkspaceManifest } from '@magua/workspace-core'

interface TrialChapter {title:string;revision:number;text:string}
export interface TrialCopy {title:string;chapters:TrialChapter[]}

/**
 * @param source - current isolated sender.
 * @param target - destination selected by Desktop.
 * @param input - copy confirmed in the owning novel window.
 * @returns Validated plain text only. No paths, credentials or project instructions travel with it.
 */
export function trialCopy(source:WorkspaceManifest|undefined,target:WorkspaceManifest,input:unknown):TrialCopy|null{
  if(source?.modeId!=='novel'||target.modeId!=='creative'||!input||typeof input!=='object'
    ||!('confirmed' in input)||input.confirmed!==true||!('title' in input)||typeof input.title!=='string'
    ||!input.title.trim()||input.title.length>512||!('chapters' in input)||!Array.isArray(input.chapters)
    ||!input.chapters.length||input.chapters.length>2000)return null
  const permission=authorizeCrossMode({viewerWorkspaceId:target.workspaceId,sourceWorkspaceId:source.workspaceId,
    operation:'copy',explicit:true,confirmed:input.confirmed})
  if(!permission.allowed)return null
  const chapters:TrialChapter[]=[]
  let size=Buffer.byteLength(input.title)
  for(const row of input.chapters as unknown[]){
    if(!row||typeof row!=='object'||!('title' in row)||typeof row.title!=='string'||row.title.length>512
      ||!('revision' in row)||typeof row.revision!=='number'||!Number.isSafeInteger(row.revision)||row.revision<1
      ||!('text' in row)||typeof row.text!=='string')return null
    size+=Buffer.byteLength(row.text)+Buffer.byteLength(row.title)
    if(size>12*1024*1024)return null
    chapters.push({title:row.title,revision:row.revision,text:row.text})
  }
  return {title:input.title,chapters}
}
