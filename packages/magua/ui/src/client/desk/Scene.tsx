/** Character conversations share the established partition-local roster and message format. */
import { RoleRecovery, sceneStorage } from './RoleRecovery.tsx'
import { Team } from './Team.tsx'
import { UseTrial } from './ToolMarket.tsx'
import { useEffect, useRef, useState } from 'react'
import {
  DEFAULT_CHARACTER_COLOR, DEFAULT_CHAT_BACKGROUND, branchMessages, branchesOfThread, loadBranchRegistry,
  loadCharacters, loadMessages, loadRelationshipNotes, newAuthorMessage, newCharacter, newCharacterMessage,
  saveBranchRegistry, saveCharacters, saveMessages, saveRelationshipNotes, threadMessages,
  editMessageText, type CharacterProfile,
} from '../characters.ts'
import { addLeaveGuard } from '../workspace/leave-guard.ts'
import { readSceneBackground, SCENE_BACKGROUND_CHANGED_EVENT } from '../appearance-background.ts'
import { Composer, Dialog, Icon, Prefs, Side, Tool, download, useDesk } from './Foundation.tsx'

const roomKey='magua.author.scene.'
const lastWho='magua.author.who'
const field=(id:string,branch:string,kind:string)=>roomKey+JSON.stringify([id,branch,kind])
function contextLimit(id:string,branch:string){
  const size=localStorage.getItem(field(id,branch,'limit'))
  return size==='0'?0:size==='12'?12:36
}

export function Scene() {
  return <RoleRecovery><SceneRoom/></RoleRecovery>
}

