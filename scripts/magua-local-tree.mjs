/** Windows only. Materialize an existing offline development build in a new directory.
 * Usage from the build root: node scripts/magua-local-tree.mjs <empty-new-path> <pnpm-node_modules> [--lean]
 * No installation, installer, repository edits or changes to the source dependency links. */
import { desktopClosure } from './magua-runtime-set.mjs'
import { audit, fingerprint } from './magua-local-audit.mjs'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import p from 'node:path'
import { createHash } from 'node:crypto'

const lean = process.argv[4] === '--lean'
if (process.platform !== 'win32' || process.argv.length !== (lean?5:4)) throw new Error('Expected Windows, new directory and dependency root')
const from = fs.realpathSync('.')
const deps = fs.realpathSync(process.argv[3])
const dest = p.resolve(process.argv[2])
const inside = (parent,child) => {
  const rel = p.relative(parent,child)
  return !rel.startsWith('..' + p.sep) && rel !== '..' && !p.isAbsolute(rel)
}
const source = p.join(from,'apps/desktop/.desktop-build/development/project/desktop-runtime.json')
if (!fs.existsSync(source) || !fs.existsSync(p.join(deps,'.pnpm')) || fs.existsSync(dest)
  || inside(from,dest) || inside(deps,dest) || fs.realpathSync(p.dirname(dest)) !== p.dirname(dest)) throw new Error('Check isolated build, dependencies and new destination')
