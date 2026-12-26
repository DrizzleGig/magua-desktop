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
    if (checkpoint) u.history = [u.text,...u.history].slice(0,10)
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
  function checkRow(u){
    const p=u.page
    if(u.text!==null||!p||!/^[a-f0-9]{64}$/.test(p.key)||!/^[A-Za-z0-9+/]{43}=$/.test(p.hash)||
       !Number.isSafeInteger(p.length)||p.length<0||p.length>p.size||
       !Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>p.size||
       !Number.isSafeInteger(p.size)||p.size>40*MiB||typeof u.name!=='string'||typeof u.notes!=='string'||
       !Number.isSafeInteger(u.revision)||u.revision<1)failPage()
    return u
  }
  // Count unloaded chapters as well as their directory rows. Estimate new
  // rows with the exact key and fingerprint widths before replacing a view.
  function fitsPages(db){
    let size=0
    const records=db.records.map(b=>({...b,units:b.units.map(u=>{
      if(u.text===null){
        size+=checkRow(u).page.size
        return u
      }
      const raw=encoded(JSON.stringify(u)).length
      size+=raw
      if(raw>40*MiB)size=Infinity
      const {id,name,notes,revision,sync}=u
      return {id,name,text:null,notes,revision,sync,page:{key:'0'.repeat(64),size:raw,length:u.text.length,bytes:raw,hash:'0'.repeat(44)}}
    })}))
    const header=encoded(JSON.stringify({...db,format:2,records,reuse:undefined})).length
    return header<=40*MiB&&header+size<=160*MiB
  }
  function pageIndex(raw){
    if(!raw)return open('novel',raw)
    const db=JSON.parse(raw)
    if(db.format!==2)return open('novel',raw)
    if(db.mode!=='novel'||!Number.isSafeInteger(db.generation)||db.generation<1||!Array.isArray(db.records))failPage()
    const ids=new Set()
    for(const b of db.records){
      if(!Array.isArray(b.units)||!b.units.some(u=>u.id===b.current)||typeof b.title!=='string'||typeof b.source!=='string')failPage()
      for(const item of [b,...b.units]){
        if(!/^[a-f0-9]{32}$/.test(item.id)||ids.has(item.id))failPage()
        ids.add(item.id)
      }
      b.units.forEach(checkRow)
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
  if(typeof DedicatedWorkerGlobalScope!=='undefined'&&self instanceof DedicatedWorkerGlobalScope){
    self.onmessage=async e=>{
      try{self.postMessage(await preparePage(e.data))}
      catch(err){self.postMessage({error:err.code||'PAGE_INVALID'})}
    }
  }
  function backgroundPage(unit){
    return new Promise((resolve,reject)=>{
      // Let the IME finish dispatching the edit before cloning the large strings.
      setTimeout(()=>{
        let worker,timer,finished=false
        function finish(result){
          if(finished)return
          finished=true
          clearTimeout(timer)
          worker?.terminate()
          if(!result)resolve(preparePage(unit))
          else if(result.error)reject(Object.assign(Error('章节保存失败'),{code:result.error}))
          else resolve(result)
        }
        try{
          worker=new Worker('book.js')
          worker.onmessage=e=>finish(e.data)
          worker.onerror=e=>{e.preventDefault();finish()}
          worker.onmessageerror=()=>finish()
          timer=setTimeout(()=>finish(),15000)
          worker.postMessage(unit)
        }catch{finish()}
      },0)
    })
  }
  // Capture the vault before the first await, including an explicit guest.
  function pageStorage(send,vault){
    const io=(op,text,base)=>send(op,{mode:'novel',vault,text,base})
    const saved=new WeakMap()
    // Reading positions change the index only. Compare every other field,
    // including drafts and same-revision history, before skipping serialization.
    const samples=new WeakMap()
    function sample(u){
      const {text,history,...rest}=u
      return {text,history:history.slice(),rest:JSON.stringify(rest)}
    }
    function same(a,b){
      return a&&a.text===b.text&&a.rest===b.rest&&a.history.length===b.history.length&&
        a.history.every((value,i)=>typeof value==='string'&&value===b.history[i])
    }
    async function read(row){
      if(row.text!==null)return row
      const {page}=checkRow(row)
      const raw=await io('pageRead',page.key)
      if(typeof raw!=='string')failPage()
      const bytes=encoded(raw)
      if(bytes.length!==page.size||hex(await sha256(bytes))!==page.key)failPage()
      const u=JSON.parse(raw)
      if(u.id!==row.id||u.revision!==row.revision||u.notes!==row.notes||u.name!==row.name||
         typeof u.text!=='string'||u.text.length!==page.length||typeof u.input!=='string'||
         !Array.isArray(u.history)||!Array.isArray(u.messages))failPage()
      saved.set(u,row)
      samples.set(u,sample(u))
      return u
    }
    async function load(book,row){
      if(row.text!==null)return row
      const i=book.units.indexOf(row)
      const u=await read(row)
      if(i<0||book.units[i]!==row)failPage()
      book.units[i]=u
      return u
    }
    // Snapshot mutable fields before native I/O. A second edit while saving
    // belongs to the next generation, even when it keeps the same revision.
    async function save(db,base){
      if(db.mode!=='novel'||db.format!==1)failPage()
      const jobs=[]
      const index={...db,format:2,generation:base+1,records:db.records.map(b=>{
        const units=b.units.map((u,i)=>{
          if(u.text===null)return checkRow(u)
          const snap=sample(u)
          if(same(samples.get(u),snap))return saved.get(u)
          const offload=typeof window!=='undefined'&&typeof window.MaguaNative?.saveShelf==='function'&&
            typeof Worker==='function'&&snap.history.every(value=>typeof value==='string')&&
            snap.history.reduce((n,h)=>n+h.length,snap.text.length)>=262144
          const copy=offload?Object.assign(JSON.parse(JSON.stringify({...u,text:null,history:null})),
            {text:snap.text,history:snap.history}):null
          jobs.push({u,units:()=>units,i,snap,copy,raw:offload?null:JSON.stringify(u)})
          return null
        })
        return {...b,units}
      })}
      delete index.reuse
      const head=JSON.stringify({...index,records:undefined})
      for(const job of jobs){
        const {u,i,copy}=job
        const {row,raw}=copy?await backgroundPage(copy):await preparePage(JSON.parse(job.raw),job.raw)
        checkRow(row)
        if(saved.get(u)?.page.key!==row.page.key)await io('pagePut',row.page.key+'\n'+raw,base)
        job.units()[i]=row
      }
      const text=JSON.stringify({...JSON.parse(head),records:index.records})
      pageIndex(text)
      const size=index.records.reduce((n,b)=>n+b.units.reduce((v,u)=>v+u.page.size,0),encoded(text).length)
      if(size>160*MiB)throw Object.assign(Error('本机书架超限'),{code:'TOO_LARGE'})
      await io('pageCommit',text,base)
      for(const {u,units,i,snap} of jobs){
        saved.set(u,units()[i])
        samples.set(u,snap)
      }
    }
    // Called only after the last edit has been acknowledged.
    function release(db,current){
      for(const book of db.records)for(const [i,u] of book.units.entries()){
        if(u!==current&&saved.has(u))book.units[i]=saved.get(u)
      }
    }
    async function snapshot(db,sparse=false,required=new Set()){
      const copy=JSON.parse(JSON.stringify(db)),reuse={}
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
    return {read,load,save,release,snapshot}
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
          if (!u.history.every(x=>typeof x==='string') || !u.messages.every(x=>Array.isArray(x)&&x.length===2&&x.every(t=>typeof t==='string')))throw Error('快照记录不完整')
          Object.assign(next,{input:u.input,notes:u.notes,messages:u.messages,history:u.history.slice(0,10)})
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
    let part=0,raw,shown,points=characterCounter()(text)
    function select(index){
      if(!Number.isInteger(index)||index<0||index>=cuts.length-1)throw Error('这段已变动，请重新定位')
      part=index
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
      get value(){return shown},get start(){return cuts[part]},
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
        const left=text[cuts[part]-1]||'',right=text[cuts[part+1]]||''
        points+=characterCounter()(left+next+right)-characterCounter()(left+raw+right)
        text=text.slice(0,cuts[part])+next+text.slice(cuts[part+1])
        for(let i=part+1;i<cuts.length;i++)cuts[i]+=next.length-raw.length
        raw=next
        shown=value
        return text
      }
    }
  }
  return {id, findInChapter, textPages, shelfLimit, pageIndex, pageStorage, fitsPages, localPages, previewImport, modes, unit, record, open, baseline, eligible, change, accept, aliasReport, androidShelf, androidBase, characterCounter}
})()
if (typeof module !== 'undefined') module.exports = Book
