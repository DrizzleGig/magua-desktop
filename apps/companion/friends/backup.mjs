import {privateCard} from './persona.mjs'
import {conversation} from '../friend-record.mjs'
import {albumEntries,importAlbum,matchMedia} from './album.mjs'
import {privateSettings} from './growth.mjs'
import {empty,newRoom,snapshot,today} from './library.mjs'

const format='magua-friends-1'
const backgrounds=new Set(['mist','plain','night','rose'])
const photo=/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/
function check(ok){
  if(!ok)throw Error('备份无效或版本不兼容，未更改本机资料')
}
function picture(value){
  if(!value)return ''
  check(typeof value==='string'&&value.length<=2000000&&photo.test(value))
  return value
}
function profile(name,avatar){
  check(typeof name==='string' && name.length<=30)
  return {name,avatar:picture(avatar)}
}
/** A local, explicitly exported portable copy. Never serialize a vault or a sync link. */
export function backup(state){
  const owner=profile(state.nickname||'',state.pics.self)
  const rooms=Object.entries(state.rooms).map(([id,r])=>{
    const value=snapshot(state,id)
    const result={rid:id,value,bg:r.bg,changed:r.changed,time:r.time||''}
    if(r.media?.length)result.media=r.media
    if(r.members.length===1){
      if(r.card)result.card=privateCard(r.card)
      if(r.learning)result.learning=r.learning
      if(r.forgotten?.length)result.forgotten=r.forgotten
      result.photo=picture(state.pics[id])
      result.limit=state.people[id].limit
      result.pins=r.pins||[]
      result.remark=r.remark||''
      result.memo=r.memo||''
    }
    return result
  })
  const album=albumEntries(state.album)
  const data=JSON.stringify({format,owner,rooms,...(album.length&&{album})})
  if(new TextEncoder().encode(data).length>8388608)throw Error('备份超过 8 MB，请先减小图片')
  return data
}
/** Parse into an isolated set of new identities before showing the import confirmation. */
export function openBackup(text,makeId,stable=false){
  const raw=JSON.parse(text)
  check(raw?.format===format && Array.isArray(raw.rooms) && raw.rooms.length<=10000)
  const state=empty(),mapping=new Map()
  const media=importAlbum(raw.album,makeId,stable)
  if(media.mapping.size)state.album=media.catalog
  const owner=profile(raw.owner?.name,raw.owner?.avatar)
  state.nickname=owner.name
  if(owner.avatar)state.pics.self=owner.avatar
  const entries=raw.rooms.map(r=>({...r,value:conversation(r.value)}))
  entries.sort((a,b)=>a.value.people.length-b.value.people.length)
  for(const entry of entries){
    const doc=entry.value
    const group=doc.people.length>1
    const members=[]
    for(const person of doc.people){
      let key=mapping.get(person.id)
      if(key){
        const local=state.people[key]
        check(group&&local.book===person.book&&local.name===person.name)
      }else{
        key=stable?person.id:makeId()
        mapping.set(person.id,key)
        if(group){
          state.people[key]={name:person.name,book:person.book,guest:true,chapter:0,max:0,rate:0,day:today(),art:'lan'}
        }else{
          const p={...person,id:key,art:'pei'}
          if(entry.limit!==undefined){
            check(Number.isInteger(entry.limit)&&entry.limit>=p.chapter&&entry.limit<=p.max)
            p.limit=entry.limit
          }
          state.people[key]=p
          if(entry.photo)state.pics[key]=picture(entry.photo)
        }
      }
      members.push(key)
    }
    const key=group?(stable?entry.rid:makeId()):members[0]
    if(stable)check(typeof key==='string'&&/^[a-f0-9]{32}$/.test(key)&&!state.rooms[key]&&key===entry.rid&&(!group||!state.people[key]))
    const r=newRoom(doc.name,members)
    if(!group&&entry.card)r.card=privateCard(entry.card)
    if(typeof entry.time==='string'&&/^\d\d:\d\d$/.test(entry.time))r.time=entry.time
    if(backgrounds.has(entry.bg))r.bg=entry.bg
    if(Number.isSafeInteger(entry.changed)&&entry.changed>0)r.changed=Math.min(entry.changed,Date.now())
    r.messages=doc.messages.map(([who,line,id])=>[who==='self'?'self':mapping.get(who),line,id])
    if(!group)for(const [key,limit] of [['remark',32],['memo',1200]]){
      if(entry[key]===undefined)continue
      check(typeof entry[key]==='string'&&entry[key].length<=limit)
      if(entry[key])r[key]=entry[key]
    }
    if(!group&&Array.isArray(entry.pins))r.pins=r.messages.filter(m=>entry.pins.includes(m[2])).map(m=>m[2]).slice(-12)
    privateSettings(r,entry)
    matchMedia(r,entry.media,media.mapping,media.catalog)
    state.rooms[key]=r
  }
  return state
}
