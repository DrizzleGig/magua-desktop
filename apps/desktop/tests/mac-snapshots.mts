// Synthetic desktop recovery. Run with node --import tsx on either host.
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,realpath,writeFile,readFile,appendFile,stat,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {bootstrapWorkspaces} from '../src/workspace-bootstrap.ts'
import {copySeed,exportSnapshot,importSnapshot,macSnapshotSource,restoreSnapshot,snapshots,takeSnapshot,verifySnapshot} from '../src/workspace-snapshots.ts'
import {NovelLibrary} from '../../../packages/magua/novel-core/src/store.ts'

const base=await realpath(await mkdtemp(join(tmpdir(),'Mac 中文书稿 ')))
const root=join(base,'Magua Mac 2 Preview','registry')
const vault=join(root,'renderer-storage')
const account=join(base,'Magua Mac 2 Preview Accounts','other','registry')
const options={root,profileId:'guest',create:true,requireIsolation:true}
await mkdir(vault,{recursive:true})
await mkdir(account,{recursive:true})
const {registry,active}=await bootstrapWorkspaces(options)
assert.equal(active.modeId,'novel')
const src={...await macSnapshotSource(root,active,vault,base),registry}
const library=await NovelLibrary.open(active.dataRoots.library)
const book=await library.createBook({title:'江上的雾'})
const chapter=await library.createChapter(book.id,{title:'归舟'})
const write=async(content,baseRevision)=>library.writeChapter(book.id,chapter.id,{content,baseRevision,source:'author'})
await write('渡口有一盏灯。',chapter.revision)
const data=async()=>[['magua.selectedBook',book.id],['magua.provider','must-stay-local'],['magua.author.last.novel','归舟']]
await takeSnapshot(src,data)
const [{id}]=await snapshots(src)
await verifySnapshot(src,id)
const snap=join(vault,'magua-snapshots',active.workspaceId,id)
assert(!(await readFile(snap)).includes('must-stay-local'))
if(process.platform==='darwin')assert.equal((await stat(snap)).mode & 0o077,0)
await write('新稿不能覆盖。',(await library.readChapter(book.id,chapter.id)).revision)
const copy=await restoreSnapshot(src,id)
assert.equal((await registry.active()).workspaceId,active.workspaceId)
const saved=await bootstrapWorkspaces({...options,create:false,activeId:copy})
assert.equal(saved.active.workspaceId,copy)
const recovered=await NovelLibrary.open(saved.active.dataRoots.library)
assert.equal((await recovered.readChapter(book.id,chapter.id)).content,'渡口有一盏灯。')
assert.equal((await library.readChapter(book.id,chapter.id)).content,'新稿不能覆盖。')
assert.deepEqual(await copySeed(await macSnapshotSource(root,saved.active,vault,base)),[['magua.author.last.novel','归舟'],['magua.selectedBook',book.id]])
console.log('MAC_WORKSPACE_RESTORE_REOPEN_ORIGINAL_PRESERVED')
const file=join(base,'异机导出.mgs')
await exportSnapshot(src,id,file)
await assert.rejects(exportSnapshot(src,id,file),{code:'EEXIST'})
await assert.rejects(exportSnapshot(src,id,join(account,'跨账号.mgs')))
await assert.rejects(macSnapshotSource(root,active,account,base))
await assert.rejects(macSnapshotSource(root,active,vault,account))
const accountVault=join(account,'renderer-storage')
await mkdir(accountVault)
const target=await bootstrapWorkspaces({...options,root:account,profileId:'second'})
const dest={...await macSnapshotSource(account,target.active,accountVault,base),registry:target.registry}
await assert.rejects(exportSnapshot(dest,id,join(root,'跨区.mgs')))
const imported=await importSnapshot(dest,file)
const moved=(await target.registry.load()).find(m=>m.workspaceId===imported)
const transfer=await NovelLibrary.open(moved.dataRoots.library)
assert.equal((await transfer.readChapter(book.id,chapter.id)).content,'渡口有一盏灯。')
await appendFile(file,'tampered')
await assert.rejects(importSnapshot(dest,file))
assert.equal((await target.registry.load()).length,5)
const redirect=join(accountVault,'magua-snapshots','ws-novel')
await symlink(vault,redirect,process.platform==='win32'?'junction':'dir')
await assert.rejects(takeSnapshot(dest,data))
assert.equal((await library.readChapter(book.id,chapter.id)).content,'新稿不能覆盖。')
console.log('MAC_TRANSFER_COPY_ONLY_BAD_PATHS_TAMPERING_REJECTED')
