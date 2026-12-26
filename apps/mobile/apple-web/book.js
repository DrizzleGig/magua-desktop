// A mode owns one revisioned file. Only native storage can acknowledge a commit.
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
  function shelfLimit(mode) {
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
    const bytes=new TextEncoder().encode(JSON.stringify({...shelf,records:[...records,...shelf.records]})).length
    if (bytes>shelfLimit(mode))throw Error('导入后将超出本区 '+(shelfLimit(mode)/1048576)+' MiB 的测试上限，原件未改变')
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
  function androidShelf(db,previous) {
    return encodeShelf(db,previous,db.generation+1)
  }
  // Only a byte-for-byte round trip of this exact saved revision can
  // provide offsets for a first edit. Older import formats may differ.
  function androidBase(db,raw){
    const packed=encodeShelf(db,null,db.generation)
    if(packed.text===raw)return packed.literals
  }
  function encodeShelf(db,previous,generation) {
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
      if(old&&text===old.text){
        parts.push(raw,[old.start,old.end])
        raw=''
        offset+=old.end-old.start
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
  return {id, shelfLimit, previewImport, modes, unit, record, open, baseline, eligible, change, accept, aliasReport, androidShelf, androidBase, characterCounter}
})()
if (typeof module !== 'undefined') module.exports = Book
