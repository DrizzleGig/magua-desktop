/** Shared, strict projection for a single selected conversation. No drafts, source, avatars or keys. */
export function conversation(raw) {
  function expect(ok) {
    if (!ok) throw Object.assign(Error('聊天副本不完整或过长'),{status:400})
  }
  function str(value,n) {
    expect(typeof value==='string' && value.trim() && value.length<=n && !value.includes('\0'))
    return value
  }
  function id(value) {
    expect(typeof value==='string' && /^[a-f0-9]{32}$/.test(value))
    return value
  }
  expect(raw?.mode==='friend' && Array.isArray(raw.people) && raw.people.length>=1 && raw.people.length<=12)
  const group=raw.people.length>1
  const people=raw.people.map(p=>{
    const person={id:id(p?.id),name:str(p.name,40),book:str(p.book,100)}
    if(group)return person
    const {chapter,max,day,rate}=p
    expect([chapter,max,day,rate].every(Number.isSafeInteger) && chapter>0 && chapter<=max && max<=20000 && day>=0 && day<=100000 && rate>=0 && rate<=100)
    expect(typeof p.sourceId==='string' && /^[0-9a-f]{64}$/.test(p.sourceId))
    return {...person,chapter,max,day,rate,sourceId:p.sourceId}
  })
  const members=new Set(people.map(p=>p.id))
  expect(members.size===people.length && Array.isArray(raw.messages) && raw.messages.length<=2000)
  const seen=new Set()
  const messages=raw.messages.map(item=>{
    expect(Array.isArray(item))
    const [author,text,key]=item
    expect((author==='self'||members.has(author))&&!seen.has(key))
    seen.add(id(key))
    return [author,str(text,12000),key]
  })
  return {mode:'friend',title:group?'群聊':people[0].book,name:str(raw.name,40),people,messages}
}
