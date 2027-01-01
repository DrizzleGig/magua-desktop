// A generation becomes visible only after the storage bridge confirms it.
'use strict'
const Book = (() => {
  const modes = ['novel', 'fanfic', 'roleplay', 'creative']
  const id = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16).padStart(8, '0')).join('')
  const unit = (name, text = '') => ({id:id(), name, text, revision:1, history:[], proposal:null, messages:[], input:'', notes:''})
  const record = (mode, title, source = '') => {
    const first = unit(({novel:'第一章', fanfic:'分支 1', roleplay:'初遇', creative:'SKILL.md'})[mode],
      mode === 'creative' ? '# '+title+'\n\n## 使用场景\n\n## 步骤\n\n## 输出格式\n' : '')
    return {id:id(), title, source, units:[first], current:first.id}
  }
  function open(mode, raw) {
    if (!modes.includes(mode)) throw Error('无法识别工作区')
    if (raw === null) return {format:1, mode, generation:0, records:[]}
    const data = JSON.parse(raw)
    if (data.format !== 1 || data.mode !== mode || !Number.isSafeInteger(data.generation) || data.generation < 1 ||
        !Array.isArray(data.records)) throw Error('资料版本或工作区不符，原文件已保留')
    const ids = new Set()
    for (const project of data.records) {
      if (!Array.isArray(project.units) || !project.units.some(u => u.id === project.current) ||
          typeof project.title !== 'string' || typeof project.source !== 'string') throw Error('资料不完整')
      for (const item of [project, ...project.units]) {
        if (ids.has(item.id) || !/^[a-f0-9]{32}$/.test(item.id)) throw Error('资料标识冲突')
        ids.add(item.id)
      }
      for (const u of project.units) {
        if (typeof u.text !== 'string' || typeof u.name !== 'string' || typeof u.input !== 'string' || typeof u.notes !== 'string' ||
            !Number.isSafeInteger(u.revision) || u.revision < 1 || !Array.isArray(u.history) || !Array.isArray(u.messages)) throw Error('内容不完整')
      }
    }
    return data
  }
  const baseline = (mode, project, u) => ({mode, project:project.id, unit:u.id, revision:u.revision, before:u.text})
  function eligible(mode, project, u) {
    const p = u.proposal
    return !!p && typeof p.text === 'string' && !!p.text.trim() &&
      Object.entries(baseline(mode,project,u)).every(([key,value]) => p[key] === value)
  }
  function change(u, text, checkpoint = false) {
    if (u.text === text) return
    if (checkpoint && revisionText(u.history[0])!==u.text) u.history = [u.text,...u.history].slice(0,10)
    u.text = text
    u.revision++
  }
  function accept(mode, project, u, append) {
    if (!eligible(mode,project,u)) throw Error('原稿已经改变，候选只供对照')
    change(u, append && u.text ? u.text+'\n'+u.proposal.text : u.proposal.text, true)
    u.proposal = null
  }
  // Format 2 is a local directory. Only complete format 1 snapshots may
  // leave the device. Each immutable page includes its private edit history.
  const MiB=1048576
  const encoded=value=>new TextEncoder().encode(value)
  const sha256=async bytes=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
  const failPage=()=>{throw Object.assign(Error('章节校验失败，已停止覆盖。请保留本机资料'),{code:'PAGE_INVALID'})}
  // Android 20028 QA used a compact undo list before block storage.
  // Read it in the original order. Never discard a malformed checkpoint.
  function expandAndroidHistory(u){
    if(u?.history?.format!=='android-undo-1')return
    const edits=u.history.edits
    if(!Array.isArray(edits)||edits.length>10||typeof u.text!=='string')failPage()
    let base=u.text,bytes=encoded(JSON.stringify(base)).length
    u.history=edits.map(step=>{
      base=applyEdit(base,step)
      bytes+=encoded(JSON.stringify(base)).length
      if(bytes>160*MiB)tooBig()
      return base
    })
  }
  function editSlice(old,next){
    let start=0,tail=0
    const n=Math.min(old.length,next.length)
    // The journal runs before the first await of a save. Compare long unchanged
    // spans in native string operations, then locate the exact UTF-16 boundary.
    if(n>=8192){
      if(next.startsWith(old))return [old.length,0,next.slice(old.length)]
      if(old.startsWith(next))return [next.length,0,'']
      while(start+8192<=n&&next.startsWith(old.slice(start,start+8192),start))start+=8192
    }
    while(start<n&&old.charCodeAt(start)===next.charCodeAt(start))start++
    while(tail+8192<=n-start&&next.endsWith(old.slice(old.length-tail-8192,old.length-tail),next.length-tail))tail+=8192
    while(tail<n-start&&old.charCodeAt(old.length-1-tail)===next.charCodeAt(next.length-1-tail))tail++
    const inserted=next.slice(start,next.length-tail)
    return [start,tail,inserted]
  }
  function compactPage(u){
    if(!u.history.length||u.history.length>10||!u.history.every(h=>typeof h==='string')||
       u.history.reduce((n,h)=>n+h.length,0)<262144)return u
    let base=u.text,shared=0
    const edits=u.history.map(h=>{
      const step=editSlice(base,h)
      shared+=step[0]+step[1]
      base=h
      return step
    })
    return shared<4096?u:{...u,history:{format:'android-undo-1',edits}}
  }
  function applyEdit(text,step,limit=40*MiB){
    if(!Array.isArray(step)||step.length!==3)failPage()
    const [start,tail,value]=step
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(tail)||start<0||tail<0||
       start+tail>text.length||typeof value!=='string'||start+tail+value.length>limit)failPage()
    return text.slice(0,start)+value+text.slice(text.length-tail)
  }
  // A small edit at each end must not make the intervening novel part of
  // the journal. Split only on verified equal runs, using original offsets.
  function sparseEdits(old,start,tail,value){
    const edits=[]
    function split(at,source,add,depth){
      const [left,right,insert]=editSlice(source,add)
      const remove=source.length-left-right
      if(!remove&&!insert.length)return
      at+=left
      if(depth<6&&Math.min(remove,insert.length)>512){
        // A common phrase may repeat thousands of times. Prefer the nearest
        // match on either side, not the first occurrence in the window.
        for(const fraction of [0.5,0.25,0.75]){
          const mid=Math.floor(insert.length*fraction)
          const anchor=insert.slice(mid,mid+64)
          const center=Math.min(mid,remove-64)
          const low=Math.max(0,center-32768)
          const high=Math.min(remove,center+32768+64)
          let match=center
          if(!old.startsWith(anchor,at+center)){
            const window=old.slice(at+low,at+high)
            const l=window.lastIndexOf(anchor,center-low)
            const r=window.indexOf(anchor,center-low)
            if(l<0&&r<0)continue
            match=low+(l<0||r>=0&&r-(center-low)<center-low-l?r:l)
          }
          split(at,old.slice(at,at+match),insert.slice(0,mid),depth+1)
          split(at+match+64,old.slice(at+match+64,at+remove),insert.slice(mid+64),depth+1)
          return
        }
      }
      edits.push([at,remove,insert])
    }
    split(start,old.slice(start,old.length-tail),value,0)
    return edits
  }
  function applySparse(text,edits){
    if(!Array.isArray(edits)||!edits.length||edits.length>64)failPage()
    let at=0,next=''
    for(const edit of edits){
      if(!Array.isArray(edit)||edit.length!==3)failPage()
      const [start,remove,add]=edit
      if(!Number.isSafeInteger(start)||start<at||!Number.isSafeInteger(remove)||remove<0||
         start+remove>text.length||typeof add!=='string')failPage()
      next+=text.slice(at,start)+add
      at=start+remove
    }
    if(next.length+text.length-at>41*MiB)failPage()
    return next+text.slice(at)
  }
  const supportsPieces=()=>typeof window!=='undefined'&&(window.maguaLocalPieces===1||window.MaguaNative?.localPieces?.()===1)
  const tooBig=()=>{throw Object.assign(Error('章节或历史超出本机限制'),{code:'TOO_LARGE'})}
  function checkPieces(p){
    if(!Array.isArray(p.parts)||p.parts.length>4096||!Array.isArray(p.layout)||!p.layout.length||
       !Number.isSafeInteger(p.stored)||p.stored<1||!Number.isSafeInteger(p.expanded)||p.expanded>160*MiB)failPage()
    let physical=p.stored,total=0
    const keys=new Set(),used=new Set()
    for(const part of p.parts){
      if(!Array.isArray(part)||part.length!==3)failPage()
      const [key,size,length]=part
      if(!/^[a-f0-9]{64}$/.test(key)||keys.has(key)||!Number.isSafeInteger(size)||size<3||
         !Number.isSafeInteger(length)||length<1||length>131073||size<length+2)failPage()
      keys.add(key)
      physical+=size
    }
    for(const [index,list] of p.layout.entries()){
      if(!Array.isArray(list))failPage()
      let length=0
      for(const i of list){
        if(!Number.isSafeInteger(i)||!p.parts[i])failPage()
        used.add(i)
        length+=p.parts[i][2]
        total+=p.parts[i][1]-2
      }
      if(index===0&&length!==p.length)failPage()
    }
    if(total>p.expanded||physical!==p.size||keys.size!==used.size)failPage()
  }
  function checkRow(u){
    const p=u.page
    if(p?.parts!==undefined)checkPieces(p)
    const limit=p?.parts?p.expanded:p?.size
    if(u.text!==null||!p||!/^[a-f0-9]{64}$/.test(p.key)||!/^[A-Za-z0-9+/]{43}=$/.test(p.hash)||
       !Number.isSafeInteger(p.length)||p.length<0||p.length>limit||
       !Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>limit||
       !Number.isSafeInteger(p.size)||p.size>40*MiB||typeof u.name!=='string'||typeof u.notes!=='string'||
       !Number.isSafeInteger(u.revision)||u.revision<1)failPage()
    return u
  }
  // Count unloaded chapters as well as their directory rows. Estimate new
  // rows with the exact key and fingerprint widths before replacing a view.
  // Count JSON quotes and escapes with bounded temporary buffers. A valid
  // surrogate pair must stay in one slice or JSON will count two escapes.
  function quotedBytes(text){
    let bytes=2
    for(let i=0;i<text.length;){
      let end=Math.min(i+65536,text.length)
      if(end<text.length&&/[\ud800-\udbff]/.test(text[end-1])&&/[\udc00-\udfff]/.test(text[end]))end++
      bytes+=encoded(JSON.stringify(text.slice(i,end))).length-2
      i=end
    }
    return bytes
  }
  function unitBytes(u){
    if(typeof u.text!=='string'||!Array.isArray(u.history)||!u.history.every(h=>revisionText(h)!==undefined))
      return encoded(JSON.stringify(u)).length
    let size=encoded(JSON.stringify({...u,text:'',history:[]})).length+quotedBytes(u.text)-2
    for(const h of u.history){
      size+=quotedBytes(revisionText(h))
      if(typeof h!=='string')size+=encoded(JSON.stringify({text:'',revision:h.revision})).length-2
    }
    return size+Math.max(0,u.history.length-1)
  }
  function fitsPages(db){
    let size=0
    const compact=!supportsPieces()&&typeof window!=='undefined'&&window.MaguaNative?.chapterStorage?.()===1
    const records=db.records.map(b=>({...b,units:b.units.map(u=>{
      if(u.text===null){
        size+=checkRow(u).page.expanded??u.page.size
        return u
      }
      const raw=unitBytes(compact?compactPage(u):u)
      size+=raw
      if(raw>40*MiB&&!supportsPieces())size=Infinity
      const {id,name,notes,revision,sync}=u
      return {id,name,text:null,notes,revision,sync,page:{key:'0'.repeat(64),size:raw,length:u.text.length,bytes:raw,hash:'0'.repeat(44)}}
    })}))
    const header=encoded(JSON.stringify({...db,format:2,records,reuse:undefined})).length
    return header<=40*MiB&&header+size<=160*MiB
  }
  const unmigrated=new WeakMap()
  function pageIndex(raw){
    if(!raw)return open('novel',raw)
    const db=JSON.parse(raw)
    if(db.format!==2&&db.format!==3){
      const original=open('novel',raw)
      for(const b of original.records)for(const u of b.units){
        unmigrated.set(u,{text:u.text,revision:u.revision,book:b.id,base:original.generation})
      }
      return original
    }
    if(db.mode!=='novel'||!Number.isSafeInteger(db.generation)||db.generation<1||!Array.isArray(db.records))failPage()
    const ids=new Set()
    for(const b of db.records){
      if(!Array.isArray(b.units)||!b.units.some(u=>u.id===b.current)||typeof b.title!=='string'||typeof b.source!=='string')failPage()
      for(const item of [b,...b.units]){
        if(!/^[a-f0-9]{32}$/.test(item.id)||ids.has(item.id))failPage()
        ids.add(item.id)
      }
      b.units.forEach(checkRow)
      if(db.format===2&&b.units.some(u=>u.page.parts))failPage()
    }
    db.format=1
    return db
  }
  // A large mobile edit can include ten older copies. Keep the input event
  // small and transfer only immutable strings and a private metadata copy.
  async function preparePage(unit,raw=JSON.stringify(unit)){
    const bytes=encoded(raw)
    if(bytes.length>40*MiB)throw Object.assign(Error('章节及历史超出本机限制'),{code:'TOO_LARGE'})
    const key=hex(await sha256(bytes))
    const {id,name,text,notes,revision,sync}=unit
    if(typeof text!=='string')failPage()
    const body=encoded(JSON.stringify({id,name,text,notes,revision}))
    const hash=btoa(String.fromCharCode(...await sha256(body)))
    return {raw,row:{id,name,text:null,notes,revision,sync,page:{key,size:bytes.length,length:text.length,bytes:body.length,hash}}}
  }
  // A small insertion must not shift every later boundary. Reuse matching
  // spans from both ends and split only the middle. Every version stands alone.
  async function splitText(text,prior,hashOf,stable){
   const width=131072
   const left=[],right=[]
   let start=0,end=text.length
   const match=async(ref,at)=>{
     const value=text.slice(at,at+ref.length)
     // Only reuse an unchanged piece at its exact original boundary.
     // Entirely new history and ambiguous boundaries still take the hash path.
     const unchanged=stable&&(
       at===ref.offset&&at+ref.length<=stable.start||
       at===ref.offset+stable.delta&&at>=text.length-stable.tail)
     if(!unchanged&&await hashOf(value)!==ref.hash)return
     return {hash:ref.hash,length:ref.length,value}
   }
   if(prior&&prior.length<1024){
     let i=0,j=prior.length
     while(i<j&&prior[i].length<=end-start){
       const item=await match(prior[i],start)
       if(!item)break
       left.push(item)
       start+=item.length
       i++
     }
     while(j>i&&prior[j-1].length<=end-start){
       const item=await match(prior[j-1],end-prior[j-1].length)
       if(!item)break
       right.push(item)
       end-=item.length
       j--
     }
   }
   // Absorb a short tail so appending one character doesn't create a new file per key.
   if(start<end&&left.length&&left.at(-1).length<width/2)start-=left.pop().length
   if(start<end&&right.length&&right.at(-1).length<width/2)end+=right.pop().length
   while(start<end){
     let next=Math.min(start+width,end)
     if(next<end&&/[\ud800-\udbff]/.test(text[next-1]))next++
     const value=text.slice(start,next)
     left.push({value,length:value.length,hash:await hashOf(value)})
     start=next
   }
   return left.concat(right.reverse())
  }
  const pieceHash=async value=>hex(await sha256(encoded(JSON.stringify(value))))
  // Mixed mobile/desktop undo. Only the exact legacy {text, revision}
  // shape can be split. Unknown entries stay on the lossless original path.
  function revisionText(item){
    if(typeof item==='string')return item
    if(item&&!Array.isArray(item)&&typeof item.text==='string'&&Number.isSafeInteger(item.revision)&&item.revision>0&&
       Object.keys(item).length===2&&Object.hasOwn(item,'text')&&Object.hasOwn(item,'revision'))return item.text
    return undefined
  }
  function copyRevision(item){
    return typeof item==='string'||revisionText(item)===undefined?item:{...item}
  }
  function sameRevision(a,b){
    return typeof a==='string'?a===b:revisionText(a)!==undefined&&revisionText(a)===revisionText(b)&&a.revision===b.revision
  }
  // Keep the legacy tuple byte-for-byte for ordinary history. A 36 reader
  // rejects a fourth slot before editing, instead of dropping revision ids.
  function historyVersions(tuple){
    const old=tuple[0]?.history
    if(!Array.isArray(old))failPage()
    if(tuple.length===3&&!old.length)return
    const extra=tuple[3]
    if(tuple.length===4&&(old.length||extra?.format!=='mixed-1'||Object.keys(extra).length!==2))failPage()
    // The experimental Android writer kept the map in the first slot.
    const versions=tuple.length===3?old:extra.revisions
    if(!Array.isArray(versions)||versions.length!==tuple[2].length-1||
       !versions.some(x=>x!==null)||versions.some(x=>x!==null&&(!Number.isSafeInteger(x)||x<1)))failPage()
    return versions
  }
  async function preparePieces(unit,prior,reuse,stable){
    const {id,name,text,notes,revision,sync}=unit
    const history=unit.history.map(revisionText)
    const revisions=unit.history.some(item=>typeof item!=='string')?
      unit.history.map(item=>typeof item==='string'?null:item.revision):[]
    const known=new Set((prior?.parts||[]).map(p=>p[0]))
    const pieces=[],layout=[],writes=[],used=new Map()
    let expanded=encoded(JSON.stringify({...unit,text:'',history:[]})).length
    let offset=0
    let reference=prior?.layout?.[0].map(i=>{
      const [hash,,length]=prior.parts[i],part={hash,length,offset}
      offset+=length
      return part
    })
    for(const [i,value] of [text,...history].entries()){
      if(typeof value!=='string')failPage()
      // Historical strings equal to a known revision already have a complete
      // ordered list. Skip their text entirely, including the worker transfer.
      const spans=i&&reuse[i-1]>=0?prior.layout[reuse[i-1]].map(j=>({
        hash:prior.parts[j][0],length:prior.parts[j][2],size:prior.parts[j][1]
      })):await splitText(value,reference,pieceHash,i===0?stable:undefined)
      const list=[]
      if(i){
        expanded+=i===1?2:3
        const rev=revisions[i-1]
        if(rev!=null)expanded+=encoded(JSON.stringify({text:'',revision:rev})).length-2
      }
      for(const span of spans){
        let n=used.get(span.hash)
        if(n===undefined){
          const raw=JSON.stringify(span.value)
          n=pieces.length
          used.set(span.hash,n)
          pieces.push([span.hash,span.size??encoded(raw).length,span.length])
          if(!known.has(span.hash))writes.push([span.hash,raw])
        }
        expanded+=pieces[n][1]-2
        list.push(n)
      }
      layout.push(list)
      if(expanded>160*MiB)tooBig()
      reference=spans
    }
    const tuple=[{...unit,text:null,history:[]},pieces,layout]
    if(revisions.length)tuple.push({format:'mixed-1',revisions})
    const raw=JSON.stringify(tuple)
    const bytes=encoded(raw)
    const size=pieces.reduce((sum,p)=>sum+p[1],bytes.length)
    if(size>40*MiB)tooBig()
    const body=encoded(JSON.stringify({id,name,text,notes,revision}))
    const hash=btoa(String.fromCharCode(...await sha256(body)))
    const page={key:hex(await sha256(bytes)),size,length:text.length,bytes:body.length,hash,
      stored:bytes.length,expanded,parts:pieces,layout}
    return {raw,row:{id,name,text:null,notes,revision,sync,page},writes}
  }
  const prepare=job=>job.pieces?preparePieces(job.unit,job.prior,job.reuse,job.stable):preparePage(job.compact?compactPage(job.unit):job.unit)
  if(typeof DedicatedWorkerGlobalScope!=='undefined'&&self instanceof DedicatedWorkerGlobalScope){
    self.onmessage=async e=>{
      try{self.postMessage(await prepare(e.data))}
      catch(err){self.postMessage({error:err.code||'PAGE_INVALID'})}
    }
  }
  function backgroundPage(job){
    return new Promise((resolve,reject)=>{
      // Let the IME finish dispatching the edit before cloning the large strings.
      setTimeout(()=>{
        let worker,timer,finished=false
        function finish(result){
          if(finished)return
          finished=true
          clearTimeout(timer)
          worker?.terminate()
          if(!result)resolve(prepare(job))
          else if(result.error)reject(Object.assign(Error('章节保存失败'),{code:result.error}))
          else resolve(result)
        }
        try{
          worker=new Worker('book.js')
          worker.onmessage=e=>finish(e.data)
          worker.onerror=e=>{e.preventDefault();finish()}
          worker.onmessageerror=()=>finish()
          timer=setTimeout(()=>finish(),15000)
          worker.postMessage(job)
        }catch{finish()}
      },0)
    })
  }
  // Capture the vault before the first await, including an explicit guest.
  function pageStorage(send,vault,pieces=supportsPieces()){
    const io=(op,text,base)=>send(op,{mode:'novel',vault,text,base})
    const saved=new WeakMap()
    // Reading positions change the index only. Compare every other field,
    // including drafts and same-revision history, before skipping serialization.
    const samples=new WeakMap(),legacy=new WeakMap()
    const android=typeof window!=='undefined'&&window.MaguaNative?.chapterStorage?.()===1
    function legacyDraft(u){
      const value=legacy.get(u)
      if(value?.damaged)return value
      return value&&value.revision===u.revision&&value.original===u.text?{text:value.text,cursor:value.cursor,revision:u.revision}:null
    }
    function sample(u){
      const {text,history,...rest}=u
      return {text,history:history.map(copyRevision),rest:JSON.stringify(rest)}
    }
    function same(a,b){
      return a&&a.text===b.text&&a.rest===b.rest&&a.history.length===b.history.length&&
        a.history.every((value,i)=>sameRevision(value,b.history[i]))
    }
    // Keep one immutable string per unique history block. A slice alone
    // can pin its entire parent, so detach new blocks before retaining them.
    // Discard blocks as soon as the last checkpoint using them rotates out.
    const historyBlocks=new WeakMap()
    function shareHistory(u,snap,page){
      if(!page.parts||!snap.history.length||Object.isFrozen(u.history)||snap.history.length!==u.history.length||
         !snap.history.every((h,i)=>sameRevision(h,u.history[i])))return
      const previous=historyBlocks.get(u)
      const leaves=new Map()
      for(const [i,item] of snap.history.entries()){
        const h=revisionText(item)
        let text='',offset=0
        for(const j of page.layout[i+1]){
          const [key,,length]=page.parts[j]
          let part=leaves.get(key)??previous?.get(key)
          if(part===undefined)part=JSON.parse(JSON.stringify(h.slice(offset,offset+length)))
          leaves.set(key,part)
          text+=part
          offset+=length
        }
        if(typeof item==='string')u.history[i]=snap.history[i]=text
        else{
          snap.history[i]={...item,text}
          u.history[i]={...item,text}
        }
      }
      historyBlocks.set(u,leaves)
    }
    // Assemble the exact sync projection from verified JSON string bodies
    // during I/O. Avoid a second multi-megabyte JSON string on the UI thread.
    // A split surrogate or noncanonical input uses the original full encoder.
    function projectionBuffer(page,{id,name,notes,revision}){
      if(page.length<262144||page.bytes>40*MiB)return
      const head=encoded(JSON.stringify({id,name,text:''}).slice(0,-2))
      const tail=encoded('",'+JSON.stringify({notes,revision}).slice(1))
      let offset=head.length
      const positions=new Map()
      for(const i of page.layout[0]){
        if(!positions.has(i))positions.set(i,[])
        positions.get(i).push(offset)
        offset+=page.parts[i][1]-2
      }
      if(offset+tail.length!==page.bytes)return
      const bytes=new Uint8Array(page.bytes)
      bytes.set(head)
      bytes.set(tail,offset)
      return {bytes,positions}
    }
    async function read(row){
      if(row.text!==null)return row
      const {page}=checkRow(row)
      const raw=await io('pageRead',page.key)
      if(typeof raw!=='string')failPage()
      const bytes=encoded(raw)
      if(bytes.length!==(page.parts?page.stored:page.size)||hex(await sha256(bytes))!==page.key)failPage()
      let u=JSON.parse(raw)
      if(page.parts){
        if(!Array.isArray(u)||![3,4].includes(u.length)||JSON.stringify(u[1])!==JSON.stringify(page.parts)||
           JSON.stringify(u[2])!==JSON.stringify(page.layout))failPage()
        const revisions=historyVersions(u)
        let projectionParts=projectionBuffer(page,u[0])
        const values=[]
        // Modern bridges pair replies by request id. Overlap a
        // bounded group of disk reads with validating the preceding pieces.
        // Retain descriptor order even if the replies arrive out of order.
        const readPiece=async (index)=>{
          const [key,size,length]=page.parts[index]
          const data=await io('pageRead',key)
          if(typeof data!=='string')failPage()
          const body=encoded(data)
          if(body.length!==size||hex(await sha256(body))!==key)failPage()
          const value=JSON.parse(data)
          if(typeof value!=='string'||value.length!==length)failPage()
          const targets=projectionParts?.positions.get(index)
          if(targets){
            if(/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(value)||JSON.stringify(value)!==data)projectionParts=undefined
            else for(const offset of targets)projectionParts.bytes.set(body.subarray(1,-1),offset)
          }
          return value
        }
        const modern=pieces&&typeof window!=='undefined'&&window.maguaLocalPieces===1
        const width=android||modern?3:1
        for(let i=0;i<page.parts.length;i+=width){
          if(width===1)values.push(await readPiece(i))
          else{
            const group=await Promise.allSettled(page.parts.slice(i,i+width).map((_,j)=>readPiece(i+j)))
            for(const part of group){
              if(part.status==='rejected')throw part.reason
              values.push(part.value)
            }
          }
        }
        // A history can repeat nearly every piece of the current chapter.
        // Keep strings concatenated so WebView can share the verified leaves
        // until a consumer actually needs a flat copy (e.g. full export).
        const [text,...history]=page.layout.map(list=>{
          let value=''
          for(const i of list)value+=values[i]
          return value
        })
        if(revisions)for(const [i,revision] of revisions.entries()){
          if(revision!==null)history[i]={text:history[i],revision}
        }
        u={...u[0],text,history}
        if(history.length)historyBlocks.set(u,new Map(page.parts.map(([key],i)=>[key,values[i]])))
        const projection=projectionParts?.bytes??encoded(JSON.stringify({id:u.id,name:u.name,text,notes:u.notes,revision:u.revision}))
        if(projection.length!==page.bytes||btoa(String.fromCharCode(...await sha256(projection)))!==page.hash)failPage()
      }
      expandAndroidHistory(u)
      if(u.id!==row.id||u.revision!==row.revision||u.notes!==row.notes||u.name!==row.name||
         typeof u.text!=='string'||u.text.length!==page.length||typeof u.input!=='string'||
         !Array.isArray(u.history)||!Array.isArray(u.messages))failPage()
      saved.set(u,row)
      samples.set(u,sample(u))
      return u
    }
    // Duplicate open gestures can arrive before the first bridge reply.
    // Only share this exact row in this shelf, never cache across a retry.
    const opening=new WeakMap()
    async function load(book,row){
      if(row.text!==null)return row
      const i=book.units.indexOf(row)
      if(i<0)failPage()
      const pending=opening.get(row)
      if(pending?.book===book)return pending.job
      const job=loadRow(book,row,i)
      opening.set(row,{book,job})
      try{return await job}finally{if(opening.get(row)?.job===job)opening.delete(row)}
    }
    async function loadRow(book,row,i){
      const u=await read(row)
      if(android&&!row.page.parts){
        try{
          const payload=await io('pageRescueRead',row.page.key)
          if(payload){
            const item=JSON.parse(payload)
            if(item.id!==row.id||item.key!==row.page.key||item.version!==1)failPage()
            const text=applyEdit(u.text,item.edit,80*MiB)
            if(!Number.isSafeInteger(item.cursor)||item.cursor<0||item.cursor>text.length)failPage()
            if(text!==u.text)legacy.set(u,{text,cursor:item.cursor,revision:u.revision,original:u.text})
          }
        }catch{legacy.set(u,{damaged:true})}
      }
      if(i<0||book.units[i]!==row)failPage()
      book.units[i]=u
      return u
    }
    // The visible section is small. Keep its exact source boundaries so a
    // burst of edits need not rescan a multi-million-character prefix.
    const ranges=new WeakMap()
    function edited(u,old,parts){
      if(!pieces||!parts)return
      const before=samples.get(u)??unmigrated.get(u)
      if(!before)return
      const prev=ranges.get(u),start=parts.start,tail=parts.remaining
      if(before.text===old||prev&&prev.base===before.text&&prev.next===old&&prev.start===start&&prev.tail===tail){
        const raw=parts.source
        if(typeof raw==='string'&&start+tail+raw.length===u.text.length){
          ranges.set(u,{base:before.text,next:u.text,start,tail,raw})
          return
        }
      }
      ranges.delete(u)
    }
    async function originalKey(before){
      if(!before.key)before.key=pieceHash([before.book,before.revision,before.text])
      return before.key
    }
    let writingDraft=Promise.resolve(),recent,committing
    // Order side writes separately from the chapter writer. In particular a
    // blocked pageCommit acknowledgement cannot hold the next edit hostage.
    async function journal(u,base,cursor){
      const next=u.text,range=ranges.get(u)
      const before=samples.get(u)??unmigrated.get(u)
      const row=saved.get(u)
      if(!before||!row&&before.base!==base)return false
      const flight=committing
      const task=async()=>{
        async function put(old,key,generation,original){
          if(recent?.unit===u&&recent.key===key&&recent.base===generation&&recent.text===next)return true
          if(old===next){
            if(recent?.unit===u&&recent.key===key&&recent.base===generation){
              await io('pageDraftPut','',generation)
              recent=undefined
            }
            return false
          }
          let edit
          if(range&&range.base===old&&range.next===next){
            const [left,right,add]=editSlice(old.slice(range.start,old.length-range.tail),range.raw)
            edit=[range.start+left,range.tail+right,add]
          }else edit=editSlice(old,next)
          const [start,tail,inserted]=edit
          const meta={base:generation,unit:u.id,key,cursor,...(original?{original:true}:{})}
          const write=async body=>{
            const draft=JSON.stringify([hex(await sha256(encoded(body))),body])
            await io('pageDraftPut',draft,generation)
          }
          const legacy=inserted.length<=MiB?JSON.stringify({...meta,start,tail,inserted}):null
          const size=legacy?encoded(legacy).length:Infinity
          let failure
          if(size<=MiB){
            try{await write(legacy)}
            catch(error){
              if(error?.code!=='LOW_SPACE'||size<1024)throw error
              failure=error
            }
          }
          // Prefer the 15 reader's single edit. Only extend the local record
          // when it cannot fit. No partial recovery is ever written.
          if(size>MiB||failure){
            if(inserted.length-(old.length-start-tail)>MiB)return false
            const edits=sparseEdits(old,start,tail,inserted)
            if(!edits.length||edits.reduce((n,e)=>n+e[2].length,0)>MiB)return false
            const body=JSON.stringify({...meta,format:'ranges-1',edits})
            const bytes=encoded(body).length
            if(bytes>MiB||bytes>=size){
              if(failure)throw failure
              return false
            }
            await write(body)
          }
          recent={unit:u,key,base:generation,text:next}
          return true
        }
        const key=row?.page.key??await originalKey(before)
        try{return await put(before.text,key,base,!row)}
        catch(error){
          // A native transaction may already have committed, with its reply
          // still pending. Only an exact readback proves this is our new base.
          if(!flight||flight.u!==u||flight.base!==base||await io('load')!==flight.header)throw error
          return put(flight.text,flight.key,base+1,false)
        }
      }
      const work=writingDraft.then(task)
      writingDraft=work.catch(()=>false)
      return work
    }
    function canProtect(u){
      return pieces&&!!u&&(saved.has(u)||unmigrated.has(u))
    }
    async function backup(u,base,cursor){
      if(pieces)return journal(u,base,cursor)
      if(!android||legacy.get(u)?.damaged)return false
      const before=samples.get(u),row=saved.get(u)
      if(!before||!row||before.text===u.text)return false
      const key=row.page.key,edit=editSlice(before.text,u.text)
      const body=JSON.stringify({version:1,id:row.id,key,edit,cursor})
      await io('pageRescuePut',key+'\n'+body,base)
      return true
    }
    async function recovery(db,inspect=false){
      if(!pieces)return null
      const raw=await io('pageDraftGet','')
      if(!raw)return null
      const [key,body]=JSON.parse(raw)
      if(typeof body!=='string'||key!==hex(await sha256(encoded(body))))failPage()
      const info=JSON.parse(body)
      if(info.base<db.generation)return null
      if(info.base!==db.generation)failPage()
      if(inspect)return true
      const book=db.records.find(b=>b.units.some(u=>u.id===info.unit))
      const row=book?.units.find(u=>u.id===info.unit)
      if(!row)failPage()
      if(info.original){
        const original=unmigrated.get(row)
        if(!original||original.base!==db.generation||await originalKey(original)!==info.key)failPage()
      }else if(row.page?.key!==info.key)failPage()
      const u=await read(row)
      const {start,tail,inserted,cursor}=info
      const many=info.format==='ranges-1'
      if(info.format!==undefined&&!many)failPage()
      if(many&&(start!==undefined||tail!==undefined||inserted!==undefined||encoded(body).length>MiB))failPage()
      const text=many?applySparse(u.text,info.edits):applyEdit(u.text,[start,tail,inserted],41*MiB)
      const at=many?info.edits[0][0]:start
      const fallback=many?at+info.edits[0][2].length:at+inserted.length
      return {book,row,u,text,at,cursor:Number.isSafeInteger(cursor)&&cursor>=0&&cursor<=text.length?cursor:fallback,
        dismiss:()=>io('pageDraftPut','',info.base)}
    }
    // A broken optional journal must not hide the saved shelf. Allow an
    // independent snapshot and require explicit confirmation before dismissal.
    async function review(db){
      try{return await recovery(db)}
      catch{
        const raw=await io('pageDraftGet','')
        if(!raw)failPage()
        return {damaged:true,raw,dismiss:async()=>{
          if(await io('pageDraftGet','')!==raw)failPage()
          return io('pageDraftPut','',db.generation)
        }}
      }
    }
    // Comparing immutable strings once at save time is cheaper than
    // encoding and hashing every unchanged directory entry on every save.
    // Never rely on a visible selection alone as proof of unchanged prose.
    function stableEnds(u,old,next){
      const range=ranges.get(u)
      if(!range||range.base!==old||range.next!==next)return
      const {start,tail}=range
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(tail)||start<0||tail<0||
         start+tail>Math.min(old.length,next.length))return
      if(!next.startsWith(old.slice(0,start))||!next.endsWith(old.slice(old.length-tail)))return
      return {start,tail,delta:next.length-old.length}
    }
    async function save(db,base,editing,coalesce=false){
      if(db.mode!=='novel'||db.format!==1)failPage()
      const jobs=[]
      const index={...db,format:2,generation:base+1,records:db.records.map(b=>{
        const units=b.units.map((u,i)=>{
          if(u.text===null)return checkRow(u)
          const snap=sample(u)
          if(same(samples.get(u),snap))return saved.get(u)
          const strings=snap.history.every(h=>typeof h==='string')
          const valid=strings||(pieces&&snap.history.every(h=>revisionText(h)!==undefined))
          const large=valid&&snap.history.reduce((n,h)=>n+revisionText(h).length,snap.text.length)>=262144
          const offload=typeof window!=='undefined'&&typeof window.MaguaNative?.saveShelf==='function'&&
            typeof Worker==='function'&&large
          const split=pieces&&valid&&(large||(strings&&saved.get(u)?.page.parts!==undefined))
          const copy=offload||split?Object.assign(JSON.parse(JSON.stringify({...u,text:null,history:null})),
            {text:snap.text,history:snap.history}):null
          const prior=saved.get(u)?.page
          const sampleBefore=samples.get(u)
          const known=prior?.parts&&sampleBefore?[sampleBefore.text,...sampleBefore.history.map(revisionText)]:[]
          const reuse=split?snap.history.map(value=>known.indexOf(revisionText(value))):[]
          if(split)copy.history=snap.history.map((h,n)=>reuse[n]<0?h:typeof h==='string'?'':{...h,text:''})
          const stable=split&&prior?.parts&&sampleBefore?stableEnds(u,sampleBefore.text,snap.text):undefined
          jobs.push({u,units:()=>units,i,snap,offload,job:copy?{unit:copy,pieces:split,prior,reuse,stable,compact:android&&!pieces}:null,
            raw:copy?null:JSON.stringify(android&&!pieces?compactPage(u):u)})
          return null
        })
        return {...b,units}
      })}
      delete index.reuse
      const head=JSON.stringify({...index,records:undefined})
      const active=pieces&&editing&&jobs.find(job=>job.u===editing&&(job.job?.pieces||unmigrated.has(editing)||coalesce))
      // A failed side copy must never prevent a normal, smaller commit.
      const protectedDraft=active&&await journal(editing,base,db.resume?.cursor).catch(()=>false)
      const changed=()=>coalesce&&active&&editing.text!==active.snap.text&&canProtect(editing)
      try{
        // The side journal may have waited on an earlier write. If input
        // advanced meanwhile, protect it before launching a stale worker.
        if(changed()&&await backup(editing,base,db.resume?.cursor).catch(()=>false))return false
        for(const job of jobs){
          const {u,i}=job
          const {row,raw,writes}=job.job?(job.offload?await backgroundPage(job.job):await prepare(job.job)):
            await preparePage(JSON.parse(job.raw),job.raw)
          checkRow(row)
          if(changed()&&await backup(editing,base,db.resume?.cursor).catch(()=>false))return false
          for(const [key,part] of writes||[])await io('pagePut',key+'\n'+part,base)
          if(saved.get(u)?.page.key!==row.page.key)await io('pagePut',row.page.key+'\n'+raw,base)
          job.units()[i]=row
        }
        const header=JSON.parse(head)
        if(index.records.some(b=>b.units.some(u=>u.page.parts))){
          if(!pieces)failPage()
          header.format=3
        }
        const text=JSON.stringify({...header,records:index.records})
        pageIndex(text)
        const headerSize=encoded(text).length
        let expanded=headerSize,size=headerSize
        for(const b of index.records)for(const {page} of b.units){
          expanded+=page.expanded??page.size
          size+=page.size
        }
        if(Math.max(size,expanded)>160*MiB||headerSize>40*MiB)tooBig()
        if(changed()&&await backup(editing,base,db.resume?.cursor).catch(()=>false))return false
        if(active)committing={u:editing,base,text:active.snap.text,key:active.units()[active.i].page.key,header:text}
        try{await io('pageCommit',text,base)}
        catch(error){
          // The OS can durably replace the directory before the WebView receives its reply.
          // A different generation (even with the same chapter text) is never proof.
          if(!pieces||await io('load').catch(()=>null)!==text)throw error
        }
        if(recent?.base===base)recent=undefined
        for(const {u,units,i,snap} of jobs){
          unmigrated.delete(u)
          ranges.delete(u)
          shareHistory(u,snap,units()[i].page)
          saved.set(u,units()[i])
          samples.set(u,snap)
        }
      }catch(error){
        if(protectedDraft)throw Object.assign(Error('整章保存失败，已保留本次正文改动。重开后可查看恢复稿。'),{code:'PAGE_DRAFT',cause:error})
        throw error
      }finally{committing=undefined}
    }
    // Called only after the last edit has been acknowledged.
    function release(db,current){
      for(const book of db.records)for(const [i,u] of book.units.entries()){
        if(u!==current&&saved.has(u))book.units[i]=saved.get(u)
      }
    }
    function copyShelf(db){
      // Clone mutable fields, but share the immutable prose. Serializing ten
      // full revisions just to start a sync allocates another entire shelf.
      const records=db.records.map(book=>({...book,units:book.units.map(u=>
        u.text===null?u:{...u,text:null,history:undefined})}))
      const copy=JSON.parse(JSON.stringify({...db,records}))
      for(const [b,book] of db.records.entries())for(const [i,u] of book.units.entries()){
        if(u.text===null)continue
        const unit=copy.records[b].units[i]
        unit.text=u.text
        unit.history=u.history.map(copyRevision)
      }
      return copy
    }
    async function snapshot(db,sparse=false,required=new Set()){
      const copy=copyShelf(db),reuse={}
      delete copy.reuse
      for(const book of copy.records)for(const [i,row] of book.units.entries()){
        if(row.text!==null)continue
        const {id,page}=checkRow(row),hashes=copy.online?.hashes
        const text=hashes?.[id+':text']
        if(sparse&&!required.has(id)&&hashes?.[id]===page.hash&&text){
          reuse[id]={book:book.id,length:page.length,bytes:page.bytes,hash:page.hash,text}
        }else book.units[i]=await read(row)
      }
      if(Object.keys(reuse).length)copy.reuse=reuse
      return copy
    }
    return {read,load,save,release,copyShelf,snapshot,recovery,review,backup,legacyDraft,canProtect,edited}
  }
  function localPages(){
    return typeof window!=='undefined'&&!!globalThis.crypto?.subtle&&(window.maguaLocalPages===1||window.MaguaNative?.localPages?.()===1)
  }
  function shelfLimit(mode) {
    if(mode==='novel'&&localPages())return 160*MiB
    // A pre-upgrade native bridge still has an 8 MiB LOCAL file limit.
    if(mode==='novel'&&typeof window!=='undefined'&&
      (window.maguaNovelStorage===40||window.MaguaNative?.novelStorage?.()===40))return 40*1024*1024
    return 8*1024*1024
  }
  function previewImport(mode, file, shelf) {
    if (!file || typeof file.text !== 'string' || !file.text.trim()) throw Error('文件为空')
    let records
    if (file.name.toLowerCase().endsWith('.json')) {
      let source
      try { source = open(mode,file.text) }
      catch { throw Error('只接受本区导出的手机快照，不能跨区或覆盖导入') }
      if (!source?.records.length) throw Error('快照里没有内容')
      records=source.records.map(r=>{
        const copy=record(mode,r.title+' · 副本',r.source)
        copy.units=r.units.map(u=>{
          const next=unit(u.name,u.text)
          if (!u.history.every(x=>typeof x==='string'||(mode==='novel'&&revisionText(x)!==undefined)) || !u.messages.every(x=>Array.isArray(x)&&x.length===2&&x.every(t=>typeof t==='string')))throw Error('快照记录不完整')
          Object.assign(next,{input:u.input,notes:u.notes,messages:u.messages,history:u.history.slice(0,10).map(revisionText)})
          // IDs and revision ownership never transfer from an imported archive.
          if (u.proposal!==null) {
            if(typeof u.proposal?.text!=='string') throw Error('候选格式无效')
            next.proposal={text:u.proposal.text,external:true}
          }
          if(u.id===r.current)copy.current=next.id
          return next
        })
        return copy
      })
    } else {
      if (!/\.(txt|md|markdown)$/i.test(file.name) || mode==='roleplay')throw Error('请选择本区手机快照，或在写作区导入 TXT、Markdown')
      const name=file.name.replace(/\.[^.]+$/,'').slice(0,80)||'导入'
      const r=record(mode,name,mode==='fanfic'?file.text:'')
      if(mode!=='fanfic')r.units[0].text=file.text
      records=[r]
    }
    const next={...shelf,records:[...records,...shelf.records],generation:shelf.generation+1}
    const fits=mode==='novel'&&localPages()?fitsPages(next):encoded(JSON.stringify(next)).length<=shelfLimit(mode)
    if (!fits&&mode==='novel'&&localPages())throw Error('导入后单章和历史超过 40 MiB，或书架超过 160 MiB，原件未改变')
    if (!fits)throw Error('导入后将超出本区 '+(shelfLimit(mode)/1048576)+' MiB 的测试上限，原件未改变')
    return records
  }
  // Only literal matches. A longer alias at the same position wins. Never evaluate a submitted expression.
  function aliasReport(input,sample){
    const aliases=[...new Set(input.split(/[、,，]/).map(s=>s.trim()).filter(Boolean))].sort((a,b)=>b.length-a.length)
    if(aliases.length<2||aliases.length>10||aliases.some(a=>a.length>30))throw Error('请用逗号分开 2 到 10 个不同的称呼，每个不超过 30 字')
    if(!sample.trim()||sample.length>120000)throw Error('请用 1 到 120000 字的样本')
    const counts=new Map(aliases.map(a=>[a,{n:0,lines:new Set()}]))
    sample.split(/\r?\n/).forEach((line,index)=>{
      for(let pos=0;pos<line.length;){
        const match=aliases.find(a=>line.startsWith(a,pos))
        if(!match){pos++;continue}
        const item=counts.get(match)
        item.n++
        if(item.lines.size<5)item.lines.add(index+1)
        pos+=match.length
      }
    })
    const rows=[...counts].map(([a,v])=>a+' · '+v.n+' 次'+(v.n?'（第 '+[...v.lines].join('、')+' 行）':''))
    const mixed=[...counts.values()].filter(v=>v.n).length>1
    return [mixed?'出现多种称呼，请核对是否符合人物关系。':'未发现多种指定称呼并用。',...rows].join('\n')
  }
  // Android can copy unchanged JSON string literals from the last verified file.
  // Offsets are UTF-16 in both JS and Java. Only exact chapter text and undo
  // strings can be reused. Sync proofs and unknown fields are sent each time.
  function androidShelf(db,previous,windowEdit) {
    return encodeShelf(db,previous,db.generation+1,windowEdit)
  }
  // Only a byte-for-byte round trip of this exact saved revision can
  // provide offsets for a first edit. Older import formats may differ.
  function androidBase(db,raw){
    const packed=encodeShelf(db,null,db.generation)
    if(packed.text===raw)return packed.literals
  }
  function encodeShelf(db,previous,generation,windowEdit) {
    const literals=new Map(),parts=[]
    let raw='',offset=0
    const add=s=>{raw+=s;offset+=s.length}
    // Preserve property order too. A retry and a regular full save must be byte-identical.
    const object=(value,fields)=>{
      let comma=''
      add('{')
      for(const key of Object.keys(value)){
        const custom=Object.hasOwn(fields,key)
        const encoded=custom?null:JSON.stringify(value[key])
        if(encoded===undefined)continue
        add(comma+JSON.stringify(key)+':')
        comma=','
        if(custom)fields[key](value[key])
        else add(encoded)
      }
      add('}')
    }
    const array=(items,item)=>{
      add('[')
      for(let i=0;i<items.length;i++){
        if(i)add(',')
        item(items[i],i)
      }
      add(']')
    }
    const literal=(key,text,priorKey)=>{
      const start=offset
      const reusable=typeof text==='string'&&text.length>=1024
      const source=reusable&&previous?.generation===db.generation&&previous.literals
      let old=source&&source.get(key)
      // The first edit shifts the chapter body and its undo stack by one.
      // Reuse a shifted literal only if the full string still matches.
      if(source&&priorKey&&old?.text!==text)old=source.get(priorKey)
      // Reuse both unchanged sides only with an exact, acknowledged value.
      // Only plain old literals have a 1:1 mapping from UTF-16 to JSON here.
      // A previous newline, backslash or escaped surrogate takes the full path.
      const edit=old&&windowEdit?.key===key&&windowEdit.parts
      const left=edit?.start,right=edit?.remaining
      const patch=edit&&old.end-old.start===old.text.length+2&&left+right>=65536&&
        left+right<=old.text.length&&left+right<=text.length&&
        text.startsWith(old.text.slice(0,left))&&text.endsWith(old.text.slice(old.text.length-right))&&
        !/[\ud800-\udbff]/.test(text[left-1]||'')&&!/[\udc00-\udfff]/.test(text[text.length-right]||'')
      if(old&&text===old.text){
        parts.push(raw,[old.start,old.end])
        raw=''
        offset+=old.end-old.start
      }else if(patch){
        const piece=JSON.stringify(text.slice(left,text.length-right))
        parts.push(raw,[old.start,old.end,left,right,piece])
        raw=''
        offset+=left+right+piece.length
      }else add(JSON.stringify(text)??'null')
      if(reusable)literals.set(key,{text,start,end:offset})
    }
    const writeUnit=u=>object(u,{
      history:items=>array(items,(value,i)=>literal(u.id+':'+i,value,i?u.id+':'+(i-1):u.id)),
      text:value=>literal(u.id,value)
    })
    const writeBook=b=>object(b,{units:items=>array(items,writeUnit)})
    object({...db,generation},{records:items=>array(items,writeBook)})
    return {text:parts.length?JSON.stringify([...parts,raw]):raw,
      from:parts.length?previous.stamp:'',generation,literals}
  }
  // Scoped to one mounted counter. Appending a candidate only needs a scan
  // of the suffix. Replacements, undo and edits in the middle take the full path.
  function characterCounter(){
    let previous='',count=0
    return text=>{
      if(text===previous)return count
      const append=previous.length>0 && text.length>previous.length && text.startsWith(previous)
      const start=append?previous.length:0
      count=(append?count:0)+text.length-start
      const pair=/[\uD800-\uDBFF][\uDC00-\uDFFF]/g
      // A high surrogate may be the last unit of an unfinished IME edit.
      pair.lastIndex=Math.max(0,start-1)
      while(pair.test(text))count--
      previous=text
      return count
    }
  }
  // A single huge, unbroken paragraph can occupy WebView layout for seconds.
  // Keep a single revision and history. Only the visible textarea is paged.
  // Search the source, never a rendered slice. A repeated search keeps
  // no list of hits and wraps at either end of the chapter.
  function findInChapter(text,needle,start,end,back=false){
    if(!needle)return -1
    if(back){
      const at=start>=needle.length?text.lastIndexOf(needle,start-needle.length):-1
      return at<0?text.lastIndexOf(needle):at
    }
    const at=text.indexOf(needle,end)
    return at<0?text.indexOf(needle):at
  }
  function textPages(text,editor=false){
    // Thousands of short lines can be just as expensive to lay out as
    // one long paragraph. Keep a source map for short CRLF imports too.
    if(text.length<=131072&&!(editor&&text.includes('\r'))){
      if(text.length<=8192)return null
      let at=-1
      for(let n=0;n<4096;n++)if((at=text.indexOf('\n',at+1))<0)return null
    }
    const cuts=[0]
    for(let from=0;text.length-from>9216;){
      const limit=from+8192,tail=text.slice(limit-1024,limit)
      const stop=tail.lastIndexOf('\n')
      const end=stop>=0?stop:Math.max(tail.lastIndexOf('。'),tail.lastIndexOf('！'),tail.lastIndexOf('？'),tail.lastIndexOf(' '))
      from=end<0?limit:limit-1024+end+1
      if(/[\ud800-\udbff]/.test(text[from-1])||text[from-1]==='\r'&&text[from]==='\n')from++
      cuts.push(from)
    }
    cuts.push(text.length)
    let part=0,raw,shown,prefix,suffix,points=characterCounter()(text)
    function select(index){
      if(!Number.isInteger(index)||index<0||index>=cuts.length-1)throw Error('这段已变动，请重新定位')
      part=index
      // The text outside the selected range never changes while typing.
      // Slicing the previous concatenation on each key can flatten megabytes.
      prefix=text.slice(0,cuts[part])
      suffix=text.slice(cuts[part+1])
      raw=text.slice(cuts[part],cuts[part+1])
      shown=raw.replace(/\r\n?/g,'\n')
      return shown
    }
    // Textarea offsets are UTF-16 with LF line endings. Stored positions
    // belong to the full, original text, including any CRLF before the caret.
    function offset(at){
      if(shown.length===raw.length)return at
      let j=0
      for(let i=0;i<at;i++,j++)if(raw[j]==='\r'&&raw[j+1]==='\n')j++
      return j
    }
    select(0)
    return {
      get index(){return part},get size(){return cuts.length-1},
      get value(){return shown},get source(){return raw},get start(){return cuts[part]},
      get remaining(){return text.length-cuts[part+1]},get count(){return points},
      select,
      locate(cursor,preferred,end=cursor){
        if(!Number.isInteger(cursor)||cursor<0||end<cursor||end>text.length)throw Error('位置已变动，请重新定位')
        const i=cuts.indexOf(preferred)
        // A cross-section replacement can leave the caret just beyond the
        // original cut. Reopen the same pair, including the preceding text.
        const keep=i>=0&&i<cuts.length-1&&cursor>=preferred&&
          (cursor<=cuts[i+1]||cursor<=cuts[i+2]&&cursor-preferred<=18432)
        const k=keep?i:
          cursor===text.length?cuts.length-2:cuts.findIndex(pos=>pos>cursor)-1
        // Join only the cuts crossed by this hit. No duplicate characters
        // in adjacent sections, even when replacing the entire selection.
        while(cuts[k+1]<end)cuts.splice(k+1,1)
        select(k)
        return this.local(cursor)
      },
      local(cursor){return raw.slice(0,Math.max(0,cursor-cuts[part])).replace(/\r\n/g,'\n').length},
      absolute(cursor){return cuts[part]+offset(cursor)},
      edit(value){
        if(value===shown)return text
        let next=value
        if(raw.includes('\r')){
          let a=0,b=0,n=Math.min(shown.length,value.length)
          while(a<n&&shown[a]===value[a])a++
          while(b<n-a&&shown[shown.length-b-1]===value[value.length-b-1])b++
          next=raw.slice(0,offset(a))+value.slice(a,value.length-b)+raw.slice(offset(shown.length-b))
        }
        const left=prefix[prefix.length-1]||'',right=suffix[0]||''
        points+=characterCounter()(left+next+right)-characterCounter()(left+raw+right)
        text=prefix+next+suffix
        for(let i=part+1;i<cuts.length;i++)cuts[i]+=next.length-raw.length
        raw=next
        shown=value
        return text
      }
    }
  }
  return {id, revisionText, findInChapter, textPages, shelfLimit, pageIndex, pageStorage, fitsPages, localPages, previewImport, modes, unit, record, open, baseline, eligible, change, accept, aliasReport, androidShelf, androidBase, characterCounter}
})()
if (typeof module !== 'undefined') module.exports = Book
