import { expect, it } from 'vitest'
import { appendFile, link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bootstrapWorkspaces } from '../src/workspace-bootstrap.ts'
import { copySeed,exportSnapshot,importSnapshot,manageCopy,restoreSnapshot,snapshots,takeSnapshot,verifySnapshot } from '../src/workspace-snapshots.ts'
import type { WorkspaceFenceModule } from '../src/workspace-read-fence.ts'

async function fixture() {
  const root=await mkdtemp(join(tmpdir(),'magua-snapshot-'))
  const vault=join(root,'renderer-storage')
  await mkdir(vault)
  const {registry,manifests}=await bootstrapWorkspaces({root,profileId:'test',create:true})
  const current=manifests.find(m=>m.modeId==='creative')!
  const home=join(root,'workspaces',current.workspaceId,'dsh-home','magua')
  await mkdir(join(home,'creative-projects'),{recursive:true})
  const file=join(home,'creative-projects','play.json')
  await writeFile(file,'{"hello":1}')
  await writeFile(join(home,'demand-board.json'),'[123]')
  await writeFile(join(home,'excluded.json'),'excluded')
  const verified={coverage:'complete' as const,auditedObjects:1,checkedObjects:1,skippedObjects:0,repairedObjects:0}
  const fence:WorkspaceFenceModule={
    workspaceFenceSid:path=>path,applyWorkspaceFence:(_,deny)=>{expect(deny.length).toBe(4);return 4},
    verifyWorkspaceFence:()=>verified,verifyWorkspaceDeniedForAll:()=>verified,
  }
  return {root,vault,registry,current,fence,file,cleanup:()=>rm(root,{recursive:true,force:true})}
}

const read=async()=>[['magua.author.lastProject','play'],['magua.author.toolTests.play','excluded'],['magua.provider','excluded']]

it('rotates verified snapshots and restores author data alone in another workspace',async()=>{
  const src=await fixture()
  try {
    for(let i=0;i<6;i++)await takeSnapshot(src,read)
    const rows=await snapshots(src)
    expect(rows).toHaveLength(5)
    const id=rows[0]!.id
    const bytes=await readFile(join(src.vault,'magua-snapshots',src.current.workspaceId,id))
    expect(bytes.includes('excluded')).toBe(false)
    await writeFile(src.file,'{}')
    const copy=await restoreSnapshot(src,id)
    const current=(await src.registry.load()).find(m=>m.workspaceId===copy)!
    expect((await src.registry.active())?.workspaceId).toBe('ws-novel')
    const home=join(src.root,'workspaces',copy,'dsh-home','magua')
    expect(await readFile(join(home,'creative-projects','play.json'),'utf8')).toBe('{"hello":1}')
    expect(await readFile(join(home,'demand-board.json'),'utf8')).toBe('[123]')
    expect(await copySeed({...src,current})).toEqual([['magua.author.lastProject','play']])
    expect(await readFile(src.file,'utf8')).toBe('{}')
  }finally{await src.cleanup()}
})

it('refuses changes while copying, hard links, tampering and partial ACL checks without registration',async()=>{
  const src=await fixture()
  try {
    let version=0
    await expect(takeSnapshot(src,async()=>[['magua.author.lastProject',String(++version)]])).rejects.toThrow()
    expect(await snapshots(src)).toEqual([])
    await takeSnapshot(src,read)
    const id=(await snapshots(src))[0]!.id
    await expect(restoreSnapshot({...src,fence:{...src.fence,verifyWorkspaceFence:()=>({...src.fence.verifyWorkspaceFence('','',[]),coverage:'bounded'})}},id)).rejects.toThrow()
    await appendFile(join(src.vault,'magua-snapshots',src.current.workspaceId,id),'bad')
    await expect(restoreSnapshot(src,id)).rejects.toThrow()
    await expect(verifySnapshot(src,'../'+id)).rejects.toThrow()
    await link(src.file,src.file+'.json')
    await expect(takeSnapshot(src,read)).rejects.toThrow()
    expect(await src.registry.load()).toHaveLength(4)
  }finally{await src.cleanup()}
})

it('moves a renamed transfer to a separate registry, without replacing files, credentials or the original',async()=>{
  const src=await fixture(), dest=await fixture()
  const folder=await mkdtemp(join(tmpdir(),'magua-move-'))
  try {
    const file=join(folder,'sample.mgs'), renamed=join(folder,'新机.mgs')
    await takeSnapshot(src,read)
    const id=(await snapshots(src))[0]!.id
    await expect(exportSnapshot(src,id,join(src.root,'nested.mgs'))).rejects.toThrow()
    await exportSnapshot(src,id,file)
    await expect(exportSnapshot(src,id,file)).rejects.toMatchObject({code:'EEXIST'})
    expect((await readFile(file)).includes('excluded')).toBe(false)
    await rename(file,renamed)
    const novel=(await dest.registry.load()).find(m=>m.modeId==='novel')!
    await expect(importSnapshot({...dest,current:novel},renamed)).rejects.toThrow('Wrong snapshot mode')
    await writeFile(dest.file,'original')
    const copy=await importSnapshot(dest,renamed)
    expect(await readFile(dest.file,'utf8')).toBe('original')
    const saved=await manageCopy(dest,copy,'rename','回看')
    expect(saved.displayName).toBe('回看')
    expect(await copySeed({...dest,current:saved})).toEqual([['magua.author.lastProject','play']])
    await expect(manageCopy({...dest,current:saved},copy,'archive')).rejects.toThrow()
    await expect(manageCopy(dest,dest.current.workspaceId,'archive')).rejects.toThrow()
    await expect(manageCopy({...dest,current:novel},copy,'archive')).rejects.toThrow()
    expect((await manageCopy(dest,copy,'archive')).status).toBe('disabled')
    expect((await manageCopy(dest,copy,'unarchive')).status).toBe('ready')
    await appendFile(renamed,'truncated')
    await expect(importSnapshot(dest,renamed)).rejects.toThrow()
    expect(await dest.registry.load()).toHaveLength(5)
    await writeFile(join(dest.vault,'magua-snapshots',copy,'seed.json'),'[]')
    await expect(copySeed({...dest,current:saved})).rejects.toThrow()
  }finally{
    await src.cleanup()
    await dest.cleanup()
    await rm(folder,{recursive:true,force:true})
  }
})
