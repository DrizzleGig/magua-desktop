/** Follow installed runtime dependencies only. This never invokes an installer or lifecycle scripts.
 * Resolve from the package owning an import, including pnpm peer sets and optional host bindings.
 */
import fs from 'node:fs'
import p from 'node:path'

export function desktopClosure(root, deps, dest, resolved) {
  const project = 'apps/desktop/.desktop-build/development/project'
  const engine = JSON.parse(fs.readFileSync(p.join(root,project,'desktop-runtime.json')))
  const packages = new Map()
  const aliases = new Map()
  const unresolved = new Set()
  const modules = p.join(deps,'.pnpm','node_modules')
  const find = (parent,id) => {
    for(let dir=parent;dir!==p.dirname(dir);dir=p.dirname(dir)){
      if(p.basename(dir)==='node_modules')continue
      const part=p.join(dir,'node_modules',id)
      if(fs.existsSync(p.join(part,'package.json')))return part
      if(dir===root||dir===p.dirname(deps))break
    }
    for(const dir of [modules,p.join(root,project,'node_modules'),deps]){
      const part=p.join(dir,id)
      if(fs.existsSync(p.join(part,'package.json')))return part
    }
  }
  const add = (src,via) => {
    const real=fs.realpathSync.native(src)
    const target=resolved(real)
    if(via&&via!==target){
      if(aliases.has(via)&&aliases.get(via)!==target)throw Error('Conflicting package link '+via)
      aliases.set(via,target)
    }
    if(packages.has(target))return
    const source=target.startsWith(p.join(dest,'node_modules')+p.sep)?real:p.join(root,p.relative(dest,target))
    const meta=JSON.parse(fs.readFileSync(p.join(source,'package.json'),'utf8').replace(/^\uFEFF/,''))
    packages.set(target,{source,name:meta.name})
    const direct=meta.dependencies??{}
    const ids=new Set([...Object.keys(direct),...Object.keys(meta.peerDependencies??{}),...Object.keys(meta.optionalDependencies??{})])
    if(source===p.join(root,'apps/desktop'))ids.add('electron').add('pnpm')
    for(const id of ids){
      if(id.startsWith('@types/'))continue
      const slot=find(source,id)
      if(!slot){
        if(id in direct&&!(id in (meta.optionalDependencies??{})))unresolved.add(meta.name+' -> '+id)
        continue
      }
      const exposed=p.join(target,'node_modules',id)
      // pnpm siblings and hoisted optional bindings remain at their native resolution depth.
      const via=slot.startsWith(p.join(deps,'.pnpm')+p.sep)?resolved(slot):exposed
      add(slot,via)
    }
  }
  for (const item of ['apps/desktop','apps/desktop-host','apps/cli','apps/web',project])add(p.join(root,item))
  // Generated Typert host schemas resolve zod from the monorepo root.
  // Without this alias the registry withdraws all settings and novel RPCs.
  add(p.join(deps,'zod'),p.join(dest,'node_modules/zod'))
  const sharedRoot=p.join(root,project,'node_modules')
  for(const {name} of engine.sharedPackages){
    if(name.startsWith('@magua/')||['@deepseek-ai/dsh-client-web','@deepseek-ai/dsh-sandbox-windows-acl',
      '@deepseek-ai/dsh-desktop','@deepseek-ai/dsh-magua-market','@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app',
      'node-addon-require-builtin-win32-x64-msvc'].includes(name))add(p.join(sharedRoot,name))
  }
  if(unresolved.size)throw new Error('Missing installed packages: '+[...unresolved].slice(0,10).join(', '))
  const shared=engine.sharedPackages.filter(entry=>{
    const part=p.join(root,project,entry.path)
    if(!fs.existsSync(part))return false
    const target=resolved(fs.realpathSync.native(part))
    if(!packages.has(target))return false
    aliases.set(p.join(dest,project,entry.path),target)
    return true
  })
  // Some optional native bindings are selected indirectly by an addon loader.
  for(const [target] of packages){
    const parts=p.relative(p.join(dest,'node_modules/.pnpm'),target).split(p.sep)
    if(parts[1]!=='node_modules')continue
    const id=parts.slice(2).join(p.sep)
    const common=p.join(modules,id)
    if(fs.existsSync(common)&&resolved(fs.realpathSync.native(common))===target)aliases.set(resolved(common),target)
  }
  return {packages,aliases,shared}
}
