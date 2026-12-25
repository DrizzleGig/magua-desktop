// v1 kept conflict copies under a new person id. Recover only inside one
// account's friend library. Never delete a copy, move a draft or join messages.
const suffix=' · 另一台设备'
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

function key(person,room,copy){
 const name=copy?room.name:room.name.slice(0,28)+suffix
 return JSON.stringify([person.sourceId,person.name,person.book,name,room.messages[0][2]])
}

// A new id in a copied transcript only replaces the friend's own speaker id.
function sharedPrefix(a,b){
 const count=Math.min(a.messages.length,b.messages.length)
 for(let i=0;i<count;i++){
  const x=a.messages[i],y=b.messages[i]
  const author=x[0]==='self'?'self':a.members[0]
  const peer=y[0]==='self'?'self':b.members[0]
  if(x[0]!==author||y[0]!==peer||(author==='self')!==(peer==='self')||
    !x[2]||x[2]!==y[2]||x[1]!==y[1])return false
 }
 return count>0
}

function sameSettings(state,id,other,left,right){
 const a=state.people[id],b=state.people[other]
 const label=left.remark?left.remark.slice(0,23)+suffix:''
 if((right.remark||'')!==label||state.pics?.[id]!==state.pics?.[other])return false
 for(const field of ['chapter','max','limit','rate','day'])if(a[field]!==b[field])return false
 for(const field of ['memo','learning','card','media','bg'])if(!same(left[field],right[field]))return false
 return same(left.pins||[],right.pins||[])
}

/**
 * Compute a reversible list of legacy duplicates and a copy-on-write repair.
 * Raw transcripts stay in the v1 vault. A mismatch or multiple candidates
 * keeps both visible, including real forks and contacts used by a group.
 */
export function recoverFriends(state,device={}){
 const folded=new Map()
 if(!state?.rooms)return {state,folded}
 const originals=new Map(),copies=[],groupMembers=new Set()
 for(const [id,room] of Object.entries(state.rooms)){
  if(room.members.length!==1){
   for(const member of room.members)groupMembers.add(member)
   continue
  }
  const p=state.people[id]
  if(room.members[0]!==id||!p?.sourceId||!room.messages.length)continue
  if(room.name.endsWith(suffix)){copies.push(id);continue}
  const k=key(p,room,false)
  originals.set(k,originals.has(k)?null:id)
 }
 const families=new Map()
 for(const other of copies){
  const copy=state.rooms[other]
  const id=originals.get(key(state.people[other],copy,true))
  if(!id)continue
  const source=state.rooms[id]
  if(!same(source.card,copy.card)||!sharedPrefix(source,copy))continue
  if(!families.has(id))families.set(id,[id])
  families.get(id).push(other)
 }
 let rooms=state.rooms
 for(const [id,ids] of families){
  const original=state.rooms[id]
  // Two copies can have a common extension beyond the original. Revoke
  // only on the same path of ids, normalized speakers and literal messages.
  const tree=new Map()
  const paths=new Map()
  for(const k of ids){
   const room=state.rooms[k],revoked=new Set(room.forgotten)
   let level=tree
   const nodes=[]
   for(const [who,text,mid] of room.messages){
    const key=JSON.stringify([mid,who==='self',text])
    if(!level.has(key))level.set(key,{next:new Map(),hidden:false})
    const node=level.get(key)
    if(revoked.has(mid))node.hidden=true
    nodes.push(node)
    level=node.next
   }
   paths.set(k,nodes)
  }
  for(const k of ids){
   const r=state.rooms[k],nodes=paths.get(k)
   const forgotten=r.messages.filter((_,i)=>nodes[i].hidden).map(m=>m[2])
   const hidden=new Set(forgotten)
   const pins=(r.pins||[]).filter(mid=>!hidden.has(mid))
   if(same(forgotten,r.forgotten||[])&&same(pins,r.pins||[]))continue
   if(rooms===state.rooms)rooms={...rooms}
   rooms[k]={...r,forgotten,pins}
  }
  for(const other of ids.slice(1)){
   const copy=rooms[other]
   if(copy.messages.length>original.messages.length||state.drafts?.[other]||
     device?.[other]?.draft||groupMembers.has(other))continue
   if(sameSettings(state,id,other,rooms[id],copy))folded.set(other,id)
  }
 }
 return {state:rooms===state.rooms?state:{...state,rooms},folded}
}