function SceneRoom() {
  const {api,w,fail,intent,model,inherited,remember}=useDesk()
  const [rail,toggle]=useState(innerWidth>800)
  const [full,focus]=useState(false)
  const [all,store]=useState(()=>loadCharacters(localStorage))
  const [log,keep]=useState(()=>loadMessages(localStorage))
  const [who,select]=useState(intent.target ?? localStorage.getItem(lastWho) ?? all[0]?.id)
  const person=all.find(c=>c.id===who) ?? all[0]
  const id=person?.id ?? ''
  const [branch,go]=useState(()=>localStorage.getItem(roomKey+id) ?? 'main')
  const [registry,register]=useState(()=>loadBranchRegistry(localStorage))
  const [notes,saveNotes]=useState(()=>loadRelationshipNotes(localStorage))
  const [recall,useNotes]=useState(()=>localStorage.getItem(field(id,branch,'recall'))!=='off')
  const [memory,edit]=useState('')
  const [message,input]=useState(()=>localStorage.getItem(field(id,branch,'draft')) ?? '')
  const [name,title]=useState('')
  const [persona,describe]=useState('')
  const [remark,label]=useState('')
  const [busy,wait]=useState(false)
  const [dialog,show]=useState<'lineFind'|'roleContext'|'addRole'|'editRole'|'characters'|'scenes'|'memory'|'newScene'|'forkHere'|'editLine'|'recordRelation'|'sceneStage'|''>('')
  const [opening,start]=useState('')
  const [hidden,hide]=useState(false)
  const [speech,speaker]=useState<'chat'|'asAuthor'|'asRole'>('chat')
  const [chosen,choose]=useState('')
  const [line,change]=useState('')
  const [query,search]=useState('')
  const [located,highlight]=useState('')
  const [limit,limitTo]=useState(()=>contextLimit(id,branch))
  const [pending,display]=useState('')
  const [backdrop,background]=useState(()=>readSceneBackground(localStorage))
  const lines = [...new Set(['main',...branchesOfThread(log,id),...(registry[id]??[])])]
  const thread = threadMessages(log,id,branch)
  const recent=(retry=false)=>limit===0?[]:(retry?thread.slice(0,-2):thread).slice(-limit).map(m=>({role:m.role,text:m.text}))
  const activeMemory=recall?notes[id]?.[branch]?.text??'':''
  const selected=thread.find(m=>m.id===chosen)
  const location=localStorage.getItem(field(id,branch,'place')) ?? person?.remark ?? ''
  const sceneContext=location===person?.remark?'':location
  const bookTitle=branch==='main' ? person?.remark || w.main : branch
  const [forkAt,setFork]=useState<string>()
  const transcript=useRef<HTMLDivElement>(null)
  const unsaved=useRef(false)
  useEffect(()=>{
    const sync=()=>background(readSceneBackground(localStorage))
    window.addEventListener(SCENE_BACKGROUND_CHANGED_EVENT,sync)
    return ()=>window.removeEventListener(SCENE_BACKGROUND_CHANGED_EVENT,sync)
  },[])
  useEffect(()=>addLeaveGuard(async()=>!busy && !unsaved.current),[busy])
  useEffect(()=>{
    if(transcript.current) transcript.current.scrollTop=transcript.current.scrollHeight
    if(person) remember(id,person.name,bookTitle)
  },[id,branch,log,busy])
  const setInput=(value:string)=>{
    input(value)
    try{sceneStorage.setItem(field(id,branch,'draft'),value);unsaved.current=false} catch(e){unsaved.current=true;fail(e)}
  }
  const open=(c:CharacterProfile,b=localStorage.getItem(roomKey+c.id)??'main')=>{
    if(busy || unsaved.current){fail(w.stop);return}
    sceneStorage.setItem(lastWho,c.id);sceneStorage.setItem(roomKey+c.id,b)
    useNotes(localStorage.getItem(field(c.id,b,'recall'))!=='off')
    limitTo(contextLimit(c.id,b));highlight('');select(c.id);go(b);speaker('chat');show('');input(localStorage.getItem(field(c.id,b,'draft'))??'')
  }
  useEffect(()=>{
    if(intent.action==='recent') {
      const c=all.find(a=>a.id===intent.target)
      if(c)open(c)
    }
    if(intent.action==='talk')form(person?'newScene':'addRole')
    if(intent.action==='shelf'||intent.action==='people')form('characters')
    if(intent.action==='notes')form(person?'memory':'addRole')
    if(intent.action==='tool')form(person?'memory':'addRole')
  },[intent.id])
  const form=(type:typeof dialog)=>{
    start('');search('')
    title(type==='editRole'?person?.name??'':'')
    describe(type==='editRole'?person?.persona??'':'')
    label(type==='sceneStage'?location:type==='editRole'?person?.remark??'':'')
    edit(notes[id]?.[branch]?.text ?? '')
    show(type)
  }
  const create=(n:string,r:string,p:string,place='')=>{
    const c=dialog==='editRole' && person ? {...person,name:n.trim(),remark:r,persona:p} :
      newCharacter({name:n,remark:r,persona:p,color:DEFAULT_CHARACTER_COLOR,background:DEFAULT_CHAT_BACKGROUND})
    const rows=[c,...all.filter(a=>a.id!==c.id)]
    try{
      if(dialog!=='editRole'){
        if(place)sceneStorage.setItem(field(c.id,'main','place'),place)
        if(opening.trim()){
          const next=[...log,newCharacterMessage(c.id,opening.trim())]
          saveMessages(sceneStorage,next);keep(next)
        }
      }
      saveCharacters(sceneStorage,rows);store(rows);open(c)
    }catch(e){fail(e)}
  }
  const fork=(text:string,copy:boolean)=>{
    if(!person||busy||!text||Object.hasOwn(Object.prototype,text)||lines.includes(text))return
    try{
      if(copy){
        const end=forkAt===undefined?thread.length-1:thread.findIndex(m=>m.id===forkAt)
        if(forkAt!==undefined&&end===-1){fail(w.newer);return}
        const prefix=thread.slice(0,end+1)
        const rows=[...log,...branchMessages(prefix,id,text,branch).slice(prefix.length)]
        saveMessages(sceneStorage,rows);keep(rows)
      }
      if(!copy && opening.trim()){
        const rows=[...log,{...newCharacterMessage(id,opening.trim()),branchId:text}]
        saveMessages(sceneStorage,rows);keep(rows)
      }
      const next={...registry,[id]:[...(registry[id]??[]),text]}
      saveBranchRegistry(sceneStorage,next);register(next)
      sceneStorage.setItem(field(id,text,'place'),copy?location:remark)
      open(person,text)
    }catch(e){fail(e)}
  }
  const update=(rows:typeof log)=>{
    saveMessages(sceneStorage,rows);keep(rows)
  }
  const send=async(retry=false)=>{
    if(busy||!person)return
    if(person.blocked){fail(w.blockedRole);return}
    const last=thread.at(-1)
    const prior=thread.at(-2)
    if(retry&&(last?.role!=='character'||prior?.role!=='author'))return
    const text=retry?prior!.text:message.trim()
    if(!text)return
    display(retry?'':text);wait(true)
    try{
      const me={...newAuthorMessage(id,text),branchId:branch}
      if(!retry&&speech!=='chat'){
        update([...log,speech==='asRole'?{...newCharacterMessage(id,text),branchId:branch}:me])
        setInput('');speaker(speech==='asRole'?'asAuthor':'asRole');return
      }
      const answer=await api.character.replyAsCharacter({
        name:person.name,remark:person.remark,
        persona:[person.persona,sceneContext,retry?w.alternateHint+' · '+last!.text.slice(0,350):''].filter(Boolean).join('\n'),
        history:recent(retry),message:text,
        relationshipMemory:activeMemory,
      },model??inherited)
      if(!answer.trim())throw Error(w.pendingRole)
      if(retry)update(editMessageText(log,last!.id,answer))
      else{update([...log,me,{...newCharacterMessage(id,answer),branchId:branch}]);setInput('')}
    }catch(e){fail(e)}finally{wait(false);display('')}
  }
  return <div className="m-layout" data-rail={rail&&!full}>
    {rail && !full && <Side collapse={()=>toggle(false)}>
      <Tool name={w.newScene} icon="plus" active label run={()=>form(person?'newScene':'addRole')}/>
      <Tool name={w.stage} icon="chat" active={!dialog} label run={()=>show('')}/>
      <Tool name={w.characters} icon="people" label run={()=>form('characters')}/>
      <Tool name={w.scenes} icon="branch" label run={()=>form('scenes')}/>
      <Tool name={w.memory} icon="leaf" label run={()=>form(person?'memory':'addRole')}/>
      <h4>{w.recentScene}</h4>
      {all.map(c=><Tool key={c.id} active={id===c.id} icon="role" label name={c.name+' · '+(c.remark || w.main)} disabled={busy} run={()=>open(c)}/>)}
    </Side>}
    <main className="m-page">
      {!full && <header className="m-bar">
        {!rail && <Tool name={w.toggle} icon="side" run={()=>toggle(true)}/>}
        <button onClick={()=>form('scenes')}>{person?bookTitle:w.example}</button><Icon name="next" size={14}/>
        <strong>{person?.name ?? w.person}</strong><span className="m-fill"/>
        <Tool icon="person" label name={w.editRole} run={()=>form(person?'editRole':'addRole')}/>
        <Tool icon="leaf" label name={w.memory} run={()=>form(person?'memory':'addRole')}/>
        {person&&<Tool icon="book" name={w.lineFind} disabled={busy||!thread.length} run={()=>form('lineFind')}/>}
        <Tool icon="sheet" name={w.export} disabled={!thread.length} run={()=>download(bookTitle+'.md',thread.map(m=>'**'+(m.role==='author'?w.me:person?.name)+'**\n\n'+m.text).join('\n\n'))}/>
        <Prefs/>
      </header>}
      <section className="m-scene" data-bg={hidden?'none':backdrop}>
        <header className="m-row"><Icon name="moon" size={23}/><div><h3>{person?bookTitle:w.example}</h3><small>{person?.name??w.person}　·　{branch==='main'?w.main:branch}</small></div>
          <span className="m-fill"/>
          {person && <Tool icon="edit" name={w.sceneStage} disabled={busy} run={()=>form('sceneStage')}/>}
          <Tool icon="moon" name={hidden?w.showBackdrop:w.hideBackdrop} run={()=>hide(!hidden)}/>
          <Tool icon="expand" name={full?w.leaveScene:w.focusScene} run={()=>focus(!full)}/></header>
        {!person ? <div className="m-welcome">
          <small>{w.starter}</small><h1>{w.person}</h1><p>{w.exampleSetting}</p>
          <button className="m-solid" onClick={()=>create(w.person,w.example,w.examplePersona,w.exampleSetting)}>{w.startScene}<Icon name="arrow"/></button>
          <button onClick={()=>form('addRole')}><Icon name="plus"/>{w.addRole}</button>
        </div> : <>
          <div className="m-transcript" ref={transcript}>
            <p>{location}</p>
            {thread.map(m=><article key={m.id} data-line-id={m.id} data-found={m.id===located} data-who={m.role}><small>{m.role==='author'?w.me:person.name}</small><p>{m.text}</p>
              <div className="m-row m-lineActions">
                {m.role==='character'&&m.id===thread.at(-1)?.id&&thread.at(-2)?.role==='author'&&
                  <Tool icon="spark" label name={w.reroll} disabled={busy} run={()=>void send(true)}/>}
                <Tool icon="leaf" name={w.recordRelation} label disabled={busy} run={()=>{
                  choose(m.id);form('recordRelation')
                  edit([notes[id]?.[branch]?.text,(m.role==='author'?w.me:person.name)+' · '+m.text].filter(Boolean).join('\n'))
                }}/>
                <Tool name={w.forkHere} label icon="branch" disabled={busy} run={()=>{setFork(m.id);form('forkHere')}}/>
                <UseTrial label={false} busy={busy} excerpt={()=>m.text}/>
                <Tool name={w.editLine} icon="edit" disabled={busy} run={()=>{choose(m.id);change(m.text);form('editLine')}}/>
                {!!m.history?.length&&<Tool name={w.history} icon="time" disabled={busy} run={()=>{choose(m.id);change(m.text);form('editLine')}}/>}
              </div></article>)}
            {busy && <article>{pending&&<><small>{w.me}</small><p>{pending}</p></>}<small>{w.pendingRole}</small></article>}
            <div className="m-row">
              {speech==='chat'&&<Team key={JSON.stringify([id,branch])}
                scope={{mode:'roleplay',key:JSON.stringify([id,branch])}}
                identity={JSON.stringify([thread.at(-1)?.id,thread.length,limit,activeMemory])}
                subject={person.name+' · '+bookTitle}
                content={[person.persona,sceneContext,...recent().map(m=>(m.role==='author'?w.me:person.name)+' · '+m.text)].filter(Boolean).join('\n')}
                question={message} disabled={busy||!!person.blocked}
                sources={activeMemory?[{label:w.memory,text:activeMemory}]:[]}
                accept={r=>{
                  if(!message.trim()||message.trim()!==r.question||person.blocked||busy)throw Error(w.duoLate)
                  update([...log,{...newAuthorMessage(id,r.question),branchId:branch},{...newCharacterMessage(id,r.answer),branchId:branch}])
                  setInput('')
                }}/>}
              <Tool icon="leaf" name={w.memory} label run={()=>form('memory')}/>
              <Tool icon="book" name={w.roleContext} label disabled={busy} run={()=>form('roleContext')}/>
              <Tool icon="branch" name={w.forkHere} label run={()=>{setFork(undefined);form('forkHere')}}/>
            </div>
          </div>
          <Composer value={message} set={setInput} hint={speech==='chat'?w.stageHint:speech==='asRole'?person.name+' · '+w.asRole:w.asAuthor} busy={busy} submit={()=>void send()}>
            <select aria-label={w.manualReply} value={speech} onChange={e=>speaker(e.target.value as typeof speech)} disabled={busy}>
              <option value="chat">{w.stage}</option><option value="asAuthor">{w.manualReply} · {w.me}</option><option value="asRole">{w.manualReply} · {person.name}</option>
            </select>
            <Tool icon="edit" name={w.roleAction} disabled={busy} run={()=>setInput('（'+message+'）')}/>
            <Tool icon="plus" name={w.newScene} run={()=>form('newScene')}/>
            <Tool icon="person" name={person.name} label run={()=>form('characters')}/>
            <Tool icon="branch" name={branch==='main'?w.main:branch} label run={()=>form('scenes')}/>
          </Composer>
        </>}
      </section>
    </main>
    {dialog && <Dialog title={w[dialog]} close={()=>show('')}>
      {dialog==='lineFind'&&person&&<>
        <small>{person.name} · {bookTitle}</small>
        <input type="search" value={query} placeholder={w.lineFind} onChange={e=>search(e.target.value)}/>
        {!thread.some(m=>m.text.includes(query.trim()))&&<small>{w.noLine}</small>}
        {thread.filter(m=>m.text.includes(query.trim())).slice().reverse().map(m=>
          <button className="m-list" key={m.id} onClick={()=>{
            show('');highlight(m.id)
            requestAnimationFrame(()=>Array.from(transcript.current?.querySelectorAll<HTMLElement>('[data-line-id]')??[])
              .find(el=>el.dataset.lineId===m.id)?.scrollIntoView({block:'center'}))
          }}><span>{m.role==='author'?w.me:person.name}<small className="m-wrap">{m.text}</small></span><Icon name="next"/></button>)}
      </>}
      {dialog==='roleContext'&&person&&<>
        <b>{person.name} · {bookTitle}</b>
        <small>{w.roleLocal}</small>
        <p>{[person.remark,person.persona,sceneContext].filter(Boolean).join('\n')}</p>
        <section className="m-package"><b>{activeMemory?w.contextNote:w.contextNone}</b><p>{activeMemory}</p>
          <button onClick={()=>form('memory')}>{w.memory}</button></section>
        <label className="m-row">{w.contextLines}
          <select aria-label={w.contextLines} value={limit} onChange={e=>{
            const next=e.target.value
            try{sceneStorage.setItem(field(id,branch,'limit'),next);limitTo(contextLimit(id,branch))}catch(e){fail(e)}
          }}>{[0,12,36].map(n=><option key={n} value={n}>{n}</option>)}</select>
        </label>
        <small>{w.contextLines} · {recent().length}</small>
        {recent().map((m,i)=><p key={i}>{m.role==='author'?w.me:person.name}　{m.text}</p>)}
        {message&&<blockquote>{message}</blockquote>}
      </>}
      {dialog==='characters' && <>
        <button className="m-solid" onClick={()=>form('addRole')}>{w.addRole}</button>
        {all.map(c=><button key={c.id} className="m-list" disabled={busy} onClick={()=>open(c)}><span>{c.name}<small>{c.remark}</small></span><Icon name="next"/></button>)}
      </>}
      {dialog==='scenes' && <>
        <button className="m-solid" onClick={()=>form(person?'newScene':'addRole')}>{person?w.newScene:w.addRole}</button>
        {person && lines.map(b=><button key={b} className="m-list" disabled={busy} data-active={branch===b} onClick={()=>open(person,b)}>{b==='main'?w.main:b}<Icon name="next"/></button>)}
      </>}
      {(dialog==='editRole'||dialog==='addRole') && <>
        <input value={name} placeholder={w.roleName} onChange={e=>title(e.target.value)}/>
        <input value={remark} placeholder={w.sceneName} onChange={e=>label(e.target.value)}/>
        <textarea value={persona} rows={5} placeholder={w.persona} onChange={e=>describe(e.target.value)}/>
        {dialog==='addRole'&&<textarea rows={3} value={opening} placeholder={w.firstLine} onChange={e=>start(e.target.value)}/>}
        <button className="m-solid" disabled={!name.trim() || busy} onClick={()=>create(name,remark,persona)}>{w.save}</button>
      </>}
      {(dialog==='newScene'||dialog==='forkHere') && <>
        {dialog==='forkHere'&&<p>{(forkAt?thread.find(m=>m.id===forkAt):thread.at(-1))?.text}</p>}
        <input placeholder={w.sceneName} value={name} onChange={e=>title(e.target.value)} maxLength={70}/>
        {dialog==='newScene' && <textarea rows={4} value={remark} placeholder={w.place} onChange={e=>label(e.target.value)}/>}
        {dialog==='newScene'?<textarea rows={2} value={opening} placeholder={w.firstLine} onChange={e=>start(e.target.value)}/>:<small>{w.memoryTip}</small>}
        <button className="m-solid" disabled={busy||!name.trim()||Object.hasOwn(Object.prototype,name.trim())||lines.includes(name.trim())} onClick={()=>fork(name.trim(),dialog==='forkHere')}>{w.startScene}</button>
      </>}
      {dialog==='sceneStage' && <>
        <textarea rows={5} value={remark} placeholder={w.place} onChange={e=>label(e.target.value)}/>
        <button className="m-solid" disabled={busy} onClick={()=>{
          try{sceneStorage.setItem(field(id,branch,'place'),remark);show('')}catch(e){fail(e)}
        }}>{w.save}</button>
      </>}
      {dialog==='editLine' && selected && <>
        <textarea rows={4} aria-label={w.editLine} value={line} onChange={e=>change(e.target.value)}/>
        <button className="m-solid" disabled={busy||!line.trim()||line.trim()===selected.text} onClick={()=>{
          try{update(editMessageText(log,selected.id,line));show('')}catch(e){fail(e)}
        }}>{w.save}</button>
        {selected.history?.map((s,i)=><article key={i}><small>{w.history} · {selected.history!.length-i}</small>
          <p>{s}</p><button className="m-outline" onClick={()=>change(s)}>{w.lineRecall}</button></article>)}
      </>}
      {(dialog==='memory'||dialog==='recordRelation') && <>
        <p>{person?.name} · {bookTitle}</p>
        {dialog==='recordRelation'&&<blockquote>{selected?.text}</blockquote>}
        <small>{w.memoryTip}</small>
        <textarea rows={6} placeholder={w.remember} value={memory} onChange={e=>edit(e.target.value)}/>
        <div className="m-row">
          <label className="m-fill"><input type="checkbox" checked={recall} onChange={e=>{
            const next=e.target.checked
            try{sceneStorage.setItem(field(id,branch,'recall'),next?'on':'off');useNotes(next)}catch(e){fail(e)}
          }}/> {w.roleRecall}</label>
          <button disabled={!memory} onClick={()=>edit('')}>{w.forgetNotes}</button>
        </div>
        <small>{memory.length} / 2000 {memory.length>2000?w.sceneLimit:''}</small>
        <button className="m-solid" disabled={busy||memory.length>2000} onClick={()=>{
          const values={...notes[id]}
          if(memory.trim())values[branch]={text:memory.trim(),updatedAt:new Date().toISOString()}
          else delete values[branch]
          const rows={...notes,[id]:values}
          try {saveRelationshipNotes(sceneStorage,rows);saveNotes(rows);show('')}catch(e){fail(e)}
        }}>{w.save}</button>
      </>}
    </Dialog>}
  </div>
}
