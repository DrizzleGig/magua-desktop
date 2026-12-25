import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
const root=resolve(here,'../..')
const require=createRequire(import.meta.url)
const esbuild=require(require.resolve('esbuild',{paths:[here,join(root,'node_modules/.pnpm/esbuild@0.28.2')]}))
const alias={}
for(const dir of ['llm/llm','core/session','util/brand','util/crypto','util/values','util/error']){
 const src=join(root,'packages',dir)
 const {name,version}=JSON.parse(readFileSync(join(src,'package.json'),'utf8'))
 if(version!=='0.3.0-rc.4')throw Error('Unexpected DSH component version')
 alias[name]=join(src,'src')
}
const [kind,destination]=process.argv.slice(2)
if(!['private','public','apple','browser'].includes(kind)||!destination)throw Error('Choose a target and an empty destination')
const endpoint=process.env.MAGUA_ACCOUNT_API||''
if(endpoint&&(!['browser','public'].includes(kind)||endpoint!=='https://sync.maguanovel.com/account/v1'))throw Error('Unsupported account origin')
const out=resolve(destination)
if(existsSync(out))throw Error('Destination must be new')
mkdirSync(out,{recursive:true})
esbuild.buildSync({entryPoints:[join(here,'friends/index.mjs')],alias,platform:'browser',target:['es2022','safari16'],bundle:true,format:'iife',outfile:join(out,'friends.js'),define:{DSH_PREVIEW_VERSION:JSON.stringify('0.3.0-rc.4')}})
const mobile=resolve(here,'../mobile/web')
for(const file of ['book.js','app.css'])copyFileSync(join(mobile,file),join(out,file))
for(const file of ['magua.png','launcher-atlas.png','ferry.png','roleplay-scene.png'])copyFileSync(join(root,'packages/magua/ui/src/client/assets',file),join(out,file))
copyFileSync(join(here,'friends/style.css'),join(out,'friends.css'))
copyFileSync(join(root,'LICENSE'),join(out,'DSH-LICENSE.txt'))
const bridge=kind==='apple'||kind==='browser'
if(endpoint){
 const init=esbuild.buildSync({stdin:{contents:"import {login,availability} from './account/client.mjs';window.MaguaAvailability=()=>availability("+JSON.stringify(endpoint)+");window.MaguaAccount=(...args)=>login("+JSON.stringify(endpoint)+",...args)",resolveDir:here},platform:'browser',bundle:true,write:false,format:'iife',target:['es2022','safari16']})
 const target=join(out,'friends.js')
 writeFileSync(target,readFileSync(target,'utf8')+'\n'+init.outputFiles[0].text)
}
if(kind==='public'&&endpoint)writeFileSync(join(out,'account-v1.txt'),endpoint)
const local=endpoint?"window.maguaPlatform='2.0 · 公开测试';\n":kind==='public'?"window.maguaPlatform='2.0 · 本机测试版';\n":''
const prefix=kind==='private'?'window.privateAlpha=true;\n':'window.maguaPublicTest=true;\n'
writeFileSync(join(out,'app.js'),local+prefix+readFileSync(join(mobile,'app.js'),'utf8'))
if(bridge)copyFileSync(join(mobile,kind+'-bridge.js'),join(out,'bridge.js'))
let html=readFileSync(join(mobile,'index.html'),'utf8').replace("img-src 'self'","img-src 'self' data:").replace('<script defer src="app.js">',(bridge?'<script defer src="bridge.js"></script>\n  ':'')+'<script defer src="friends.js"></script>\n  <script defer src="app.js">')
const api=[...(endpoint?['https://sync.maguanovel.com']:[]),...(kind==='browser'?['https://api.deepseek.com']:[])]
if(api.length)html=html.replace("base-uri 'none'", "connect-src "+api.join(' ')+"; base-uri 'none'")
if(kind==='browser')html=html.replace('<title>Magua</title>','<title>Magua · 随身写作</title><link rel="manifest" href="manifest.webmanifest"><meta name="theme-color" content="#faf8f4"><link rel="icon" href="magua-icon.png"><link rel="apple-touch-icon" href="magua-icon.png"><meta name="apple-mobile-web-app-capable" content="yes">')
if(kind==='browser'){
 html=html.replace("default-src 'none'", "default-src 'none'; worker-src 'self'; manifest-src 'self'")
 const model=esbuild.buildSync({entryPoints:[join(here,'web-model.mjs')],platform:'browser',bundle:true,write:false,format:'iife',target:['es2022','safari16']})
 const bridgePath=join(out,'bridge.js')
 writeFileSync(bridgePath,model.outputFiles[0].text+'\n'+readFileSync(bridgePath,'utf8'))
 // Installed web icons cannot use the in-page CSS that orients the transparent mascot.
 copyFileSync(join(root,'apps/desktop/resources/icon-macos.png'),join(out,'magua-icon.png'))
 const manifest=JSON.parse(readFileSync(join(mobile,'manifest.webmanifest'),'utf8'))
 for(const icon of manifest.icons){
   if(icon.src==='magua.png'){icon.src='magua-icon.png';icon.sizes='512x512'}
 }
 writeFileSync(join(out,'manifest.webmanifest'),JSON.stringify(manifest,null,2)+'\n')
 const css=join(out,'app.css')
 writeFileSync(css,readFileSync(css,'utf8')+'\n.web-links{display:flex;gap:24px;justify-content:center;margin:12px 0}.web-links a{display:inline-flex;align-items:center;min-height:44px;color:var(--accent);font-size:14px;text-underline-offset:4px}.web-links a:focus-visible{outline:2px solid currentColor}\n')
}
writeFileSync(join(out,'index.html'),html)
if(kind==='browser'){
 const hash=createHash('sha256')
 for(const file of ['index.html','app.js','app.css','bridge.js','friends.js','friends.css','book.js','manifest.webmanifest','magua-icon.png','magua.png','launcher-atlas.png','ferry.png','roleplay-scene.png'])hash.update(readFileSync(join(out,file)))
 const source=readFileSync(join(mobile,'offline.js'),'utf8')
 writeFileSync(join(out,'offline.js'),"const build='magua-try-static-"+hash.update(source).digest('hex').slice(0,20)+"'\n"+source)
}
