/** Local author snapshots. Only Desktop can access the vault under the shared renderer fence.
 * Copies get separate workspaces, profiles and renderer partitions. Windows applies
 * ACLs to every root. On macOS each Host is restricted to its own workspace.
 * No workspace, profile, script approval or provider configuration comes from an archive.
 */
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, realpath, rename, statfs, unlink, writeFile } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import type { WorkspaceManifest, WorkspaceRegistry } from '@magua/workspace-core'
import { macWorkspaceCommand } from './mac-workspace-command.ts'
import { workspaceRendererStorageRoot } from './renderer-storage.ts'
import { assertRendererStorageRoot, assertWorkspaceDataRootCoverage } from './workspace-data-roots.ts'
import { assertCompleteFenceAudit, type WorkspaceFenceModule } from './workspace-read-fence.ts'

const MB = 1024 ** 2
const maxSize = 2048 * MB
const maxFiles = 40_000
const keyPattern = /^(\d{13})-([a-f0-9]{64})\.mgs$/
const copyPattern = /^copy-[a-f0-9]{16}$/
const roots = ['library', 'tasks', 'author'] as const
const reject = (): never => { throw new Error('Invalid workspace snapshot') }
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'

/** Allowlist the writing surface. Grants, trial tools, credentials and onboarding stay behind. */
function authorData(input: unknown, mode: string): [string, string][] {
  if (!Array.isArray(input) || input.length > 20_000) return reject()
  const data: [string, string][] = []
  const keys = new Set<string>()
  for (const pair of input) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') return reject()
    const [k,v] = pair
    if (keys.has(k)) return reject()
    keys.add(k)
    if (/^magua\.author\.(postReplies|feedback)\./.test(k) || k === 'magua.author.last.' + mode || k.startsWith('magua.author.talk.')
      || ((mode === 'novel' || mode === 'fanfic') &&
        /^magua\.(selectedBook$|author\.(chapter|branch)\.|passage\.v1\.)/.test(k))
      || (mode === 'roleplay' && /^magua\.(character(s|Messages|Groups|GroupMessages)$|roleplay\.(character(Messages|Branches|Groups|GroupMessages)|inputDraft|relationshipNotes)$|author\.(who$|scene\.))/.test(k))
      || (mode === 'creative' && /^magua\.author\.(lastProject$|(projectFor|saves|postReplies|toolRequest|feedback)\.)/.test(k))) {
      data.push([k,v])
    }
  }
  return data.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
}

async function directory(base: string, path: string, create = false) {
  const parts = relative(base, path).split(sep)
  if (parts.includes('..') || resolve(base,...parts) !== resolve(path)) return reject()
  let at = base
  for (const part of ['',...parts]) {
    at = join(at, part)
    if (create && part) await mkdir(at,{mode:0o700}).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw e })
    const stat = await lstat(at)
    if (!stat.isDirectory() || stat.isSymbolicLink() || relative(at,await realpath(at))) return reject()
  }
  return path
}

async function regular(path: string) {
  const stat = await lstat(path)
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || relative(path,await realpath(path))) return reject()
  return stat
}

async function ensureSpace(path: string, size: number) {
  const disk = await statfs(path)
  if (disk.bsize * disk.bavail < size + MB) {
    throw Object.assign(new Error('Not enough free space'), { code:'ENOSPC' })
  }
}

