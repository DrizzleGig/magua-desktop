import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, expect, it } from 'vitest'
import type { TeamRequest, TeamScope, AgentModel } from '@magua/novel-core'
import { TeamService } from '../src/team-service.ts'
import { WritingBudgetStore } from '../src/writing-budget.ts'
import { WritingTaskStore } from '../src/writing-tasks.ts'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root,{recursive:true,force:true})
})
async function prepare(mode: TeamScope['mode']) {
  const dir = await mkdtemp(join(tmpdir(),'magua-team-'))
  roots.push(dir)
  const create = () => new TeamService(mode,dir,new WritingTaskStore(join(dir,'tasks.json')),new WritingBudgetStore(join(dir,'budget.json')))
  const request: TeamRequest = { scope:{mode,key:'one'},revision:0,runId:randomUUID(),anchor:'b'.repeat(64),
    subject:'test',question:'ask',content:'base',sources:[],approved:[] }
  return {create,dir,request,scope:request.scope}
}
const route = {provider:'local',model:'fixture'}
const pair: AgentModel = {open:spec=>({async next(){return {text:spec.role,calls:[]}}})}

it('scopes memory, checks revisions and grants tools only to the first role',async()=>{
  const {create,request,scope}=await prepare('fanfic')
  const svc=create()
  const b=await svc.edit({scope,action:'remember',id:'',text:'remembered',revision:0})
  await expect(svc.read({...scope,mode:'roleplay'})).rejects.toThrow()
  expect((await svc.read({...scope,key:'two'})).notes).toHaveLength(0)
  await expect(svc.run(request,pair,route)).rejects.toThrow()
  const trace:string[]=[]
  const model:AgentModel={open(spec){
    trace.push(spec.input)
    return {async next(tools,results){
      if(spec.role==='fanfic-first'&&!results.length) {
        expect(tools).toHaveLength(1)
        return {text:'',calls:[{id:'a',name:'search_sources',arguments:'{"query":"window"}'}]}
      }
      if(spec.role==='fanfic-first')expect(results[0]?.result).toContain('rain')
      else expect(tools).toHaveLength(0)
      return {text:spec.role,calls:[]}
    }}
  }}
  const input={...request,revision:b.revision,approved:[b.notes[0]!.id],sources:[{label:'line',text:'rain on window'}]}
  const result=await svc.run(input,model,route)
  expect(trace.every(s=>s.includes('remembered'))).toBe(true)
  expect(trace[0]).not.toContain('rain')
  expect(trace[1]).toContain('rain')
  expect(result.reports[0]?.answer).toBe('fanfic-second')
  const again=create()
  expect(await again.read(scope)).toEqual(result)
  const off=await again.edit({scope,action:'archive',id:b.notes[0]!.id,text:'',revision:result.revision})
  await expect(again.run({...input,runId:randomUUID(),revision:off.revision},model,route)).rejects.toThrow()
  expect(trace).toHaveLength(2)
})

it('keeps a prior file suggestion after an unauthorized request or stop',async()=>{
  const {create,request,scope}=await prepare('creative')
  const svc=create()
  const b=await svc.run(request,pair,route)
  expect(b.reports[0]?.answer).toBe('creative-first')
  expect(b.reports[0]?.review).toBe('creative-second')
  const denied: AgentModel={open:()=>({async next(){return {text:'',calls:[{id:'a',name:'search_sources',arguments:'{"query":"x"}'}]}}})}
  await expect(svc.run({...request,runId:randomUUID(),revision:b.revision},denied,route)).rejects.toThrow()
  const now=await svc.read(scope)
  const id=randomUUID()
  const waiting=svc.run({...request,runId:id,revision:now.revision},pair,route)
  expect(svc.cancel('other')).toBe(false)
  expect(svc.cancel(id)).toBe(true)
  await expect(waiting).rejects.toThrow()
  expect((await create().read(scope)).reports).toEqual(b.reports)
})

it('detects an interrupted second role after restart and never replays it',async()=>{
  const {create,scope,request}=await prepare('roleplay')
  let calls=0
  const model:AgentModel={open:()=>({async next(){calls++;return {text:'ok',calls:[]}}})}
  const svc=create()
  const prior=await svc.run(request,model,route)
  const gate=Promise.withResolvers<void>()
  const entered=Promise.withResolvers<void>()
  const blocked:AgentModel={open:spec=>({async next(){
    if(spec.role==='roleplay-second'){entered.resolve();await gate.promise}
    return {text:'partial',calls:[]}
  }})}
  const running=svc.run({...request,revision:prior.revision,runId:randomUUID()},blocked,route)
  await entered.promise
  try{
    const probe=await create().read(scope)
    expect(probe.state).toBe('interrupted')
    expect(probe.reports).toEqual(prior.reports)
    expect(calls).toBe(2)
  }finally{gate.resolve();await running}
})

it('keeps malformed data intact and blocks model access',async()=>{
  const {create,scope,dir,request}=await prepare('creative')
  const svc=create()
  await svc.edit({scope,revision:0,text:'keep',id:'',action:'remember'})
  const file=join(dir,(await readdir(dir)).find(f=>f.startsWith('team-'))!)
  await writeFile(file,'{"broken"', 'utf8')
  await expect(svc.run({...request,revision:1},pair,route)).rejects.toThrow()
  expect(await readFile(file,'utf8')).toBe('{"broken"')
})