const resolved = (target) => {
  if (inside(deps,target)) return p.join(dest,'node_modules',p.relative(deps,target))
  if (inside(from,target)) return p.join(dest,p.relative(from,target))
  for (const key of ['vendor','packages','apps','native','benchmarks','website','python']) {
    const root = p.join(p.dirname(deps),key)
    if (inside(root,target)) return p.join(dest,key,p.relative(root,target))
  }
  throw new Error('Unexpected external source ' + target)
}
const plan = lean ? desktopClosure(from,deps,dest,resolved) : undefined
const links = []
const omitted = []
const inventory = new Set()
const sources = new Set()
const waiting = new Set()
const external = p.join(deps,'.pnpm')
let files = 0
let size = 0
const excluded = new Set(['.git','.cache','.turbo','.vite','.vite-temp','.bin','tests','__tests__','coverage','downloads','targets','packaging-runs','installer','publishing','native-tests','__snapshots__','benchmarks'])
function copy(a,b,vendor=false) {
  const stat = fs.lstatSync(a)
  if (stat.isSymbolicLink()) {
    if (!fs.existsSync(a)) { omitted.push(p.relative(dest,b)); return }
    const real = fs.realpathSync(a)
    const target = resolved(real)
    if (fs.statSync(real).isFile()) { copy(real,b,true); return }
    if (inside(external,real)) {
      const part = p.relative(external,real).split(p.sep)[0]
      if (!part || part === 'node_modules') throw new Error('Unresolved package ' + real)
      waiting.add(part)
    } else if (inside(deps,real)) {
      copy(real,b,true)
      return
    }
    links.push([b,target])
    return
  }
  if (stat.isDirectory()) {
    fs.mkdirSync(b,{recursive:true})
    for (const name of fs.readdirSync(a)) {
      if (lean && (name === 'node_modules' || name === '.desktop-build' || name.endsWith('.map') ||
        (!vendor && ['lab','docs','examples','fixtures','__fixtures__'].includes(name)) ||
        (vendor && ['test','tests','__tests__','coverage'].includes(name))))continue
      if(lean && name.endsWith('.pak') && p.basename(a)==='locales' && !/^(en-US|zh-CN|zh-TW)\.pak$/.test(name))continue
      if (name === '.pnpm' || name === '.bin' || name === '.git' || name === '.env' || name.startsWith('.env.')) continue
      if (!vendor && (excluded.has(name) || name.endsWith('.tsbuildinfo') || name.endsWith('.map')
        || (name === 'src' && fs.existsSync(p.join(a,'lib'))))) continue
      copy(p.join(a,name),p.join(b,name),vendor)
    }
  } else if (stat.isFile()) {
    fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL)
    files++
    size += stat.size
    if (p.basename(a) === 'package.json') {
      const pkg = JSON.parse(fs.readFileSync(a,'utf8').replace(/^\uFEFF/,''))
      if (pkg.name && pkg.version) inventory.add([pkg.name,pkg.version,typeof pkg.license === 'string'?pkg.license:'review'].join('\t'))
    }
    if (vendor && /^(license|copying|notice)([.-].*)?$/i.test(p.basename(a))) sources.add(p.relative(dest,b))
  }
}
fs.mkdirSync(dest)
if(plan){
  for(const [target,{source}] of plan.packages){
    const vendor=inside(external,source)
    if(vendor)waiting.add(p.relative(external,source).split(p.sep)[0])
    copy(source,target,vendor)
  }
  for(const rel of ['package.json','LICENSE','THIRD_PARTY_NOTICES.md','.dsh-build','packages/magua/widget/src']){
    const to=p.join(dest,rel)
    if(!fs.existsSync(to))copy(p.join(from,rel),to)
  }
  // The browser worker embeds this dependency, so the runtime resolver never visits it.
  const embedded=p.join(from,'packages/magua/ui/node_modules/quickjs-wasi')
  const notice=p.join(dest,'licenses/quickjs-wasi')
  fs.mkdirSync(notice,{recursive:true})
  copy(p.join(embedded,'LICENSE'),p.join(notice,'LICENSE'),true)
  const meta=JSON.parse(fs.readFileSync(p.join(embedded,'package.json'),'utf8'))
  inventory.add([meta.name,meta.version,meta.license].join('\t'))
  for(const [file,target] of plan.aliases)if(file!==target)links.push([file,target])
}else{
for (const rel of ['package.json','packages','vendor','apps/desktop','apps/desktop-host','apps/cli','apps/web','native/system','packages/magua/widget/src','apps/desktop-publisher','apps/plugin-market-generator','benchmarks','python/sdk-runtime','website','node_modules','.dsh-build']) {
  copy(p.join(from,rel),p.join(dest,rel))
}
// Preserve pnpm's shared lookup for optional native bindings loaded by helper packages.
copy(p.join(external,'node_modules'),p.join(dest,'node_modules/.pnpm/node_modules'),true)
for (const pkg of waiting) copy(p.join(external,pkg),p.join(dest,'node_modules/.pnpm',pkg),true)
}
for (const [to,target] of links) {
  if(lean)fs.mkdirSync(p.dirname(to),{recursive:true})
  if (!inside(dest,target)) throw new Error(target)
  if (!fs.existsSync(target)) { omitted.push(p.relative(dest,to)); continue }
  fs.symlinkSync(target,to,'junction')
}
for (const [to] of links) if (fs.existsSync(to) && !inside(dest,fs.realpathSync(to))) throw new Error('Outside destination ' + to)
for (const app of ['apps/desktop','apps/desktop-host','apps/desktop/.desktop-build/development/project']) {
  const manifest = JSON.parse(fs.readFileSync(p.join(dest,app,'package.json'),'utf8'))
  for (const id of Object.keys(manifest.dependencies ?? {})) {
    if (!fs.existsSync(p.join(dest,app,'node_modules',id,'package.json'))) throw new Error('Missing dependency ' + app + ' ' + id)
  }
}
const requireBoot = createRequire(p.join(dest,'packages/boot/app-boot/lib/index.js'))
const fromAddon = createRequire(requireBoot.resolve('node-addon-require-builtin'))
const fromLoader = createRequire(fromAddon.resolve('node-addon-native-custom-loader'))
const nativeBinding = fs.realpathSync(fromLoader.resolve('node-addon-require-builtin-win32-x64-msvc'))
if (!inside(dest,nativeBinding)) throw new Error('Expected local Windows native modules')
const runtime = JSON.parse(fs.readFileSync(source,'utf8'))
const desktop = JSON.parse(fs.readFileSync('apps/desktop/package.json','utf8'))
if (desktop.maguaRuntimeVersion !== runtime.release.version) throw new Error('Engine metadata mismatch')
if(plan)runtime.sharedPackages=plan.shared
const corrected = []
for (const entry of runtime.sharedPackages) {
  const pkg = JSON.parse(fs.readFileSync(p.join(dest,'apps/desktop/.desktop-build/development/project',entry.path,'package.json'),'utf8'))
  if (entry.name === desktop.name && entry.version === desktop.maguaRuntimeVersion && pkg.version === desktop.version) {
    corrected.push({name:entry.name,from:entry.version,to:desktop.version})
    entry.version = desktop.version
  }
  const alias = entry.name === '@openai/codex-win32-x64' && pkg.name === '@openai/codex'
  if (pkg.version !== entry.version || (!alias && pkg.name !== entry.name)) throw new Error('Runtime mismatch ' + entry.name)
}
fs.writeFileSync(p.join(dest,'apps/desktop/.desktop-build/development/project/desktop-runtime.json'),JSON.stringify(runtime,null,2)+'\n')
if (omitted.length) throw new Error('Unresolved local links: ' + omitted.slice(0,8).join(', '))
fs.writeFileSync(p.join(dest,'local-checks.json'),JSON.stringify(fingerprint(dest,links)))
const report = { lean, corrected, files, size, dependencyFolders:waiting.size, links:links.length, omitted, shared:runtime.sharedPackages.length,
  lock:createHash('sha256').update(fs.readFileSync('pnpm-lock.yaml')).digest('hex'), packages:[...inventory].sort(), notices:[...sources].sort() }
fs.writeFileSync(p.join(dest,'local-inventory.json'),JSON.stringify(report,null,2))
if(lean)audit(dest)
console.log(JSON.stringify({...report,packages:inventory.size,notices:sources.size}))
