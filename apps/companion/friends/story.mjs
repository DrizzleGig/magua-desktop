import {viewpoint} from './library.mjs'

// A read-only author tool. No implicit access to the shelf, drafts, character
// chat or model. The caller supplies one chapter and optional prior chapters.
const seed=/约定|发誓|承诺|答应|说好|一定要|等我回来|藏起|藏在|埋下|留给|留下|缺了|失踪|消失|不翼而飞|来历不明|从未见过|唯独|神秘|记号|暗号|谜团|秘密|疑点|究竟|为何|为什么|谁也不知道/u
const payoff=/原来|这才明白|终于明白|终于找到|终于发现|揭开|真相|兑现|如约|解开|正是当年|果然是/u
const event=/发现|得知|决定|拒绝|答应|离开|失去|遇见|推开|交给|拦住|逃出|救下|打开|找到|杀死|归来|从此|于是|只好|不得不/u
const limit=80000
function scan(text,origin,person,word){
  const rows=[]
  if(person){
    for(const point of viewpoint(text,person)){
      if(word&&!point.quote.includes(word))continue
      rows.push({...point,start:origin+point.start,end:origin+point.end})
      if(rows.length===24)break
    }
    return rows
  }
  for(const m of text.matchAll(/[^。\n\r！？!?；;]+[。！？!?；;]?/gu)){
    const s=m[0].trim()
    if(!s)continue
    let at
    if(word){
      at=s.indexOf(word)
      if(at<0)continue
    }else{
      at=s.search(seed)
      if(at<0)at=s.search(payoff)
      if(at<0)at=s.search(event)
      if(at<0)continue
    }
    const kind=payoff.test(s)?'可能的回收':seed.test(s)?'待追踪线索':event.test(s)?'情节变化':'关键词重现'
    let left=Math.max(0,at-50),right=Math.min(s.length,at+100)
    if(left&&/[\uDC00-\uDFFF]/.test(s[left]))left--
    if(right<s.length&&/[\uDC00-\uDFFF]/.test(s[right]))right++
    const start=origin+m.index+m[0].length-m[0].trimStart().length+left
    rows.push({kind,start,end:start+right-left,quote:s.slice(left,right)})
    if(rows.length===24)break
  }
  return rows
}

export function inspectStory({book,unit,cursor=0,person='',word='',earlier=false}){
  const pos=book.units.indexOf(unit)
  if(pos<0||typeof unit.text!=='string'||!Number.isSafeInteger(cursor)||cursor<0||cursor>unit.text.length)throw Error('请先打开要检查的章节')
  person=person.trim()
  word=word.trim()
  if(person.length>24||word.length>48)throw Error('请缩短人名或线索词')
  if(earlier&&!word)throw Error('请先填入要核对的线索词')
  const sources=[],hits=[]
  let skipped=0
  const collect=(chapter,index,center)=>{
    const {text,revision,id}=chapter
    const start=Math.max(0,Math.min(center-limit/2,text.length-limit))
    const end=Math.min(text.length,start+limit)
    const source={chapter,index,id,revision,text}
    sources.push(source)
    // With an unknown opening quote before a clipped window, do not ascribe
    // knowledge to a character. Only unscoped keyword/event checks are allowed.
    if(start&&person){skipped++;return}
    for(const point of scan(text.slice(start,end),start,person,word)){
      if(point.end===end&&end<text.length)continue
      hits.push({...point,chapter:index+1,title:chapter.name,revision,here:index===pos})
    }
  }
  collect(unit,pos,cursor)
  if(earlier)for(let i=pos-1;i>=Math.max(0,pos-3);i--){
    const prev=book.units[i]
    if(typeof prev.text!=='string'||prev.text.length>limit){skipped++;continue}
    collect(prev,i,0)
  }
  const bookId=book.id
  const locate=(active,opened,index)=>{
    const hit=hits[index]
    const src=sources.find(s=>s.index===hit?.chapter-1)
    if(!src||active!==book||active.id!==bookId||opened!==unit||
       sources.some(s=>active.units[s.index]!==s.chapter||s.chapter.id!==s.id||
         s.chapter.revision!==s.revision||s.chapter.text!==s.text)||
       src.text.slice(hit.start,hit.end)!==hit.quote)throw Error('稿件或版本已改变，请重新检查')
    return hit
  }
  return {hits,skipped,limited:unit.text.length>limit,locate}
}
