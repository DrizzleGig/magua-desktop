// Resolve the exact installed desktop dependencies. In a pnpm workspace the builder
// collector may leave app.asar/node_modules empty. Electron also searches resources/node_modules.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join,resolve,relative} from 'node:path'
import {cpSync,existsSync,readFileSync,realpathSync,mkdirSync} from 'node:fs'
const desktop=fileURLToPath(new URL('../',import.meta.url))
const app=resolve(process.argv[2])
const dsh=join(app,'dsh','node_modules')
const dest=join(app,'unsigned-artifacts','win-unpacked','resources')
const manifest=where=>JSON.parse(readFileSync(join(where,'package.json'),'utf8'))
if(!existsSync(join(dest,'app.asar'))||!existsSync(join(dest,'..','Magua Alpha 2.exe'))||
 manifest(desktop).maguaProduct!=='magua.windows.preview')throw Error('Isolated unpacked alpha required')
const top=new Map()
function install(owner,where,name,range,parents){
 if(!/^(@[\w.-]+\/)?[\w.-]+$/.test(name))throw Error('Unexpected module')
 const search=createRequire(join(owner,'package.json')).resolve.paths(name)
 const linked=search.map(dir=>join(dir,name)).find(path=>existsSync(join(path,'package.json')))
 if(!linked)throw Error('Unresolved: '+name)
 const src=realpathSync(linked),meta=manifest(src)
 const key=name+'@'+meta.version
 if(parents.has(key)||(owner!==desktop&&top.get(name)===meta.version))return
 const target=join(owner!==desktop&&top.has(name)?where:dest,'node_modules',name)
 if(!top.has(name))top.set(name,meta.version)
 const source=range.startsWith('workspace:')?join(dsh,name):src
 if(manifest(source).version!==meta.version)throw Error('Pin mismatch '+name)
 if(existsSync(target)&&manifest(target).version!==meta.version)throw Error('Conflicting pin '+name)
 mkdirSync(target,{recursive:true})
 cpSync(source,target,{recursive:true,filter:p=>!relative(source,p).split(/[\\/]/).some(s=>['node_modules','.git','test','tests','examples'].includes(s)||s.endsWith('.map'))})
 for(const [dep,requested] of Object.entries(meta.dependencies||{}))install(src,target,dep,requested,new Set([...parents,key]))
}
for(const name of Object.keys(manifest(desktop).dependencies))top.set(name,manifest(join(desktop,'node_modules',name)).version)
for(const [name,range] of Object.entries(manifest(desktop).dependencies))install(desktop,dest,name,range,new Set())
console.log('Prepared desktop dependencies',top.size)
