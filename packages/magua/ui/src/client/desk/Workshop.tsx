/** File-first plugin and Skill creation. Only an explicit test copy enters the disposable interpreter. */
import { projectHold, protectProject, recoverProject, forgetHold, type ProjectHold } from './projectRecovery.ts'
import { useEffect, useRef, useState } from 'react'
import type { CreativeProjectInput as Project, CreativeProjectSummary as Summary } from '@magua/api-novel/types'
import { addLeaveGuard } from '../workspace/leave-guard.ts'
import { ProjectChecks } from './ProjectChecks.tsx'
import { inbound } from './ToolMarket.tsx'
import { artifact,skillPlan,requestKey,receivedKey,sendTo,tested,type RequestLink } from './toolRuntime.ts'
import { TextLab } from './TextLab.tsx'
import { Dialog, Icon, NameForm, Prefs, Side, Tool, download, useDesk } from './Foundation.tsx'
import { importLimit, importProject, projectCopy, projectName } from './projectImport.ts'
import { sameProject } from './projectComparison.ts'
import { postSlot, backSlot, changedFiles, revisions, snapshot, ruleChange, withLocation } from './projectHistory.ts'
import { Partner } from './Partner.tsx'
import type { Words } from './words.ts'

function starter(w:Words,name:string,description:string,plugin:boolean): Project {
  const files:Record<string,string>={
    'SKILL.md':['---','name: '+name,'description: '+JSON.stringify(description),'---','',plugin?w.pluginContent:'{{file:prompt.md}}'].join('\n'),
  }
  const samples:Record<string,string>={'samples/input.md':w.sampleText.replaceAll('\\n','\n')}
  if(plugin){
    files['rules.json']=JSON.stringify({term:w.token,skipDialogue:false,expected:2},null,2)
    files['index.js']="import {rows} from './lib/lines.js'\nimport rules from './rules.json'\n\nexport function locate(text, term) {\n  return rows(text)\n    .map((line, i) => ({ line, number: i + 1 }))\n    .filter(row => row.line.includes(term || rules.term))\n}\n"
    files['lib/lines.js']='export function rows(text) {\n  return text.split("\\n")\n}\n'
    files['tests.json']=JSON.stringify({'samples/empty.md':0},null,2)
    samples['samples/empty.md']=w.noHit
  }else{
    files['prompt.md']=w.skillContent+'\n\n{{file:refs/format.md}}'
    files['refs/format.md']=w.skillFormat
    files['tests.json']='{}'
  }
  return {manifest:{schemaVersion:1,name,description,kind:plugin?'restricted-template':'skill',version:'0.1.0',
    permissions:{execution:'disabled',network:'disabled'},files:Object.keys(files),samples:Object.keys(samples)},
    files,samples}
}
function previewTool(p:Project){
  try{
    const tool=artifact(p)
    return {files:tool.files,skill:tool.kind==='skill'?skillPlan(tool).instructions:undefined}
  }catch(error){return {error:String(error)}}
}
type Tab='speech'|'file'|'history'
type WindowName='packageCheck'|'fixedFormat'|'newProject'|'templates'|'versions'|'newFile'|'meta'|'projects'|'sandbox'|'addTest'|'postFeedback'|''
export function Workshop() {
  const {api,w,fail,remember,intent,page,go:navigate}=useDesk()
  const lastKey='magua.author.lastProject'
  const [patch,propose]=useState<{path:string;before:string;after:string}>()
  const [undo,revert]=useState<typeof patch>()
  const project=api.project
  const [rail,toggle]=useState(innerWidth>800)
  const [items,list]=useState<Summary[]>([])
  const [incoming,inspect]=useState<Project>()
  const [format,formatAs]=useState('')
  const [p,load]=useState<Project>()
  const [original,base]=useState<Project>()
  const [holdFiles,offerFiles]=useState<ProjectHold>()
  const [showHold,compareHold]=useState(false)
  const [journalError,unsafe]=useState(false)
  const mine=useRef<Promise<ProjectHold|undefined>|undefined>(undefined)
  const [protectedEdit,protect]=useState<Project>()
  useEffect(()=>{
    if(!p||!original||holdFiles||p.manifest.name!==original.manifest.name)return
    if(!mine.current&&p===original)return
    const write=(mine.current??Promise.resolve(undefined)).then(previous=>protectProject(original,p,previous))
    mine.current=write
    void write.then(saved=>{
      if(mine.current===write){unsafe(false);protect(saved?p:undefined)}
    },()=>{if(mine.current===write)unsafe(true)})
  },[original,p,holdFiles])
  const epoch=useRef(0)
  const [path,select]=useState('SKILL.md')
  const [tab,go]=useState<Tab>('speech')
  const [dialog,show]=useState<WindowName>('')
  const [name,title]=useState('')
  const [description,describe]=useState('')
  const [plugin,kind]=useState(true)
  const [version,number]=useState('')
  const [initialized,finish]=useState(false)
  const [busy,wait]=useState(false)
  const [checked,result]=useState('')
  const [error,report]=useState('')
  const [log,record]=useState<string[]>([])
  const [lab,test]=useState(true)
  const [prompt,ask]=useState('')
  const [saves,history]=useState<ReturnType<typeof revisions>>([])
  const [trial,preview]=useState<{project:Project;at:string}>()
  const [expanded,enlarge]=useState(false)
  const [count,guess]=useState('')
  const [checking,check]=useState<''|'suite'|'offer'>('')
  const [origin,attach]=useState<RequestLink>()
  const [pendingLink,pending]=useState<RequestLink>()
  const [returning,respond]=useState(false)
  const [passed,mark]=useState(false)
  const [ticket,link]=useState('')
  const [newTicket,hold]=useState('')
  const dirty=!!p && (!original||!sameProject(original,p))
  const sample=path.startsWith('samples/')
  const source=(sample?p?.samples:p?.files)?.[path] ?? ''
  const file=(fileName:string,tab:Tab='file')=>{select(fileName);go(tab);ask('')}
  const install=(next:Project,seed=false)=>{
    preview(undefined)
    const ref=seed?null:localStorage.getItem(requestKey+next.manifest.name)
    attach(ref?JSON.parse(ref) as RequestLink:undefined)
    link(seed?'':localStorage.getItem(postSlot+next.manifest.name)??'')
    history(seed?[]:revisions(next.manifest.name))
    mine.current=undefined
    unsafe(false);offerFiles(undefined);compareHold(false)
    protect(undefined)
    const ticket=++epoch.current
    if(!seed)void projectHold(next).then(value=>{
      if(ticket===epoch.current&&value)offerFiles(value)
    },()=>{if(ticket===epoch.current)unsafe(true)})
    load(next);base(seed?undefined:next);propose(undefined);revert(undefined)
    file(next.files['index.js']!==undefined?'index.js':'SKILL.md','speech')
    show('');result('');report('');record([])
    if(!seed){
      localStorage.setItem(lastKey,next.manifest.name)
      remember(next.manifest.name,next.manifest.name,next.manifest.version)
    }
  }
  const run=async(fn:()=>Promise<void>)=>{
    if(busy)return
    wait(true);report('')
    try{await fn()}catch(e){report(String(e))}finally{wait(false)}
  }
  const importer=<label className="m-stack"><b>{w.packageImport}</b><small>{w.importGuard}</small>
    <input type="file" aria-label={w.packageImport} accept=".json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value=''
      if(file)void run(async()=>{
        if(file.size>importLimit)throw Error(w.projectLimit)
        let next:Project
        try{next=importProject(await file.text())}catch{throw Error(w.invalidProject)}
        inspect(next);title((next.manifest.name.slice(0,43).replace(/-+$/,'')+'-copy'));show('packageCheck')
      })
    }}/>
  </label>
  const switchProject=(key:string)=>{
    if(dirty && !window.confirm(w.confirmDrop))return
    void run(async()=>install(await project.readCreativeProject!(key)))
  }
  useEffect(()=>{
    let live=true
    void run(async()=>{
      const rows=await project.listCreativeProjects!()
      if(!live)return
      list(rows)
      const last=rows.find(r=>r.name===(intent.target??localStorage.getItem(lastKey))) ?? rows[0]
      if(last){
        const next=await project.readCreativeProject!(last.name)
        if(live)install(next)
      }
    }).finally(()=>{if(live)finish(true)})
    return ()=>{live=false}
  },[project])
  useEffect(()=>{
    if(!initialized)return
    if(intent.action==='shelf'||intent.action==='notes')show('projects')
    if(intent.action==='recent' && intent.target && intent.target!==p?.manifest.name && p)switchProject(intent.target)
    if(intent.action==='tool')openTest()
    if(intent.action==='make'){title('');describe('');show('newProject')}
    if(intent.action==='incoming'){
      const raw=sessionStorage.getItem(inbound)
      if(!raw)return
      const req=JSON.parse(raw) as RequestLink
      if(req.id!==intent.target)return
      sessionStorage.removeItem(inbound)
      pending(req);hold('');title('');describe(req.title.slice(0,200));kind(req.kind==='plugin');show('newProject')
    }
    if(intent.action==='demand'&&intent.target){
      const key=intent.target
      void run(async()=>{
        const request=(await api.settings.listDemandPosts({})).find(row=>row.id===key&&row.claimed)
        if(!request)throw Error(w.newer)
        pending(undefined);hold(key);title('');describe(request.title.slice(0,200));kind(request.category!=='skill');show('newProject')
      })
    }
    if(intent.action==='talk'){go('speech');if(!p)show('newProject')}
  },[initialized,intent.id])
  useEffect(()=>addLeaveGuard(async()=>{
    if(busy||dirty){fail(w.saveFirst);return false}
    return true
  }),[dirty,busy])
  const save=()=>void run(async()=>{
    if(!p)return
    const rows=await project.listCreativeProjects!()
    const key=p.manifest.name
    if(!original && rows.some(r=>r.name===key)) throw Error(w.duplicate)
    if(original){
      const disk=await project.readCreativeProject!(key)
      if(!sameProject(disk,original))throw Error(w.reloadProject)
    }
    const status=await project.saveCreativeProject!(p)
    if(!status.ok)throw Error(status.issues.map(i=>i.message).join('\n'))
    base(p);result(w.passed)
    try{
      if(original)snapshot(original)
      snapshot(p);history(revisions(key))
      if(origin)localStorage.setItem(requestKey+key,JSON.stringify(origin))
      if(ticket)localStorage.setItem(postSlot+key,ticket)
    }catch(e){fail(e)}
    record(old=>[new Date().toLocaleTimeString()+' · '+w.saved+' · '+p.manifest.version,...old])
    localStorage.setItem(lastKey,key)
    remember(key,key,p.manifest.version)
    list(await project.listCreativeProjects!())
  })
  useEffect(()=>{
    const leave=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue=true}}
    const shortcut=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key==='s'&&!dialog&&!document.querySelector('[aria-modal=true]')&&document.querySelector('[data-page=room]')){
        e.preventDefault();if(p)save()
      }
    }
    window.addEventListener('beforeunload',leave)
    window.addEventListener('keydown',shortcut)
    return ()=>{window.removeEventListener('beforeunload',leave);window.removeEventListener('keydown',shortcut)}
  })
  const change=(text:string)=>{
    if(!p || busy)return
    const group=sample?'samples':'files'
    load({...p,[group]:{...p[group],[path]:text}});result('')
  }
  const updateFile=(target:string,after:string,undoing=false)=>{
    if(!p||busy)return
    const group=target.startsWith('samples/')?'samples':'files'
    const before=p[group][target]
    if(before===undefined||before===after)return
    revert(undoing?undefined:{path:target,before,after})
    load({...p,[group]:{...p[group],[target]:after}})
    record(old=>[new Date().toLocaleTimeString()+' · '+(undoing?w.restoreFile:w.applyRule)+' · '+target,...old])
    result('');propose(undefined);file(target)
  }
  const rules=p?.files['rules.json']
  const alterRules=()=>{
    if(!rules)return
    try{
      const rule:unknown=JSON.parse(rules)
      if(!rule||typeof rule!=='object'||!('skipDialogue' in rule)||typeof rule.skipDialogue!=='boolean'
        ||!('term' in rule)||typeof rule.term!=='string'){report(w.ruleInvalid);return}
      propose({path:'rules.json',before:rules,after:JSON.stringify({...rule,skipDialogue:!rule.skipDialogue},null,2)})
    }catch(_invalidRule){report(w.ruleInvalid)}
  }
  const example=(isPlugin:boolean)=>{
    kind(isPlugin)
    title(isPlugin?'story-tracker':'dialogue-reader')
    describe(isPlugin?w.startTemplate:w.skillTemplate)
    show('newProject')
  }
  const start=()=>{
    if(!name.trim() || !description.trim()||!name.match(/^[a-z0-9]+(-[a-z0-9]+)*$/))return
    if(items.some(item=>item.name===name)){report(w.duplicate);return}
    if(!dirty || window.confirm(w.confirmDrop)){
      install(starter(w,name,description,plugin),true);link(newTicket);hold('');attach(pendingLink);pending(undefined)
    }
  }
  const meta=()=>{
    if(!p)return
    describe(p.manifest.description);number(p.manifest.version);show('meta')
  }
  const add=(key:string)=>{
    if(!p || !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(key)||key.includes('..')||key.endsWith('/')){report(w.newPath);return}
    const group=key.startsWith('samples/')?'samples':'files'
    if(key in p.files || key in p.samples){report(w.duplicate);return}
    load({...p,[group]:{...p[group],[key]:''},manifest:{...p.manifest,[group]:[...p.manifest[group],key]}})
    result('');file(key);show('')
  }
  const listing=p?[...p.manifest.files,...p.manifest.samples]:[]
  const openTest=()=>{
    if(!p){show('sandbox');return}
    test(true);enlarge(true)
  }
  const closeLab=()=>{preview(undefined);enlarge(false);test(false)}
  const activeProject=trial?.project??p
  const runtime=activeProject?previewTool(activeProject):undefined
  const checkedProject=!dirty&&(checked===w.passed||items.some(item=>item.name===p?.manifest.name&&item.ok))
  const code=p?.manifest.kind==='restricted-template'?p.files['index.js']:undefined
  const proposeFile=(path:string,after:string|undefined)=>{
    if(!p||busy)return
    const before=p.files[path]
    if(before===undefined||!after||after===before){report(w.unsupportedFile);return}
    propose({path,before,after});report('')
  }
  const adjust=(patch:Parameters<typeof ruleChange>[1])=>{
    if(!rules)return
    try{proposeFile('rules.json',ruleChange(rules,patch))}catch{report(w.ruleInvalid)}
  }
  const command=(line:string)=>{
    const keyword=/^(?:查找|find)\s+(.{1,256})$/iu.exec(line)
    const expected=/^(?:补测试|expect)\s+(\d{1,6})$/iu.exec(line)
    if(code&&line===w.locate)proposeFile('index.js',withLocation(code))
    else if(rules&&keyword?.[1])adjust({term:keyword[1]})
    else if(rules&&expected?.[1])adjust({expected:Number(expected[1])})
    else if(rules&&line===w.addTest){guess('');show('addTest')}
    else if(rules&&/^(忽略对白|skip dialogue)$/iu.test(line))adjust({skipDialogue:true})
    else if(line===w.skillOutput&&p?.files['SKILL.md']){
      formatAs(p.files['refs/format.md']??w.skillFormat);show('fixedFormat')
    }
    else return false
    return true
  }
  const feedback=p&&(origin||ticket)&&<button disabled={busy||dirty} onClick={()=>void run(async()=>{
    mark(!!await tested(p));show('postFeedback')
  })}>{w.postFeedback}</button>
  const checks=p&&!trial&&<div className="m-tags">
    <button disabled={busy||!checkedProject} onClick={()=>{show('');check('suite')}}><Icon name="test" size={15}/>{w.suite}</button>
    <button disabled={busy||!checkedProject} onClick={()=>{show('');check('offer')}}><Icon name="box" size={15}/>{w.trialTo}</button>
  </div>
  const projectActions=<>
    <button className="m-solid" onClick={()=>example(true)}><Icon name="code"/>{w.startTemplate}</button>
    <button className="m-outline" onClick={()=>example(false)}><Icon name="spark"/>{w.skillTemplate}</button>
  </>
  return <div className="m-layout" data-rail={rail}>
    {rail && <Side collapse={()=>toggle(false)}>
      <Tool icon="plus" name={w.newProject} label active run={()=>{title('');describe('');show('newProject')}}/>
      <Tool icon="layers" name={w.projects} active={!dialog} label run={()=>show('projects')}/>
      <Tool icon="tile" name={w.templates} label run={()=>show('templates')}/>
      <Tool icon="test" name={w.sandbox} label run={openTest}/>
      <Tool icon="box" name={w.versions} label run={()=>show('versions')}/>
      {p && <><h4>{w.projectFiles}</h4>
        {listing.map(f=><Tool key={f} icon="code" name={f} active={path===f} label run={()=>file(f)}/>)}
        <Tool name={w.newFile} icon="plus" label run={()=>show('newFile')}/></>}
      {!!items.length && <h4>{w.recentProjects}</h4>}
      {items.map(i=><Tool name={i.name} key={i.name} icon="layers" label active={p?.manifest.name===i.name} disabled={busy} run={()=>switchProject(i.name)}/>)}
    </Side>}
    <main className="m-page">
      <header className="m-bar">
        {!rail && <Tool name={w.toggle} icon="side" run={()=>toggle(true)}/>}
        <button onClick={()=>show('projects')}>{w.projects}</button>
        <Icon name="next" size={13}/><strong>{p?.manifest.name ?? w.newProject}</strong><span className="m-fill"/>
        {p && <><Tool icon="sheet" name={w.export} label run={()=>show('versions')}/><Tool icon="time" name={w.history} label run={()=>go('history')}/></>}
        <Prefs/>
      </header>
      {error && !dialog && <div className="m-error">{error}</div>}
      {journalError&&<div className="m-error">{w.journalError}</div>}
      {holdFiles&&original&&<div className="m-row m-holdBanner"><span className="m-fill">{w.projectHeld} · {w.projectHeldHint}</span>
        <button className="m-outline" onClick={()=>compareHold(true)}>{w.compareHeld}</button></div>}
      {showHold&&holdFiles&&original&&<Dialog title={w.projectHeld} close={()=>compareHold(false)} wide>
        <small>{holdFiles.name} · {new Date(holdFiles.at).toLocaleString()} · {w.projectHeldHint}</small>
        {holdFiles.changes.map(c=><section key={c.path}><b>{c.path}</b>
          <div className="m-duo m-codeCompare"><article><small>{w.saved}</small><p>{[...original.manifest.files,...original.manifest.samples].includes(c.path)?(original.files[c.path]??original.samples[c.path]??''):''}</p></article>
            <article><small>{w.heldCopy}</small><p>{c.after}</p></article></div></section>)}
        {(dirty||!recoverProject(original,holdFiles))&&<p>{w.duoLate}</p>}
        <div className="m-tags">
          <button onClick={()=>download(holdFiles.name+'-draft.json',JSON.stringify(holdFiles,null,2))}>{w.export}</button>
          <button disabled={busy} onClick={()=>{
            if(!window.confirm(w.holdDiscard))return
            void forgetHold(original,holdFiles).then(()=>{
              mine.current=undefined;offerFiles(undefined);compareHold(false);unsafe(false)
            },()=>unsafe(true))
          }}>{w.holdDiscardLabel}</button>
          <button disabled={busy||dirty||!recoverProject(original,holdFiles)} onClick={()=>{
            const next=recoverProject(original,holdFiles)
            if(!next||dirty)return
            mine.current=Promise.resolve(holdFiles);offerFiles(undefined);compareHold(false)
            preview(undefined);load(next);propose(undefined);revert(undefined);result('');file(holdFiles.changes[0]!.path)
          }}>{w.restoreWork}</button>
        </div>
      </Dialog>}
      {!p ? <section className="m-first"><div className="m-art" data-art="creative"/>
        <h1>{w.newProject}</h1><p>{busy?w.loading:w.codeGuide}</p><div className="m-row">{projectActions}</div>
        <button onClick={()=>show('newProject')}><Icon name="plus"/>{w.other}</button></section> : <>
        <div className="m-projectTop">
          <Icon name="layers" size={30}/><div className="m-fill"><h2>{p.manifest.description}</h2>
            <small>{p.manifest.kind==='skill'?w.skill:w.template}　·　{p.manifest.version}　·　{dirty?w.dirty:w.saved}{dirty&&protectedEdit===p&&<span>　·　{w.fileProtected}</span>}</small></div>
          {undo&&<Tool icon="undo" name={w.restoreFile} label
            disabled={busy||(p.files[undo.path]??p.samples[undo.path])!==undo.after}
            run={()=>updateFile(undo.path,undo.before,true)}/>}
          <Tool icon="box" name={w.versions} run={()=>show('versions')}/>
          <Tool icon="edit" name={w.meta} run={meta}/>
          <button disabled={busy} className="m-outline" onClick={save}><Icon name="shield"/>{busy?w.wait:w.checkSave}</button>
          <Tool icon="side" name={lab?w.hideTest:w.startTool} run={()=>lab?closeLab():test(true)}/>
          <button className="m-solid" onClick={openTest}><Icon name="play"/>{w.sandbox}</button>
        </div>
        <div className="m-ide" data-lab={lab} data-expanded={expanded}>
          <section className="m-project">
            <div className="m-tabs">
              <Tool icon="chat" name={w.speech} active={tab==='speech'} label run={()=>go('speech')}/>
              <Tool icon="code" name={path} active={tab==='file'} label run={()=>go('file')}/>
              <Tool icon="time" name={w.history} active={tab==='history'} label run={()=>go('history')}/>
              <span className="m-fill"/><Tool icon="plus" name={w.newFile} run={()=>show('newFile')}/>
            </div>
            <div className="m-projectWork" hidden={tab!=='speech'}>
              <div className="m-tags">
                {code?<><button disabled={busy} onClick={()=>command(w.locate)}><Icon name="branch" size={14}/>{w.locate}</button>
                  <button disabled={busy} onClick={alterRules}>{w.toggleRule}</button>
                  <button disabled={busy} onClick={()=>command(w.addTest)}>{w.addTest}</button></>
                :<button onClick={()=>command(w.skillOutput)}>{w.skillOutput}</button>}
                {feedback}
                {ticket&&<button disabled={busy||dirty} onClick={()=>{sessionStorage.setItem(backSlot,ticket);navigate('forum')}}>{w.returnPost}</button>}
              </div>
              <Partner team={{
                  scope:{mode:'creative',key:JSON.stringify([p.manifest.name,p.manifest.kind])},
                  subject:p.manifest.kind+' · '+path,content:source,identity:JSON.stringify([path,p]),
                  sources:Object.entries(p.files).filter(([key])=>key!==path).map(([label,text])=>({label,text})),
                  accept:r=>updateFile(path,r.answer),
                }} scope={JSON.stringify([p.manifest.name,path])} references={Object.entries(p.files).filter(([k])=>k!==path)} command={command} key={p.manifest.name+'/'+path+prompt} initial={prompt} label={path} text={source} busy={busy}
                apply={text=>updateFile(path,text)}
                prompts={[[w.explain,w.codeQ],[w.test,w.testQ]]}
                lead={<div className="m-stack"><div className="m-row"><i className="m-mark"/><b>{w.brand} · {w.codetalk}</b></div>
                  <p>{w.codeGuide}</p>
                  {code&&<small>{w.labCommand}</small>}
                  <div className="m-snippet"><button className="m-list" onClick={()=>go('file')}><span>{path}</span>{w.chooseFile}<Icon name="next"/></button>
                    <pre>{source.split('\n').slice(0,7).join('\n').slice(0,650)}</pre></div>
                </div>}/>
            </div>
            {tab==='file' && <div className="m-projectWork">
              <div className="m-row"><select className="m-fill" value={path} aria-label={w.file} onChange={e=>file(e.target.value)}>
                {listing.map(k=><option key={k}>{k}</option>)}</select>
                <Tool icon="spark" name={w.codetalk} label run={()=>go('speech')}/>
                <Tool icon="sheet" name={w.export} run={()=>download(path.split('/').at(-1)!,source)}/></div>
              <textarea className="m-editor" spellCheck={false} readOnly={busy} aria-label={path} value={source} onChange={e=>change(e.target.value)}/>
            </div>}
            {tab==='history' && <div className="m-projectWork"><h2>{w.history}</h2><p>{items.find(r=>r.name===p.manifest.name)?.updatedAt ?? w.dirty}</p>
              {log.map((l,i)=><small key={i}>{l}</small>)}</div>}
          </section>
          {lab&&page==='room'&&dialog!=='sandbox'&&<aside className="m-test">
            {trial&&<div className="m-stack m-testing"><b>{w.trialPinned} · {trial.project.manifest.version}</b>
              <small>{new Date(trial.at).toLocaleString()}</small>
              <button className="m-outline" onClick={()=>preview(undefined)}>{w.backToEditor}</button></div>}
            {checks}
            {runtime?.error&&<small className="m-error">{runtime.error}</small>}
            {activeProject&&runtime?.files&&<TextLab files={runtime.files} key={p.manifest.name} samples={activeProject.samples} receive={api.startTool}
              rules={activeProject.files['rules.json']} checked={trial?w.snapshot:checkedProject?w.declarationOk:''} expand={closeLab}
              project={activeProject.manifest.name+' · '+activeProject.manifest.version+(trial?' · '+trial.at:'')}
              code={activeProject.manifest.kind==='restricted-template'?activeProject.files['index.js']:undefined}
              valid={trial!==undefined||checkedProject} skill={runtime.skill}/>}
          </aside>}
        </div>
      </>}
    </main>
    {checking&&p&&<ProjectChecks p={p} close={()=>check('')} offer={checking==='offer'}
      onPass={()=>record(old=>[new Date().toLocaleTimeString()+' · '+w.measured+' · '+p.manifest.version,...old])}/>}
    {patch&&<Dialog title={w.patchRule} close={()=>propose(undefined)} wide>
      <b>{patch.path}</b><div className="m-duo m-codeCompare"><article><small>{w.fileBefore}</small><p>{patch.before}</p></article>
        <article><small>{w.workingFile}</small><p>{patch.after}</p></article></div>
      <small>{w.confirmCode}</small>
      <button className="m-solid" disabled={busy||p?.files[patch.path]!==patch.before} onClick={()=>updateFile(patch.path,patch.after)}>{w.applyRule}</button>
    </Dialog>}
    {dialog && <Dialog title={w[dialog]} close={()=>{if(!returning){show('');report('');hold('');pending(undefined)}}}>
      {dialog==='fixedFormat'&&p&&<>
        <textarea rows={5} aria-label={w.fixedFormat} maxLength={900} value={format} onChange={e=>formatAs(e.target.value)}/>
        <button className="m-solid" disabled={!format.trim()||format.trim()===p.files['refs/format.md']?.trim()} onClick={()=>{
          show('')
          if(p.files['refs/format.md']!==undefined)proposeFile('refs/format.md',format.trim())
          else proposeFile('SKILL.md',p.files['SKILL.md']!.trimEnd()+'\n\n'+format.trim()+'\n')
        }}>{w.patchRule}</button>
      </>}
      {dialog==='packageCheck'&&incoming&&<>
        <b>{incoming.manifest.name} · {incoming.manifest.version}</b><p>{incoming.manifest.description}</p>
        <small>{w.importGuard}</small>
        {[...Object.entries(incoming.files),...Object.entries(incoming.samples)].map(([key,body])=>
          <details key={key}><summary>{key}</summary><pre className="m-wrap">{body}</pre></details>)}
        <label>{w.copyCode}<input value={name} maxLength={48} aria-label={w.copyCode} onChange={e=>title(e.target.value)}/></label>
        <button className="m-solid" disabled={busy||!projectName(name)||name===incoming.manifest.name} onClick={()=>void run(async()=>{
          if((await project.listCreativeProjects!()).some(row=>row.name===name))throw Error(w.duplicate)
          if(dirty&&!window.confirm(w.confirmDrop))return
          install(projectCopy(incoming,name),true);hold('');pending(undefined);inspect(undefined)
        })}>{w.openCopy}</button>
      </>}
      {dialog==='postFeedback'&&p&&<>
        <h3>{origin?.title??p.manifest.description}</h3><p>{w.postNotice}</p>
        <b>{p.manifest.name} · {p.manifest.kind==='skill'?w.skill:w.plugin} · {passed?w.measured:w.returnDraft}</b>
        <button disabled={busy||returning} className="m-solid" onClick={async()=>{
          // Only the transfer is pending. The project is idle and both versioned drains must run.
          respond(true);report('')
          try{
            const kind=p.manifest.kind==='skill'?'skill':'plugin'
            const disk=await project.readCreativeProject!(p.manifest.name)
            if(!sameProject(disk,p)||!!await tested(p)!==passed)throw Error(w.reloadProject)
            if(origin){
              await sendTo(origin.from,{type:'feedback',id:origin.id,name:p.manifest.name,kind,state:passed?'checked':'draft'},w)
            }else if(ticket){
              localStorage.setItem(receivedKey+ticket,p.manifest.name+' · '+w[kind]+' · '+(passed?w.measured:w.returnDraft))
              sessionStorage.setItem(backSlot,ticket);show('');navigate('forum')
            }
          }catch(e){report(String(e))}finally{respond(false)}
        }}>{w.sendBack}{origin?' · '+w[origin.from]:''}</button>
      </>}
      {dialog==='addTest'&&<>
        <b>{w.testQuestion}</b><input type="number" min={0} value={count} onChange={e=>guess(e.target.value)}/>
        <button className="m-solid" disabled={!/^\d{1,6}$/.test(count)} onClick={()=>{show('');adjust({expected:Number(count)})}}>{w.review}</button>
      </>}
      {dialog==='templates' && <>{projectActions}<p>{w.pluginNote}</p></>}
      {dialog==='projects' && <>{importer}
        <button className="m-solid" onClick={()=>{title('');describe('');show('newProject')}}>{w.newProject}</button>
        {items.map(i=><button key={i.name} className="m-list" disabled={busy} onClick={()=>switchProject(i.name)}>
          <span>{i.name}<small>{i.description}</small></span>{i.version}</button>)}
      </>}
      {dialog==='newProject' && <>{!newTicket&&!pendingLink&&importer}
        {pendingLink&&<section className="m-package"><b>{w[pendingLink.from]} · {pendingLink.title}</b><p>{pendingLink.body}</p></section>}
        <div className="m-tags"><button data-active={plugin} onClick={()=>kind(true)}>{w.template}</button>
          <button data-active={!plugin} onClick={()=>kind(false)}>{w.skill}</button></div>
        <input placeholder={w.skillName} value={name} onChange={e=>title(e.target.value)} maxLength={48}/>
        <small>{w.skillName}</small>
        <input placeholder={w.toolName} value={description} onChange={e=>describe(e.target.value)} maxLength={200}/>
        <small>{w.pluginNote}</small>
        <button className="m-solid" onClick={start} disabled={busy||!description.trim()||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)}>{w.create}</button>
      </>}
      {dialog==='sandbox'&&page==='room'&&<TextLab receive rules={rules} samples={{'samples/input.md':w.sampleText.replaceAll('\\n','\n')}} checked={checkedProject?w.declarationOk:''}/>}
      {dialog==='versions' && <>{importer}<p>{w.installInfo}</p>
        {checks}{feedback}<small>{w.toolGuide}</small>
        {p && <>
          <button className="m-outline" onClick={meta}>{p.manifest.name} · {p.manifest.version}<Icon name="edit"/></button>
          <button className="m-solid" onClick={()=>download(p.manifest.name+'.json',JSON.stringify(p,null,2))}>{w.download}</button>
          <h3>{w.snapshot}</h3><small>{w.snapHelp} {w.lastSaves}</small>
          {saves.map(({project:copy,at},i)=><details key={at}>
            <summary>{copy.manifest.version} · {new Date(at).toLocaleString()} {sameProject(copy,p)?w.current:''}</summary>
            <p>{copy.manifest.description}</p>
            {changedFiles(copy,p).map(k=><details key={k}><summary>{k}</summary>
              <pre className="m-code">{copy.files[k]??copy.samples[k]??'—'}</pre></details>)}
            <button className="m-outline" disabled={busy} onClick={()=>{preview({project:copy,at});show('');openTest()}}>{w.tryVersion}</button>
            <button className="m-outline" disabled={busy||sameProject(copy,p)} onClick={()=>{
              if(dirty&&!window.confirm(w.confirmDrop))return
              preview(undefined);load(copy);propose(undefined);revert(undefined);result('');show('');file(changedFiles(copy,p).find(k=>k in copy.files||k in copy.samples)??'SKILL.md')
              record(rows=>[w.restoreWork+' · '+saves[i]?.at,...rows])
            }}>{w.restoreWork}</button>
          </details>)}
          <button onClick={()=>download('SKILL.md',p.files['SKILL.md']??'')}>{w.export} SKILL.md</button>
        </>}
        <button onClick={()=>{show('');go('history');if(!p)show('projects')}}>{w.projects}</button></>}
      {dialog==='newFile' && <NameForm name={w.newPath} submit={add}/>}
      {dialog==='meta' && p && <>
        <input aria-label={w.toolName} value={description} onChange={e=>describe(e.target.value)}/>
        <input aria-label={w.revision} value={version} onChange={e=>number(e.target.value)}/>
        <button className="m-solid" disabled={busy||!description.trim()||!version.trim()} onClick={()=>{
          load({...p,manifest:{...p.manifest,description,version}});result('');show('')
        }}>{w.ok}</button>
      </>}
      {error && <small className="m-error">{error}</small>}
    </Dialog>}
  </div>
}