async function outsideRegistry(src: Source, file: string) {
  if (!isAbsolute(file) || !/\.mgs$/i.test(file) || /^[/\\]{2}/.test(file)
    || /[\\/:*?"<>|\x00-\x1f]/.test(basename(file))) return reject()
  const folder = await directory(parse(file).root,dirname(file))
  const blocked = [await realpath(src.root),...(src.protectedRoots ?? [])]
  for (const root of blocked) {
    const rel = relative(root,resolve(file))
    if (!isAbsolute(rel) && !rel.startsWith('..'+sep)) return reject()
  }
  return folder
}

const envelope = (id: string) => Buffer.from('MAGUA/1\n'+id+'\n')
const envelopeSize = envelope('0'.repeat(13)+'-'+'0'.repeat(64)+'.mgs').length

interface Item { file: string; size: number }
interface Snapshot { id: string; at: number; size: number }
interface Source { root: string; current: WorkspaceManifest; vault: string; protectedRoots?: readonly string[] }
interface Recovery extends Source {
  registry: WorkspaceRegistry
  fence: WorkspaceFenceModule | { readonly macAppData: string }
}

/**
 * Require the same canonical registry, vault and workspace used at Host launch.
 * The Host sandbox denies all siblings, including future copies, plus the vault.
 * @param root Active profile registry.
 * @param current Active workspace.
 * @param vault Electron storage for this profile.
 * @param appData Parent of the preview's guest and account directories.
 * @returns A source and the isolation settings required to restore a copy.
 */
export async function macSnapshotSource(root: string, current: WorkspaceManifest, vault: string, appData: string) {
  if (vault !== workspaceRendererStorageRoot(root)) return reject()
  await directory(root,vault)
  if (assertRendererStorageRoot([current],root) !== vault) return reject()
  macWorkspaceCommand(root,current.workspaceId,process.execPath,[],appData)
  const protectedRoots = [join(appData,'Magua Mac 2 Preview'),join(appData,'Magua Mac 2 Preview Accounts')]
  return {root,current,vault,protectedRoots,fence:{macAppData:appData}}
}
const vaultPath = (src: Source, id = src.current.workspaceId) => join(src.vault,'magua-snapshots',id)

function locations(src: Source) {
  return {
    library: src.current.dataRoots.library, tasks: src.current.dataRoots.tasks,
    author: join(src.root,'workspaces',src.current.workspaceId,'dsh-home','magua'),
  }
}

function authorFile(src: Source, file: string) {
  if (file === 'author/demand-board.json') return true
  return src.current.modeId === 'creative' &&
    /^author\/creative-(projects\/[^/]+\.json|skills\/[^/]+\/SKILL\.md|templates\/[^/]+\/(template\.json|SKILL\.md))$/.test(file)
}

function locate(src: Source, file: string) {
  const [bucket,...path] = file.split('/')
  if (!roots.some(k => k === bucket) || !path.length || path.length > 16
    || path.some(p => !p || /[\\:*?"<>|\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))
    || path.some(p=>/^\.(commit\.json|imports|search-corpus\.json|chapters-index\.json)$/i.test(p))
    || (bucket === 'author' ? !authorFile(src,file) : !/\.jsonl?$/.test(file))) return reject()
  return join(locations(src)[bucket as keyof ReturnType<typeof locations>],...path)
}

async function scan(src: Source) {
  assertWorkspaceDataRootCoverage([src.current],src.root)
  const base = join(src.root,'workspaces',src.current.workspaceId)
  const items: (Item & {stamp: string})[] = []
  let total = 0, entries = 0
  async function walk(folder: string, prefix: string) {
    if (prefix.split('/').length > 16) return reject()
    for (const name of (await readdir(folder)).sort()) {
      if (++entries > maxFiles * 2) return reject()
      const path = join(folder,name)
      const file = prefix + '/' + name
      if (prefix === 'author' && name !== 'demand-board.json' &&
          (src.current.modeId !== 'creative' || !['creative-projects','creative-skills','creative-templates'].includes(name))) continue
      const stat = await lstat(path)
      if (stat.isSymbolicLink() || relative(path,await realpath(path))) return reject()
      if (stat.isDirectory()) {
        if (file !== 'library/.imports') await walk(path,file)
        continue
      }
      if (name.endsWith('.tmp') || name.endsWith('.lock')) throw Error('Snapshot changed')
      if (name === '.commit.json') throw Error('Snapshot changed')
      if (name === '.search-corpus.json' || name === '.chapters-index.json') continue
      if (!stat.isFile() || stat.nlink !== 1 || locate(src,file) !== path) return reject()
      total += stat.size
      if (total > maxSize || items.length >= maxFiles) throw Error('Snapshot limit')
      items.push({file,size:stat.size,stamp:[stat.dev,stat.ino,stat.mtimeMs,stat.ctimeMs].join('/')})
    }
  }
  for (const key of roots) {
    const path = locations(src)[key]
    try { await directory(base,path) } catch (e) { if (missing(e)) continue; throw e }
    await walk(path,key)
  }
  return items
}

async function readBytes(input: FileHandle, count: number) {
  const bytes = Buffer.allocUnsafe(count)
  let i = 0
  while (i < count) {
    const {bytesRead} = await input.read(bytes,i,count-i,null)
    if (!bytesRead) return reject()
    i += bytesRead
  }
  return bytes
}

async function streamFile(input: FileHandle, count: number, record: (bytes: Buffer)=>Promise<void>) {
  for (let left = count; left > 0; left -= MB) await record(await readBytes(input,Math.min(MB,left)))
}

export async function snapshots(src: Source): Promise<Snapshot[]> {
  const dir = await directory(src.vault,vaultPath(src),true)
  const list = []
  for (const id of (await readdir(dir)).filter(k=>keyPattern.test(k)).sort().reverse()) {
    // A bad directory entry cannot prevent listing or saving other snapshots.
    const stat = await regular(join(dir,id)).catch(()=>undefined)
    if (!stat) continue
    list.push({id,at:Number(id.slice(0,13)),size:stat.size})
  }
  return list
}

/** A single sealed file avoids multiplying large libraries in the Windows startup ACL walk. */
export async function takeSnapshot(src: Source, read: ()=>Promise<unknown>) {
  const list = await snapshots(src)
  const dir = vaultPath(src)
  const items = await scan(src)
  const data = authorData(await read(),src.current.modeId)
  const at = Math.max(Date.now(),(list[0]?.at ?? 0)+1)
  const header = Buffer.from(JSON.stringify({v:1,at,id:src.current.workspaceId,mode:src.current.modeId,
    files:items.map(({file,size})=>({file,size})),data}))
  if (header.length > 64 * MB) throw Error('Snapshot limit')
  await ensureSpace(dir,items.reduce((n,item)=>n+item.size,header.length+4))
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32LE(header.length)
  const tmp = join(dir,randomUUID()+'.partial')
  const hash = createHash('sha256')
  const out = await open(tmp,'wx',0o600)
  const record = async (bytes: Buffer) => { hash.update(bytes); await out.writeFile(bytes) }
  try {
    try {
      await record(prefix)
      await record(header)
      for (const item of items) {
        const path = locate(src,item.file)
        const handle = await open(path,'r')
        try {
          const stat = await handle.stat()
          if (stat.ino !== (await regular(path)).ino || stat.size !== item.size ||
            item.stamp !== [stat.dev,stat.ino,stat.mtimeMs,stat.ctimeMs].join('/')) throw Error('Snapshot changed')
          await streamFile(handle,item.size,record)
        } finally { await handle.close() }
      }
      await out.sync()
    } finally { await out.close() }
    if (JSON.stringify(items) !== JSON.stringify(await scan(src)) ||
        JSON.stringify(data) !== JSON.stringify(authorData(await read(),src.current.modeId))) throw Error('Snapshot changed')
    const id = String(at)+'-'+hash.digest('hex')+'.mgs'
    await inspect(src,tmp,id)
    await rename(tmp,join(dir,id))
  } catch (e) {
    await unlink(tmp).catch(()=>undefined)
    throw e
  }
  // Never rotate out a good fallback to make room for an unreadable file.
  if (list.length >= 5) {
    let kept = 0
    for (const old of list) {
      try {
        if (kept < 4) { await verifySnapshot(src,old.id); kept++; continue }
        const path = join(dir,old.id)
        await regular(path)
        await unlink(path)
      } catch { /* A failed rotation must not turn a verified save into a failure. */ }
    }
  }
}

/** Check the complete stream before allocating a copy, then hash again while extracting. */
async function inspect(src: Source, path: string, id: string, target?: Source, portable = false) {
  const match = keyPattern.exec(id)
  const stat = await regular(path)
  const archiveSize = stat.size - (portable ? envelopeSize : 0)
  if (!match || archiveSize < 4 || archiveSize > maxSize + 64*MB + 4) return reject()
  const input = await open(path,'r')
  const hash = createHash('sha256')
  try {
    const opened = await input.stat()
    if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size) return reject()
    if (portable && !(await readBytes(input,envelopeSize)).equals(envelope(id))) return reject()
    const prefix = await readBytes(input,4)
    const length = prefix.readUInt32LE()
    if (length > 64*MB || length+4 > archiveSize) return reject()
    const body = await readBytes(input,length)
    hash.update(prefix).update(body)
    const h = JSON.parse(body.toString()) as {v:number;at:number;id:string;mode:string;files:Item[];data:unknown}
    if (portable && h.mode !== src.current.modeId) throw Error('Wrong snapshot mode')
    const validOwner = portable ? (h.id === 'ws-'+h.mode || (typeof h.id === 'string' && copyPattern.test(h.id))) : h.id === src.current.workspaceId
    if (h.v !== 1 || !validOwner || h.mode !== src.current.modeId ||
        h.at !== Number(match[1]) || !Array.isArray(h.files) || h.files.length > maxFiles) return reject()
    const data = authorData(h.data,h.mode)
    if (portable && (!Array.isArray(h.data) || h.data.length !== data.length)) return reject()
    let total = 0
    const seen = new Set<string>()
    for (const {file,size} of h.files) {
      if (typeof file !== 'string' || seen.has(file.toLowerCase()) || !Number.isSafeInteger(size) || size < 0) return reject()
      seen.add(file.toLowerCase())
      total += size
      if (total > maxSize) return reject()
      const dest = locate(target ?? src,file)
      if (target) await directory(join(target.root,'workspaces',target.current.workspaceId),dirname(dest),true)
      const output = target ? await open(dest,'wx',0o600) : undefined
      try {
        await streamFile(input,size,async bytes=>{ hash.update(bytes); await output?.writeFile(bytes) })
        await output?.sync()
      } finally { await output?.close() }
    }
    if (total+length+4 !== archiveSize || hash.digest('hex') !== match[2] ||
        (await input.stat()).size !== stat.size) return reject()
    return data
  } finally { await input.close() }
}

export async function verifySnapshot(src: Source, id: string) {
  if (!keyPattern.test(id)) return reject()
  const dir = await directory(src.vault,vaultPath(src))
  await inspect(src,join(dir,id),id)
}

/** The digest travels inside the file so it can be renamed. It detects accidental
 * damage, not authorship. Export never replaces an existing file. */
export async function exportSnapshot(src: Source, id: string, file: string) {
  const folder = await outsideRegistry(src,file)
  await verifySnapshot(src,id)
  const path = join(vaultPath(src),id)
  const stat = await regular(path)
  await ensureSpace(folder,stat.size+envelopeSize)
  const input = await open(path,'r')
  try {
    const out = await open(file,'wx',0o600)
    const created = await out.stat()
    try {
      try {
        const hash = createHash('sha256')
        // An incomplete write cannot look like a valid transfer, even on removable drives.
        await out.writeFile(Buffer.alloc(envelopeSize))
        await streamFile(input,stat.size,async bytes=>{hash.update(bytes);await out.writeFile(bytes)})
        if (id.slice(14,-4) !== hash.digest('hex')) throw Error('Snapshot changed')
        await out.sync()
        if ((await out.write(envelope(id),0,envelopeSize,0)).bytesWritten !== envelopeSize) return reject()
        await out.sync()
      } finally { await out.close() }
      await inspect(src,file,id,undefined,true)
    } catch (e) {
      const disk = await regular(file).catch(()=>undefined)
      if (disk?.ino === created.ino && disk.dev === created.dev) await unlink(file).catch(()=>undefined)
      throw e
    }
  } finally { await input.close() }
}

export async function importSnapshot(src: Recovery, file: string) {
  await outsideRegistry(src,file)
  await regular(file)
  const input = await open(file,'r')
  let id: string
  try {
    const marker = await readBytes(input,envelopeSize)
    id = marker.toString('utf8').slice(8,-1)
    if (!keyPattern.test(id) || !marker.equals(envelope(id))) return reject()
  } finally { await input.close() }
  await inspect(src,file,id,undefined,true)
  return materialize(src,id,file,true)
}

export async function manageCopy(src: Source & { registry: WorkspaceRegistry }, id: string,
  action: 'rename'|'archive'|'unarchive', input?: unknown) {
  if (!copyPattern.test(id) || id === src.current.workspaceId) return reject()
  const spaces = await src.registry.load()
  const copy = spaces.find(m=>m.workspaceId === id && m.modeId === src.current.modeId)
  if (!copy || !['preparing','ready','disabled'].includes(copy.status)) return reject()
  if (action === 'rename') {
    const name = typeof input === 'string' ? input.trim() : ''
    if (!name || name.length > 48 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name)) return reject()
    return src.registry.save({...copy,displayName:name})
  }
  if ((copy.status === 'disabled') !== (action === 'unarchive')) return reject()
  return src.registry.save({...copy,status:action === 'archive' ? 'disabled' : 'ready'})
}

export async function restoreSnapshot(src: Recovery, id: string) {
  await verifySnapshot(src,id)
  return materialize(src,id,join(vaultPath(src),id),false)
}

async function materialize(src: Recovery, id: string, file: string, portable: boolean) {
  await ensureSpace(src.root,(await regular(file)).size)
  const workspaceId = 'copy-'+randomUUID().replaceAll('-','').slice(0,16)
  const parent = await directory(src.root,join(src.root,'workspaces'))
  const base = join(parent,workspaceId)
  const current: WorkspaceManifest = {
    ...src.current,workspaceId,displayName:src.current.modeId+' · '+new Date(Number(id.slice(0,13))).toISOString()+' · '+workspaceId.slice(-4),
    status:'preparing',createdAt:new Date().toISOString(),runtime:{...src.current.runtime,homeRef:'home_'+workspaceId},
    dataRoots:{library:join(base,'library'),tasks:join(base,'tasks'),backups:join(base,'backups')},
  }
  const existing = await src.registry.load()
  await mkdir(base,{mode:0o700})
  assertWorkspaceDataRootCoverage([...existing,current],src.root)
  await directory(parent,base)
  const fence = src.fence
  let check: () => void
  if ('macAppData' in fence) {
    // Resolve the existing and new roots before writing, then again before registration.
    await macSnapshotSource(src.root,src.current,src.vault,fence.macAppData)
    check = () => {
      macWorkspaceCommand(src.root,workspaceId,process.execPath,[],fence.macAppData)
    }
  } else {
    const sid = fence.workspaceFenceSid(await realpath(base))
    const deny = await Promise.all(existing.map(async m=>fence.workspaceFenceSid(await realpath(join(parent,m.workspaceId)))))
    if (deny.includes(sid)) return reject()
    fence.applyWorkspaceFence(base,deny,sid)
    check = () => assertCompleteFenceAudit(fence.verifyWorkspaceFence(base,sid,deny,{repair:false,maxObjects:100_000,deadlineMs:20_000}),base)
  }
  check()
  const target = {...src,current}
  const data = await inspect(src,file,id,target,portable)
  check()
  const path = await directory(src.vault,vaultPath(target),true)
  const serialized = JSON.stringify(data)
  await writeFile(join(path,'seed.json'),serialized,{flag:'wx',flush:true,mode:0o600})
  await writeFile(join(path,'seed.sha256'),createHash('sha256').update(serialized).digest('hex'),{flag:'wx',flush:true,mode:0o600})
  // Only register a complete, validated copy. Its Host starts after a full restart.
  check()
  await src.registry.save(current)
  return workspaceId
}

export async function copySeed(src: Source) {
  if (!copyPattern.test(src.current.workspaceId)) return undefined
  const path = join(await directory(src.vault,vaultPath(src)),'seed.json')
  if ((await regular(path)).size > 64*MB) return reject()
  const file = await open(path,'r')
  try {
    const payload = await file.readFile('utf8')
    const seal = join(dirname(path),'seed.sha256')
    // Copies made before transfer support have no companion checksum.
    const digest = await regular(seal).catch(e=>{if (!missing(e)) throw e})
    if (digest) {
      if (digest.size !== 64) return reject()
      const checksum = await open(seal,'r')
      try {
        if (await checksum.readFile('utf8') !== createHash('sha256').update(payload).digest('hex')) return reject()
      } finally { await checksum.close() }
    }
    return authorData(JSON.parse(payload),src.current.modeId)
  }
  finally { await file.close() }
}
