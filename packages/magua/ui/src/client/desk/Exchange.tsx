/** The market and request board live in the same partition as the active space. */
import { useEffect, useState } from 'react'
import type { DemandPost, DemandCategory, LocalSkillManifest, LocalSkillSummary, LocalSkillBackupEntry, LocalSkillTrashEntry, SkillCatalogEntry } from '@magua/api-novel/types'
import { TrialCards } from './ToolMarket.tsx'
import { sendTo,receivedKey } from './toolRuntime.ts'
import { postSlot, backSlot, commentsSlot } from './projectHistory.ts'
import { Dialog, Icon, Tool, icons, modes, useDesk, type Mode } from './Foundation.tsx'

export function Exchange({page}:{page:'market'|'tools'|'forum'}) {
  const {w,api,open,go:navigate}=useDesk()
  const a=api.settings
  const board=page==='forum', tools=page==='tools'
  const [reply,typeReply]=useState('')
  const [links,link]=useState<{name:string;version:string;post:string;kind:string;description:string}[]>([])
  const [q,search]=useState('')
  const [tab,go]=useState<'discover'|'plugin'|'skill'|'installed'|'bookmarkTool'|'builtIn'|'popular'|'newest'|'mine'>(board?'popular':tools?'installed':'discover')
  const [busy,wait]=useState(false)
  const [error,report]=useState('')
  const [skills,list]=useState<LocalSkillSummary[]>([])
  const [trash,bin]=useState<LocalSkillTrashEntry[]>([])
  const [backups,versions]=useState<LocalSkillBackupEntry[]>([])
  const [entries,catalog]=useState<readonly SkillCatalogEntry[]>([])
  const [posts,save]=useState<DemandPost[]>([])
  const [dialog,show]=useState<'install'|'catalog'|'askFor'|'bin'|'official'|'skill'|'forum'|'fromRequest'|''>('')
  const [mode,select]=useState<Mode>(api.mode)
  const [selected,pick]=useState('')
  const [category,kind]=useState<DemandCategory>('feature')
  const [title,name]=useState('')
  const [body,write]=useState('')
  const [source,path]=useState('')
  const [preview,check]=useState<LocalSkillManifest>()
  const [url,address]=useState('')
  const [entry,inspect]=useState<SkillCatalogEntry>()
  const skill=skills.find(s=>s.name===selected), post=posts.find(p=>p.id===selected)
  const comments=(id:string):string[]=>{
    try{
      const rows:unknown=JSON.parse(localStorage.getItem(commentsSlot+id)??'[]')
      if(Array.isArray(rows))return rows.filter(r=>typeof r==='string')
    }catch{ /* Ignore unreadable replies. */ }
    return []
  }
  const sync=async()=>{
    if(board)save(await a.listDemandPosts({}))
    else list(await a.listLocalSkills())
  }
  const run=async(fn:()=>Promise<unknown>,refresh=true,close=true)=>{
    if(busy)return
    wait(true);report('')
    try{await fn();if(refresh)await sync();if(close)show('')}catch(e){report(String(e))}finally{wait(false)}
  }
  useEffect(()=>{
    let live=true
    const load=async()=>{
      if(board){
        const rows=await a.listDemandPosts({})
        if(!live)return
        save(rows)
        const id=sessionStorage.getItem(backSlot)
        if(id&&rows.some(row=>row.id===id)){sessionStorage.removeItem(backSlot);pick(id);show('forum')}
      }
      else {const rows=await a.listLocalSkills();if(live)list(rows)}
      if(api.mode==='creative'){
        const projects=await api.project.listCreativeProjects!()
        if(live)link(projects.map(({name,version,description,kind})=>({name,version,description,kind:kind==='skill'?'skill':'plugin',post:localStorage.getItem(postSlot+name)??''})))
      }
    }
    void load().catch(e=>{if(live)report(String(e))})
    return ()=>{live=false}
  },[page])
  const bins=async()=>{
    bin(await a.listLocalSkillTrash())
    versions(await a.listLocalSkillBackups?.()??[])
  }
  const match=(name:string)=>name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase())
  const cards=skills.filter(s=>match(s.name+' '+s.description))
  const visible=posts.filter(p=>match(p.title+' '+p.body)&&(tab!=='mine'||p.voted||p.claimed))
    .sort((a,b)=>tab==='popular' && b.votes!==a.votes?b.votes-a.votes:b.createdAt.localeCompare(a.createdAt))
  const builtin={novel:w.reader,fanfic:w.fanTalk,roleplay:w.memory,creative:w.test}
  const labels=board?(['popular','newest','mine'] as const):(['discover','plugin','skill','installed','bookmarkTool','builtIn'] as const)
  const postActions=(p:DemandPost)=><div className="m-row">
    <button data-active={p.voted} disabled={busy} onClick={()=>void run(()=>p.voted?a.unvoteDemandPost(p.id):a.voteDemandPost(p.id),true,false)}><Icon name="star" size={15}/>{p.voted?w.voted:w.vote} {p.votes}</button>
    {p.claimed&&<button disabled={busy} onClick={()=>{
      if(api.mode==='creative'){show('');open('creative','demand',p.id)}
      else{pick(p.id);show('fromRequest')}
    }}>{w.fromPost}</button>}
    <button data-active={p.claimed} disabled={busy} onClick={()=>void run(()=>p.claimed?a.releaseDemandClaim(p.id):a.claimDemandPost(p.id),true,false)}>{p.claimed?w.giveUp:w.take}</button>
  </div>
  return <div className="m-scroll"><section className="m-bound">
    <div className="m-row"><div className="m-fill"><h1>{board?w.askMarket:w[page]}</h1>
      <p>{board?w.localOnly:tools?w.workspaceTools:w.marketHint}</p></div>
      <button className="m-outline" onClick={()=>navigate(board?'market':'forum')}>{board?w.askTools:w.askMarket}</button>
      {!board&&<button className="m-outline" onClick={()=>open('creative','make')}>{w.makeTool}</button>}
      <button className="m-solid" onClick={()=>show(board?'askFor':'install')}><Icon name="plus"/>{board?w.askFor:w.install}</button>
    </div>
    <div className="m-tabs">
      {labels.map(k=><button key={k} data-active={k===tab} onClick={()=>go(k)}>{w[k]}</button>)}
      <span className="m-fill"/><input type="search" placeholder={w.search} value={q} onChange={e=>search(e.target.value)}/>
    </div>
    {board ? <>
      {visible.map(p=><article key={p.id} className="m-request">
        <small>{w[p.category]}　·　{p.status==='open'?(p.claimed?w.claimedHere:w.dopen):w[p.status]}</small>
        <button onClick={()=>{pick(p.id);typeReply('');show('forum')}}>{p.title}</button>
        <p>{p.body}</p>{postActions(p)}
      </article>)}
      {!visible.length && !busy && <div className="m-first">
        <Icon name="chat" size={32}/><p>{w.localBoard}</p><button className="m-outline" onClick={()=>show('askFor')}>{w.askFor}</button>
      </div>}
    </> : <>
      <div className="m-row"><small className="m-fill">{tab==='plugin'?w.plugHelp:w.libraryHint}</small>
        <Tool icon="connect" name={w.catalog} label run={()=>show('catalog')}/>
        <Tool icon="inbox" name={w.bin} label run={()=>{show('bin');void run(bins,false,false)}}/>
      </div>
      <div className="m-grid">
        <TrialCards tab={tab} query={q}/>
        {links.filter(t=>(tab==='discover'||tab===t.kind)&&match(t.name+' '+t.description)).map(t=>
          <button key={t.name} onClick={()=>open('creative','recent',t.name)}>
            <Icon name={t.kind==='skill'?'spark':'code'} size={25}/><strong>{t.name}</strong><small>{t.description}</small>
            <small>{w.openWork}　·　{t.version}</small>
          </button>)}
        {(tab==='discover'||tab==='builtIn'||tools&&tab==='installed') && modes.filter(m=>(!tools || m===api.mode)&&match(w[m]+builtin[m])).map(m=>
          <button key={m} data-mode={m} onClick={()=>{select(m);show('official')}}>
            <Icon name={icons[m]} size={25}/><strong>{builtin[m]}</strong><small>{w[m]}　·　{w.builtIn}</small>
          </button>)}
        {['discover','skill','installed'].includes(tab) && cards.map(s=><button key={s.name} onClick={()=>{pick(s.name);inspect(undefined);show('skill')}}>
          <Icon name="spark" size={25}/><strong>{s.name}</strong><small>{s.description}</small><small>{s.enabled?w.toggleOn:w.toggleOff}　{String(s.version??'')}</small>
        </button>)}
        {(tab==='discover'||tab==='skill') && entries.filter(e=>match(e.name+e.description)).map(e=><button key={e.id} onClick={()=>{inspect(e);pick('');show('skill')}}>
          <Icon name="book" size={25}/><strong>{e.name}</strong><small>{e.description}</small><small>{w.catalogView} · {e.version}</small>
        </button>)}
        {['discover','skill','installed'].includes(tab) && <button onClick={()=>show('install')}><Icon name="plus" size={26}/><strong>{w.install}</strong><small>{w.folder}</small></button>}
      </div>

    </>}
    {busy && !dialog && <small>{w.wait}</small>}
    {!dialog && !!error && <p className="m-error">{error}</p>}
    {dialog && <Dialog title={w[dialog]} close={()=>{show('');report('')}}>
      {dialog==='official' && <>
        <h2>{builtin[mode]}</h2><p>{w.toolInfo}</p>
        <button className="m-solid" onClick={()=>{show('');open(mode,'tool')}}>{w.openSpace} · {w[mode]}</button>
      </>}
      {dialog==='install' && <>
        <p>{w.enableGuide}</p><input placeholder={w.folder} value={source} disabled={busy} onChange={e=>{path(e.target.value);check(undefined)}}/>
        <button className="m-outline" disabled={busy||!source.trim()} onClick={()=>void run(async()=>check(await a.inspectLocalSkill!(source.trim())),false,false)}>{w.inspect}</button>
        {preview && <><b>{preview.name} · {preview.version}</b><p>{preview.description}</p>
          {preview.files?.map(f=><small key={f.path}>{f.path} · {f.bytes} B</small>)}
          <button className="m-solid" disabled={busy} onClick={()=>void run(async()=>{
            const next=await a.inspectLocalSkill!(source.trim())
            if(JSON.stringify(next)!==JSON.stringify(preview)){check(next);throw Error(w.checkTitle)}
            await a.installLocalSkill(source.trim());check(undefined);path('');go('installed')
          })}>{w.install}</button></>}
      </>}
      {dialog==='catalog' && <>
        <p>{w.catalogHint}</p><input type="url" value={url} onChange={e=>address(e.target.value)}/>
        <button className="m-solid" disabled={!url.trim()||busy} onClick={()=>void run(async()=>{
          const snapshot=await a.loadSkillCatalog(url.trim());catalog(snapshot.catalog.entries);go('skill')
        },false)}>{w.catalog}</button>
      </>}
      {dialog==='skill' && (skill||entry) && <>
        <b>{skill?.name??entry?.name} · {skill?.version??entry?.version}</b>
        <p>{skill?.description??entry?.description}</p>
        {skill ? <div className="m-tags">
          <button disabled={busy} onClick={()=>void run(()=>a.setLocalSkillEnabled(skill.name,!skill.enabled))}>{skill.enabled?w.off:w.on}</button>
          <button disabled={busy} onClick={()=>void run(()=>a.removeLocalSkill(skill.name))}>{w.trash}</button>
        </div>:<><p>{entry?.url}</p><button onClick={()=>show('install')}>{w.install}</button></>}
      </>}
      {dialog==='bin' && <>
        {!backups.length&&!trash.length && !busy && <p>{w.empty}</p>}
        {trash.map(s=><button className="m-list" key={s.id} disabled={busy} onClick={()=>void run(()=>a.restoreLocalSkill(s.id))}>{s.name}{w.getBack}</button>)}
        {backups.map(s=><button className="m-list" key={s.id} disabled={busy} onClick={()=>void run(()=>a.rollbackLocalSkill(s.id))}>{s.name}{w.rollback}</button>)}
      </>}
      {dialog==='askFor' && <>
        <small>{w.localOnly}</small><div className="m-tags">
          {(['feature','skill','bug'] as const).map(c=><button key={c} data-active={c===category} onClick={()=>kind(c)}>{w[c]}</button>)}
        </div>
        <input placeholder={w.request} value={title} onChange={e=>name(e.target.value)}/>
        <textarea rows={5} placeholder={w.wanted} value={body} onChange={e=>write(e.target.value)}/>
        <button className="m-solid" disabled={busy||!title.trim()||!body.trim()} onClick={()=>void run(async()=>{
          await a.createDemandPost({title:title.trim(),body:body.trim(),category});name('');write('');go('newest')
        })}>{w.askFor}</button>
      </>}
      {dialog==='fromRequest'&&post&&<>
        <h3>{post.title}</h3><p>{post.body}</p><small>{w.sendRequest}</small>
        <button disabled={busy||!post.claimed} className="m-solid" onClick={()=>void run(()=>sendTo('creative',{
          type:'request',id:post.id,title:post.title,body:post.body,kind:post.category==='skill'?'skill':'plugin'
        },w),false,false)}>{w.fromRequest}</button>
      </>}
      {dialog==='forum' && post && <>
        {localStorage.getItem(receivedKey+post.id)&&<section className="m-package">
          <small>{w.postFeedback}</small><b>{localStorage.getItem(receivedKey+post.id)}</b><small>{w.sourceStatus}</small>
          <button onClick={()=>{show('');navigate('market')}}>{w.marketLink}</button>
        </section>}
        <h3>{post.title}</h3><p>{post.body}</p>{postActions(post)}
        {links.filter(t=>t.post===post.id).map(t=><button key={t.name} className="m-list" onClick={()=>{show('');open('creative','recent',t.name)}}>
          {t.name} · {t.version}<span>{w.openWork}</span></button>)}
        {comments(post.id).map((text,i)=><p key={i} className="m-wrap">{text}</p>)}
        <textarea rows={2} maxLength={2000} placeholder={w.askReply} value={reply} onChange={e=>typeReply(e.target.value)}/>
        <button className="m-outline" disabled={busy||!reply.trim()} onClick={()=>void run(async()=>{
          localStorage.setItem(commentsSlot+post.id,JSON.stringify([...comments(post.id),new Date().toLocaleString()+'\n'+reply.trim()]))
          typeReply('')
        },false,false)}>{w.askReply}</button>
        <div className="m-tags">{(['open','planned','done','declined'] as const).map(st=><button key={st} disabled={busy}
          data-active={st===post.status} onClick={()=>void run(()=>a.setDemandPostStatus(post.id,st),true,false)}>{st==='open'?w.dopen:w[st]}</button>)}</div>
      </>}
      {busy && <small>{w.wait}</small>}
      {error && <p className="m-error">{error}</p>}
    </Dialog>}
  </section></div>
}
