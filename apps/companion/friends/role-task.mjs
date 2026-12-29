import {storyEvidence} from './library.mjs'

// One pending capability per open role vault. Never serialize a capability or
// accept a tool name, path or document body from a model, the DOM or a backup.
export function roleNotes(){
  let pending
  function revoke(){pending=undefined}
  function preview(state,role,hit){
    revoke()
    const person=state.people[role],room=state.rooms[role]
    const valid=storyEvidence(state,role).find(e=>e.chapter===hit?.chapter&&e.start===hit.start&&
      e.end===hit.end&&e.source===hit.source&&e.role===hit.role&&e.quote===hit.quote&&e.kind===hit.kind)
    if(!valid)throw Error('已读范围或原文已变化，请重新选择')
    const parts=state.sources[valid.source]
    const note=Object.freeze({
      id:crypto.randomUUID(),
      name:'Magua-story-'+valid.chapter+'.txt',
      text:['《'+person.book+'》 · 第 '+valid.chapter+' 章',person.name+' · '+valid.kind,
        '原文位置 '+(valid.start+1)+' 至 '+valid.end+'（UTF-16）',valid.quote,
        valid.kind==='转述'?'这是他人提供的信息，仍需核实。':'本条只记录原句，不推断未写明的事实。'].join('\n')
    })
    pending={state,role,person,room,parts,valid,note,chapter:parts[valid.chapter-1],
      name:person.name,book:person.book,progress:person.chapter,limit:person.limit}
    return note
  }
  function approve(id,state,role){
    const ticket=pending
    if(!ticket||ticket.note.id!==id)throw Error('这次授权已失效，请重新预览')
    revoke()
    const p=state.people[role],hit=ticket.valid
    if(state!==ticket.state||role!==ticket.role||state.rooms[role]!==ticket.room||
       p!==ticket.person||p.name!==ticket.name||p.book!==ticket.book||p.chapter!==ticket.progress||
       p.limit!==ticket.limit||p.sourceId!==hit.source||state.sources[hit.source]!==ticket.parts||
       ticket.parts[hit.chapter-1]!==ticket.chapter||
       !storyEvidence(state,role).some(e=>e.chapter===hit.chapter&&e.start===hit.start&&e.quote===hit.quote&&e.kind===hit.kind))
      throw Error('人物、原文或已读范围已变化，请重新预览')
    return {name:ticket.note.name,text:ticket.note.text}
  }
  return {preview,approve,revoke}
}
