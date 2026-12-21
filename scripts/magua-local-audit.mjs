/** Read-only Windows development tree check. No dependency on pnpm, the source tree or a network.
 * Run with Electron as Node: electron.exe magua-local-audit.mjs <development-directory>.
 * This is a consistency check, not publisher authentication.
 */
import fs from 'node:fs'
import p from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

function assert(ok, item) {
  if (!ok) throw new Error('Development tree mismatch: ' + item)
}
function local(root, name) {
  assert(typeof name === 'string' && !p.isAbsolute(name),name)
  const target = fs.realpathSync.native(p.join(root,name))
  const rel = p.relative(root,target)
  assert(!rel.startsWith('..'+p.sep) && rel !== '..' && !p.isAbsolute(rel),name)
  return target
}
const desktop = 'apps/desktop'
const project = desktop+'/.desktop-build/development/project'
const runtime = project+'/desktop-runtime.json'
const electron = desktop+'/node_modules/electron/dist/electron.exe'
const critical = [runtime,electron,'apps/cli/package.json','apps/desktop-host/package.json','apps/desktop-host/lib/index.js',
  desktop+'/package.json',desktop+'/lib/main.js',desktop+'/lib/preload-app.cjs','packages/magua/ui/lib/client.js',
  ...['novel-host','novel-core','api-novel','workspace-core'].map(k=>'packages/magua/'+k+'/lib/index.js')]

export function fingerprint(root,links) {
  return {
    entries:[...critical,...fs.readdirSync(local(root,'packages/sandbox/sandbox-windows-acl/lib'))
      .filter(n=>n.endsWith('.js')).sort().map(n=>'packages/sandbox/sandbox-windows-acl/lib/'+n)].map(name=>[name,createHash('sha256').update(fs.readFileSync(local(root,name))).digest('hex')]),
    junctions:links.map(([file,target])=>[p.relative(root,file),p.relative(root,target)]),
  }
}

export function audit(dir) {
  const root = fs.realpathSync.native(dir)
  const json = rel=>JSON.parse(fs.readFileSync(local(root,rel),'utf8').replace(/^\uFEFF/,''))
  const report = json('local-inventory.json')
  const index = json('local-checks.json')
  const app = json(desktop+'/package.json')
  const engine = json(runtime)
  assert(report.omitted.length===0 && index.junctions.length===report.links,'missing links')
  for (const [file,target] of index.junctions) {
    assert(fs.lstatSync(p.join(root,file)).isSymbolicLink() && local(root,file)===local(root,target),file)
  }
  assert(JSON.stringify(fingerprint(root,[]).entries)===JSON.stringify(index.entries),'critical files')
  if (report.lean) {
    for (const file of ['LICENSE','THIRD_PARTY_NOTICES.md','licenses/quickjs-wasi/LICENSE']) assert(fs.statSync(local(root,file)).size > 0,file)
    assert(app.maguaProduct==='magua.windows.preview','product identity')
  }
  const pin = app.maguaRuntimeVersion
  assert(pin===engine.release.version && pin===json('apps/cli/package.json').version &&
    pin===json('apps/desktop-host/package.json').version,'runtime pin')
  assert(engine.sharedPackages.length===report.shared && engine.sharedPackages.some(x=>x.name===app.name&&x.version===app.version),'product version')
  for (const entry of engine.sharedPackages) {
    const pkg = json(p.join(project,entry.path,'package.json'))
    const alias = entry.name==='@openai/codex-win32-x64' && pkg.name==='@openai/codex'
    assert(pkg.version===entry.version && (alias||pkg.name===entry.name),entry.name)
  }
  for (const owner of ['packages/web/web','packages/magua/api-novel']) {
    const schema = createRequire(local(root,owner+'/lib/typert.host.js'))
    local(root,p.relative(root,schema.resolve('zod')))
  }
  const require = createRequire(local(root,'packages/boot/app-boot/lib/index.js'))
  const loader = createRequire(createRequire(require.resolve('node-addon-require-builtin')).resolve('node-addon-native-custom-loader'))
  local(root,p.relative(root,loader.resolve('node-addon-require-builtin-win32-x64-msvc')))
  return {product:app.version,runtime:pin,node:process.version,lock:report.lock,shared:report.shared,
    links:index.junctions.length,critical:index.entries.length,omitted:report.omitted.length,packages:report.packages.length,
    licensesToReview:report.packages.filter(row=>row.endsWith('\treview')).length,notices:report.notices.length}
}
if (process.argv[1] && p.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (process.argv.length!==3) throw new Error('Expected one development directory')
  console.log(JSON.stringify(audit(process.argv[2]),null,2))
}
