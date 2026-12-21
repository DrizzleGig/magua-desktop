/** A fork always writes branch copies. Source chapters are read-only here. */
import { UseTrial } from './ToolMarket.tsx'
import { useEffect, useRef, useState } from 'react'
import { filterCanonIssues } from '@magua/novel-core'
import type { CanonCheckResult, CanonException, CanonEntry, Chapter, FanficBranch, FanficBranchRevision } from '@magua/novel-core/types'
import { addLeaveGuard } from '../workspace/leave-guard.ts'
import { diffProse } from '../draft-diff.ts'
import { Dialog, Icon, NameForm, Prefs, Side, Tool, download, useDesk } from './Foundation.tsx'
import { Partner } from './Partner.tsx'
import type { BookRoom } from './Manuscript.tsx'

import { branchDraft,type Held } from './branchDraft.ts'

export function BranchRoom({s,book,panel}:BookRoom) {
  const {api,w,fail,remember,intent} = useDesk()
  const [rail,toggle]=useState(innerWidth>800)
  const [dialog,set]=useState<'compareHeld'|'newBranch'|'roster'|'timeline'|'deviations'|'fanEvidence'|'fanReview'|'history'|''>('')
  const [branches,list]=useState<FanficBranch[]>([])
  const [branch,pick]=useState<FanficBranch>()
  const [base,install]=useState<Chapter>()
  const [draft,write]=useState('')
  const [held,shelter]=useState<Held>()
  const [entry,change]=useState<CanonEntry>()
  const [canon,add]=useState<CanonEntry[]>([])
  const [name,title]=useState('')
  const [detail,describe]=useState('')
  const [history,revisions]=useState<FanficBranchRevision[]>([])
  const [busy,wait]=useState(false)
  const [error,report]=useState('')
  const [scan,scanned]=useState<CanonCheckResult>()
  const [exceptions,decided]=useState<CanonException[]>([])
  const [cite,selectQuote]=useState<number>()
  const [query,search]=useState('')
  const [candidate,revise]=useState('')
  const [talk,chat]=useState(false)
  const {chapter}=s
  const active = useRef(0)
  const pending = useRef<Promise<boolean>|null>(null)
  const field=useRef<HTMLTextAreaElement>(null)
  const dirty=!!base && draft!==base.content
  const slot='magua.author.branch.'+book?.id
  const run=async (fn:()=>Promise<void>)=>{
    if(busy) return
    wait(true);report('')
    try {await fn()} catch(e){report(String(e))} finally {wait(false)}
  }
  const matches=!!held&&held.createdAt===base?.createdAt&&held.revision===base?.revision
  const currentEdit=useRef(0)
  const [durable,mark]=useState(false)
  const setDraft=(text:string)=>{
    if(!base||!branch)return
    const token=++currentEdit.current
    write(text);scanned(undefined);report('');mark(false)
    void branchDraft(branch,base,{put:text}).then(()=>{
      if(token===currentEdit.current)mark(true)
    },()=>{if(token===currentEdit.current)report(w.noDraftWrite)})
  }
  const save=():Promise<boolean>=>{
    if(pending.current)return pending.current
    if(!dirty)return Promise.resolve(!busy)
    if(!branch||!base||!book||busy)return Promise.resolve(false)
    wait(true)
    pending.current=api.books.writeFanficBranchChapter(book.id,branch.id,base.id,draft,base.revision).then(async saved=>{
      currentEdit.current++;install(saved);report('');mark(false)
      try{await branchDraft(branch,base,{clear:{text:draft,revision:base.revision,createdAt:base.createdAt}})}
      catch{report(w.recoveryCheck)}
      return true
    },e=>{report(String(e));return false}).finally(()=>{pending.current=null;wait(false)})
    return pending.current
  }
  const latest=useRef(save)
  latest.current=save
  useEffect(()=>addLeaveGuard(()=>latest.current()),[])
  useEffect(()=>{
    if(!dirty)return
    const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',prevent)
    return ()=>window.removeEventListener('beforeunload',prevent)
  },[dirty])
  const load=async (item:FanficBranch, token=++active.current)=>{
    if(!book||!chapter)return
    const row=await api.books.readFanficBranch(book.id,item.id)
    if(token!==active.current)return
    const current=row.chapters.find(c=>c.id===chapter.id)
    const found=current&&await branchDraft(row.branch,current)
    if(token!==active.current)return
    currentEdit.current++;mark(false)
    selectQuote(undefined);scanned(undefined);pick(row.branch);install(current);write(current?.content ?? '')
    shelter(found)
    localStorage.setItem(slot,item.id)
    remember(book.id,book.title,item.name)
  }
  useEffect(()=>{
    if(!book||!chapter)return
    const token=++active.current
    void run(async()=>{
      const [rows,notes,marks]=await Promise.all([api.books.listFanficBranches(book.id),api.books.listCanon(book.id),api.books.listCanonExceptions(book.id)])
      if(active.current!==token)return
      list(rows);add(notes);decided(marks)
      const current=rows.find(r=>r.id===localStorage.getItem(slot)) ?? rows[0]
      if(current)await load(current,token)
      else remember(book.id,book.title,chapter.title)
    })
    return ()=>{active.current++}
  },[chapter?.id,book?.id])
  useEffect(()=>{
    if(intent.action==='talk'||intent.action==='tool')chat(true)
    if(intent.action==='people')action('roster')
    if(intent.action==='notes')action('timeline')
    if(intent.action==='recent'||intent.action==='task')chat(false)
  },[intent.id])
  const action=(type:typeof dialog)=>{
    if(!chapter){panel('shelf');return}
    if(type==='deviations')scanned(undefined)
    change(undefined);search('');set(type);describe('');title('')
    if(type==='history' && branch && base)void run(async()=>revisions(await api.books.listFanficBranchRevisions(branch.bookId,branch.id,base.id)))
  }
  const original=chapter?.content ?? ''
  const marker='[magua:branch] · '+branch?.id
  const tagged=(c:CanonEntry)=>c.kind==='fact'&&/^(有意偏离|Intentional departure|\[magua:branch\]) · /.test(c.name)
  const belongs=(c:CanonEntry)=>!!branch&&(c.name===marker||
    (!c.name.startsWith('[magua:branch] · ')&&c.name.slice(c.name.indexOf(' · ')+3)===branch.name&&branches.filter(b=>b.name===branch.name).length===1))
  const departures=canon.filter(c=>tagged(c)&&belongs(c))
  const scoped=canon.filter(c=>!tagged(c)||belongs(c))
  const talkKey=JSON.stringify([book?.id,chapter?.id,branch?.id??'original'])
  const lines=original.split(/\r?\n/)
  const quote=cite===undefined?'':chapter?.title+' · L'+(cite+1)+'　'+lines[cite]
  const decisions=exceptions.filter(x=>x.branchId===branch?.id&&x.chapterId===base?.id&&x.chapterRevision===base?.revision&&!dirty)
  const references=[w.original,quote||original,...scoped.map(c=>[tagged(c)?w.marked:c.name,c.detail,c.constraints].filter(Boolean).join(' · ')),
    ...decisions.map(x=>[w.savedException,x.entryName,x.reason].filter(Boolean).join(' · '))].join('\n')
  const source=[references,w.branchText,base?draft:w.branchFirst].join('\n')
  const review=(text:string,append=false,range?:[number,number])=>{
    if(!base || busy||held)return
    revise(range?draft.slice(0,range[0])+text+draft.slice(range[1]):append?[draft,text].filter(Boolean).join('\n\n'):text)
    action('fanReview')
  }
  const fork=async()=>{
    if(!base||!branch||!book||dirty||!name.trim()||!candidate.trim()||candidate===draft)return
    let offset=0
    while(offset<draft.length&&draft[offset]===candidate[offset])offset++
    const child=await api.books.createFanficBranch(book.id,name.trim(),{parentBranchId:branch.id,forkAnchor:{chapterId:base.id,offset}})
    list(rows=>[child,...rows])
    try{
      const file=await api.books.readFanficBranch(book.id,child.id)
      const copy=file.chapters.find(c=>c.id===base.id)
      if(!copy||file.branch.parentBranchId!==branch.id||copy.content!==draft)throw Error(w.newer)
      await api.books.writeFanficBranchChapter(book.id,child.id,copy.id,candidate,copy.revision)
      await load(child);set('');chat(false)
    }catch(e){throw Error(w.branchPartial+' '+String(e))}
  }
  const check=async()=>{
    if(!base||!branch||!book||dirty)return
    const [check,rows]=await Promise.all([api.books.checkFanficBranchCanon(book.id,branch.id,base.id),api.books.listCanonExceptions(book.id)])
    if(check.source?.branchId!==branch.id||check.source.chapterRevisions[base.id]!==base.revision)throw Error(w.newer)
    scanned(check);decided(rows)
  }
  const issues=scan?.source && branch?filterCanonIssues(scan,exceptions,branch.id,{chapterRevisions:scan.source.chapterRevisions}):undefined
  const switchTo = async (item:FanficBranch)=>{
    if(!await save()){fail(w.stop);return}
    await run(()=>load(item))
  }
  return <div className="m-layout" data-rail={rail}>
    {rail && <Side collapse={()=>toggle(false)}>
      <Tool name={w.newBranch} icon="plus" label active run={()=>action('newBranch')}/>
      <Tool name={w.fork} icon="branch" label active={!dialog} run={()=>{set('');chat(false)}}/>
      <Tool name={w.origin} icon="lib" label run={()=>panel('shelf')}/>
      <Tool name={w.roster} icon="people" label run={()=>action('roster')}/>
      <Tool name={w.timeline} icon="time" label run={()=>action('timeline')}/>
      <Tool name={w.deviations} icon="shield" label run={()=>action('deviations')}/>
      <h4>{w.branches}</h4>
      {branches.map(b=><Tool name={b.name} icon="branch" label key={b.id} active={b.id===branch?.id}
        disabled={busy} run={()=>void switchTo(b)}/>)}
    </Side>}
    <main className="m-page">
      <header className="m-bar">
        {!rail && <Tool name={w.toggle} icon="side" run={()=>toggle(true)}/>}
        <button onClick={()=>panel('shelf')}>{book?.title ?? w.origin}</button><Icon name="next" size={13}/>
        <strong>{branch?.name ?? w.fork}</strong><span className="m-fill"/>
        <Tool icon="folder" name={w.newSource} label run={()=>panel('import')}/>
        <Tool icon="time" name={w.history} disabled={!base} run={()=>action('history')}/>
        <Tool icon="sheet" name={w.export} disabled={!base} run={()=>download(branch?.name+'.md',draft)}/>
        <Prefs/>
      </header>
      {error && !dialog && <p className="m-error">{error}</p>}
      {!chapter ? <div className="m-first">
        <div className="m-art" data-art="fanfic"/><h1>{w.fanfic}</h1><p>{w.branchFirst}</p>
        <button className="m-solid" onClick={()=>panel('import')}>{w.newSource}</button>
        <button onClick={()=>panel('shelf')}>{w.origin}</button>
      </div> : <div className="m-branch">
        {!talk && <section className="m-scroll">
          <div className="m-row"><div className="m-art" data-art="fanfic"/>
            <div className="m-fill"><small>{branch?.name ?? w.branchFirst}　·　{chapter.title}</small><h1>{branch?.name ?? w.branchHint}</h1>
              {branch?.parentBranchId&&<small>{w.priorFork} · {branches.find(b=>b.id===branch.parentBranchId)?.name}</small>}</div>
            {base&&<Tool icon="edit" label name={w.fanTry} disabled={busy||!!held} run={()=>review(draft)}/>}
          </div>
          {held&&<div className="m-row"><b>{w.branchShelter}</b>
            <button className="m-outline" onClick={()=>action('compareHeld')}>{w.compareHeld}</button></div>}
          <div className="m-duo">
            <article><div className="m-row"><Icon name="lock" size={15}/>{w.original}<span className="m-fill"/><Tool icon="book" name={chapter.title} label run={()=>panel('chapters')}/></div>
              <p>{original}</p><div className="m-row"><small className="m-fill" title={quote}>{quote||w.readOnly}</small>
                <Tool name={w.fanEvidence} icon="quote" label run={()=>action('fanEvidence')}/></div>
            </article>
            <article><div className="m-row"><Icon name="branch" size={15}/>{w.branchText}<span className="m-fill"/>
              {base&&<UseTrial label={false} busy={busy} excerpt={()=>field.current?draft.slice(field.current.selectionStart,field.current.selectionEnd):''}/>}
              {dirty&&durable&&<small>{w.heldOk}</small>}
              {base && <Tool icon="edit" label name={dirty?w.fanSave:w.saved} run={()=>void save()} disabled={!dirty||busy}/>}</div>
              {base ? <textarea ref={field} aria-label={w.branchText} value={draft} readOnly={busy||!!held} onChange={e=>setDraft(e.target.value)}
                onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();void save()}}}/> :
                <button className="m-solid" disabled={busy} onClick={()=>action('newBranch')}>{w.newBranch}</button>}
              <small>{base ? draft.length+' '+w.count : w.branchFirst}</small>
            </article>
          </div>
        </section>}
        <div className="m-row"><i className="m-mark"/><b>{w.fanTalk}</b><span className="m-fill"/><Tool icon="people" name={w.roster} label run={()=>action('roster')}/>
          <Tool icon="expand" name={talk?w.fork:w.focus} run={()=>chat(!talk)}/></div>
        <Partner {...(base&&branch&&book&&!held&&{team:{
            scope:{mode:'fanfic' as const,key:JSON.stringify([book.id,branch.id])},
            subject:branch.name+' · '+chapter.title,content:draft,
            identity:JSON.stringify([base.id,base.createdAt,base.revision,chapter.revision,scoped,decisions]),
            sources:[{label:w.original+' · '+chapter.title,text:quote||original},
              ...scoped.map(c=>({label:tagged(c)?w.marked:c.name,text:[c.detail,c.constraints].filter(Boolean).join(' · ')})),
              ...decisions.map(x=>({label:w.savedException,text:[x.entryName,x.reason].filter(Boolean).join(' · ')}))],
            accept:r=>review(r.answer,true),
          }})} key={talkKey} scope={talkKey} label={chapter.title} text={source} busy={busy}
          range={()=>{
            const node=field.current
            if(!node||node.selectionStart===node.selectionEnd)return
            const range:[number,number]=[node.selectionStart,node.selectionEnd]
            const part=draft.slice(...range)
            return {range,value:[references,w.focusSource,part].join('\n')}
          }}
          lead={<p>{w.fanAsk}</p>} excerpt={()=>field.current ? draft.slice(field.current.selectionStart,field.current.selectionEnd):''}
          prompts={base?[[w.adjustCanon,w.adjustQ],[w.dialogue,w.diaQ],[w.writeMore,w.moreQ],[w.fanConsequence,w.fanConsequenceQ],[w.fanPersona,w.fanPersonaQ]]:[[w.fanTalk,w.fanTalkQ]]}
          {...(base && {review})}/>
      </div>}
    </main>
    {dialog && <Dialog close={()=>{if(!busy)set('')}} title={w[dialog]} wide={dialog==='compareHeld'||dialog==='deviations'||dialog==='fanReview'}>
      {dialog==='compareHeld'&&held&&branch&&base&&<>
        <p>{branch.name} · {base.title}　{w.recoverHint}</p>
        <div className="m-duo m-fanCompare"><article><small>{w.saved} · r{base.revision}</small><p>{base.content}</p></article>
          <article><small>{w.heldCopy} · r{held.revision}</small><p>{held.text}</p></article></div>
        {!matches&&<p className="m-error">{w.branchChanged}</p>}
        <div className="m-row">
          <button className="m-solid" disabled={busy||!matches} onClick={()=>{setDraft(held.text);shelter(undefined);set('')}}>{w.fileUse}</button>
          <button onClick={()=>download(w.heldCopy+'.md',held.text)}>{w.export}</button>
          <button disabled={busy} onClick={()=>{if(window.confirm(w.discardHeld+'？')){
            void run(async()=>{await branchDraft(branch,base,{clear:held});shelter(undefined);set('')})
          }}}>{w.discardHeld}</button>
        </div>
      </>}
      {dialog==='fanEvidence' && <>
        <small>{w.quoteHelp}</small>
        <input aria-label={w.locateQuote} placeholder={w.locateQuote} value={query} onChange={e=>search(e.target.value)}/>
        {cite!==undefined&&<button className="m-outline" onClick={()=>{selectQuote(undefined);set('')}}>{w.wholeCanon}</button>}
        {lines.map((line,i)=>line.trim()&&line.includes(query.trim())?<article key={i}>
          <small>{chapter?.title} · L{i+1}</small><p>{line}</p>
          <button className="m-outline" onClick={()=>{selectQuote(i);set('')}}>{w.cite}</button>
        </article>:null)}
      </>}
      {dialog==='fanReview' && base && <>
        {quote&&<blockquote>{quote}</blockquote>}
        <div className="m-duo m-fanCompare"><article><small>{branch?.name} · {chapter?.title}</small><p>{draft}</p></article>
          <article><small>{w.fanTry}</small><textarea aria-label={w.fanTry} value={candidate} readOnly={busy} onChange={e=>revise(e.target.value)}/></article>
        </div>
        <button className="m-outline" disabled={busy||!candidate.trim()||candidate===draft} onClick={()=>{setDraft(candidate);chat(false);set('')}}>{w.useFan}</button>
        {dirty?<button className="m-outline" disabled={busy} onClick={()=>void save()}>{w.saveParent}</button>:<>
          <small>{w.forkNote}</small><div className="m-row">
            <input className="m-fill" placeholder={w.branchHint} value={name} disabled={busy} onChange={e=>title(e.target.value)}/>
            <button className="m-solid" disabled={busy||!name.trim()||!candidate.trim()||candidate===draft} onClick={()=>void run(fork)}>{w.forkSave}</button>
          </div></>}
      </>}
      {dialog==='newBranch' && <><p>{chapter?.title} · {w.branchFirst}</p>
        <NameForm name={w.create} disabled={busy} submit={text=>void save().then(ok=>{
          if(ok && book)void run(async()=>{
            const b=await api.books.createFanficBranch(book.id,text)
            list(old=>[b,...old]);await load(b);set('');chat(false)
          })
        })}/></>}
      {dialog==='history' && <>
        {!history.length && <small>{w.empty}</small>}
        {history.map(r=><details key={r.revision}><summary>{w.revision} {r.revision}</summary><p>{r.content}</p>
          <button className="m-outline" disabled={busy||dirty||!!held} onClick={()=>{setDraft(r.content);set('')}}>{w.fileUse}</button></details>)}
      </>}
      {dialog==='deviations' && (base ? <>
        <small>{w.readOnly} · {branch?.name}</small>
        <div className="m-row"><small className="m-fill">{w.scanLimit}</small>
          <button className="m-outline" disabled={busy} onClick={()=>dirty?void save():void run(check)}>{dirty?w.fanSave:w.scanBranch}</button></div>
        {issues && scan?.source && <>
          <small>{w.revision} {base.revision} · {scan.checkedEntries} {w.roster} · {issues.unexempted.length+issues.exempted.length===0?w.scanClear:w.deviations}</small>
          {issues.unexempted.map((issue,i)=><article key={i}><b>{issue.message}</b><p>{issue.evidence}</p>
            <NameForm name={w.marked} disabled={busy} submit={reason=>void run(async()=>{
              if(!branch||!book||!scan.source)return
              const value=await api.books.recordCanonException(book.id,{source:scan.source,issue,branchId:branch.id,decision:'deviation',
                at:new Date().toISOString(),reason,...(issue.chapterId?{chapterRevision:base.revision}:{})})
              decided(value.exceptions)
            })}/></article>)}
          {issues.exempted.map(({issue,exception})=><article key={exception.id}><b>{w.marked} · {issue.message}</b><p>{exception.reason}</p>
            <button disabled={busy} onClick={()=>void run(async()=>{if(book)decided(await api.books.revokeCanonException(book.id,exception.id))})}>{w.unmark}</button></article>)}
        </>}
        <div className="m-diff">{diffProse(original,draft).lines.map((row,i)=><p key={i} data-change={row.kind}>{row.text}</p>)}</div>
        <NameForm name={w.recordDiff} disabled={busy} submit={text=>{if(book && branch)void run(async()=>{
          const row=await api.books.addCanon(book.id,'fact',marker,text,[],'')
          scanned(undefined);add(old=>[row,...old])
        })}}/>
        {departures.map(c=><p key={c.id}>{c.detail}</p>)}
      </>:<p>{w.branchFirst}</p>)}
      {(dialog==='roster'||dialog==='timeline') && <>
        <input placeholder={w.noteName} value={name} onChange={e=>title(e.target.value)}/>
        <textarea rows={3} placeholder={w.detail} value={detail} onChange={e=>describe(e.target.value)}/>
        <button className="m-solid" disabled={busy||!name.trim()||!detail.trim()} onClick={()=>{if(book)void run(async()=>{
          const person=dialog==='roster'
          if(entry){
            const notes=await api.books.listCanon(book.id)
            const live=notes.find(c=>c.id===entry.id)
            if(!live||JSON.stringify(live)!==JSON.stringify(entry)){
              change(undefined);add(notes);throw Error(w.entryChanged)
            }
            const row=await api.books.updateCanon(book.id,entry.id,entry.kind,name,detail,entry.aliases??[],
              person&&entry.constraints===entry.detail?detail:entry.constraints??'')
            scanned(undefined);add(notes.map(c=>c.id===row.id?row:c));title('');describe('');change(undefined)
            return
          }
          const row=await api.books.addCanon(book.id,person?'entity':'timeline',name,detail,[],person?detail:'')
          scanned(undefined);add(old=>[row,...old]);title('');describe('')
        })}}>{entry?w.save:w.add}</button>
        {entry&&<button disabled={busy} onClick={()=>{change(undefined);title('');describe('')}}>{w.clearForm}</button>}
        {canon.filter(c=>c.kind===(dialog==='roster'?'entity':'timeline')).map(c=><article key={c.id}><b>{c.name}</b><p>{c.detail}</p>
          <button className="m-outline" disabled={busy} onClick={()=>{change(c);title(c.name);describe(c.detail)}}>{w.editEntry}</button></article>)}
      </>}
      {error && <p className="m-error">{error}</p>}
    </Dialog>}
  </div>
}
