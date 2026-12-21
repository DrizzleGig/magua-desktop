/** Native provider choices and optional author shortcuts share a single catalog. */
import { useEffect, useState } from 'react'
import { TIER_IDS, resolveTierPlan, type TierId } from '../models/tier-resolver.ts'
import { selectTierSettingsWorkspace, type TierSettingsCatalog } from '../settings/sections/TierSettingsSection.tsx'
import { useDesk } from './Foundation.tsx'

export function ModelPicker({compact=false,close}:{compact?:boolean;close():void}){
  const {api,w,model,inherited,setModel}=useDesk()
  const tiers=api.studio.tiers
  const workspace=api.useWorkspaces(s=>selectTierSettingsWorkspace(s.items)?.workspaceId)
  const [catalog,list]=useState<TierSettingsCatalog>()
  const [active,pick]=useState(model??inherited)
  const [slot,set]=useState<TierId>('balanced')
  const [error,fail]=useState('')
  const [saved,notice]=useState(false)
  const [generation,refresh]=useState(0)
  useEffect(()=>{
    let live=true
    list(undefined);fail('')
    void tiers.loadCatalog?.().then(c=>{if(live)list(c)},e=>{if(live)fail(String(e))})
    return ()=>{live=false}
  },[tiers,generation])
  const groups=catalog?.groups.filter(g=>g.models.length)??[]
  const plan=workspace?tiers.readPlan(workspace)?.plan:undefined
  const map=plan && catalog?resolveTierPlan({plan,directory:{status:'ready',groups:catalog.groups}}):undefined
  const row=groups.find(g=>g.id===active?.provider)??groups[0]
  const selected=row?.models.find(m=>m.id===active?.model)??row?.models[0]
  const levels=selected?.reasoning?.efforts??[]
  const effort=levels.find(level=>level.id===active?.reasoningEffort)?.id
  const choose=(provider:string,id:string,level?:string)=>{
    pick({provider,model:id,...(level&&{reasoningEffort:level})})
    notice(false);fail('')
  }
  const commit=(persist:boolean)=>{
    if(!row||!selected)return
    const current={provider:row.id,model:selected.id,...(effort&&{reasoningEffort:effort})}
    if(persist && plan){
      const e=tiers.savePlan({...plan,defaultTier:slot,selections:{...plan.selections,[slot]:current}})
      if(e){fail(w.globalFail);return}
      notice(true)
    }
    setModel(current)
    if(compact)close()
  }
  return <div className="m-stack m-modelPick">
    {compact && <button onClick={()=>{setModel(undefined);close()}}>{w.autoModel}</button>}
    {!catalog&&!error && <small>{w.loading}</small>}
    {error && <small className="m-error">{error}</small>}
    {catalog && !groups.length && <p>{w.noCatalog}</p>}
    {!!catalog?.failures?.length && <small>{w.someMissing}</small>}
    {map && TIER_IDS.some(id=>map.tiers[id].ok) && <>
      <small>{w.slot}</small><div className="m-tags">{TIER_IDS.map(id=>{
        const x=map.tiers[id]
        return x.ok && <button key={id} title={[x.selection.model,x.selection.reasoningEffort].filter(Boolean).join(' · ')}
          onClick={()=>{pick(x.selection);set(id);notice(false);if(compact){setModel(x.selection);close()}}}>{api.t(`tier.label.${id}`)}</button>
      })}</div>
    </>}
    {row && selected && <>
      <label>{w.supplier}<select value={row.id} onChange={e=>{
        const next=groups.find(g=>g.id===e.target.value)
        if(next?.models[0])choose(next.id,next.models[0].id)
      }}>{groups.map(g=><option key={g.id} value={g.id}>{g.name||g.id}</option>)}</select></label>
      <label>{w.model}<select value={selected.id} onChange={e=>choose(row.id,e.target.value)}>
        {row.models.map(m=><option key={m.id} value={m.id}>{m.name||m.id}</option>)}
      </select></label>
      {levels.length ? <>
        <b>{w.strength}</b>
        <div className="m-tags">
          <button data-active={!effort} onClick={()=>choose(row.id,selected.id)}>{w.providerAuto}</button>
          {levels.map(l=><button key={l.id} data-active={effort===l.id} onClick={()=>choose(row.id,selected.id,l.id)}>{l.id}</button>)}
        </div>
      </> : <small>{w.noLevel}</small>}
      <button className="m-solid" onClick={()=>commit(false)}>{w.useModel}</button>
      {!compact && plan && <details><summary>{w.slotEdit}</summary>
        <p>{w.slotHint}</p>
        <div className="m-tags">{TIER_IDS.map(id=><button key={id} data-active={slot===id}
          onClick={()=>{set(id);notice(false)}}>{api.t(`tier.label.${id}`)}</button>)}</div>
        <button onClick={()=>commit(true)}>{saved?w.saved:w.mainTier}</button>
      </details>}
    </>}
    <div className="m-tags">
      <button onClick={()=>{close();api.preferences('connections')}}>{w.openModels}</button>
      <button onClick={()=>refresh(g=>g+1)}>{w.retry}</button>
    </div>
  </div>
}
