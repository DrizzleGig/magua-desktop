const jpeg=/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/
const valid=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
export function imageOK(uri){
 return typeof uri==='string'&&uri.length<=140000&&jpeg.test(uri)
}
export function albumEntries(album){
 const all=Object.entries(album||{})
 if(all.length>80)throw Error('收藏和历史图片已达 80 张')
 return all.map(([id,item])=>{
   if(!valid(id)||!imageOK(item?.image)||typeof item.name!=='string'||!item.name.trim()||
      item.name.length>16||/[\u0000-\u001f\[\]<>]/u.test(item.name)||typeof item.star!=='boolean')throw Error('自制表情资料无效')
   return {id,image:item.image,name:item.name,star:item.star}
 })
}
export function importAlbum(entries,makeId,stable){
 const catalog={},mapping=new Map()
 if(entries===undefined)return {catalog,mapping}
 if(!Array.isArray(entries)||entries.length>80)throw Error('自制表情数量异常')
 for(const item of entries){
   if(!valid(item?.id)||mapping.has(item.id))throw Error('自制表情编号异常')
   const key=stable?item.id:makeId()
   mapping.set(item.id,key)
   catalog[key]={image:item.image,name:item.name,star:item.star}
 }
 albumEntries(catalog)
 return {catalog,mapping}
}
export function matchMedia(room,refs,mapping,album){
 if(refs===undefined)return
 const messages=new Map(room.messages.map(m=>[m[2],m]))
 if(!Array.isArray(refs)||refs.length>messages.size)throw Error('表情消息数量异常')
 const seen=new Set()
 room.media=refs.map(pair=>{
   if(!Array.isArray(pair)||pair.length!==2)throw Error('表情引用无效')
   const [mid,key]=pair
   const to=mapping.get(key)
   const message=messages.get(mid)
   if(!to||seen.has(mid)||!message||message[0]!=='self'||message[1]!==caption(album[to]))throw Error('表情与原消息不匹配')
   seen.add(mid)
   return [mid,to]
 })
}
export function caption(item){
 return '[自制表情·'+item.name+']'
}
export function changeStar(state,key,star){
 const item=state.album?.[key]
 if(!item)throw Error('请重新选择表情')
 item.star=star
 // Retain the unstarred record so that other devices also remove it from favourites.
}
