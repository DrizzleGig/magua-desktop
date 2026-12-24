// Isolated Windows pilot. Deliberately no update feed or publishing target.
import {join,isAbsolute} from 'node:path'
import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createElectronBuilderConfig} from './scripts/electron-builder-config.mjs'

const stage=process.env.STAGE
const isPublic=process.env.MAGUA_PUBLIC_TEST==='1'
const cfg=createElectronBuilderConfig({...process.env,MAGUA_PRIVATE_ALPHA:'1'})
if(process.env.DSH_DESKTOP_UNSIGNED!=='1'||cfg.appId!=='magua.windows.preview'||
   !stage||!isAbsolute(stage)||existsSync(join(stage,'windows.sealed'))===isPublic||
   existsSync(join(stage,'public-test.txt'))!==isPublic)throw Error('Preview stage mismatch')
cfg.productName='Magua Alpha 2'
cfg.extraMetadata.productName=cfg.productName
cfg.appId='magua.windows.alpha2'
cfg.protocols=[{name:'Magua Alpha 2',schemes:['magua-alpha2']}]
cfg.artifactName='Magua-${version}-Windows-x64.${ext}'
cfg.publish=null
if(isPublic)cfg.artifactName=cfg.artifactName.replace('x64.','x64-public.')
// Stock one-click NSIS does not use the custom wizard bitmaps, pages or native DWM helper.
cfg.beforeBuild=async()=>false
const verifyAndPack=cfg.afterPack
cfg.afterPack=async context=>{
  await verifyAndPack(context)
  execFileSync(process.execPath,[fileURLToPath(new URL('./scripts/alpha-modules.mjs',import.meta.url)),
    join(context.appOutDir,'..','..')],{stdio:'inherit',windowsHide:true})
}
cfg.nsis.oneClick=true
cfg.nsis.allowToChangeInstallationDirectory=false
cfg.nsis.runAfterFinish=true
delete cfg.nsis.include
delete cfg.nsis.installerSidebar
delete cfg.nsis.uninstallerSidebar
cfg.extraResources.push(
  {from:stage,to:'companion',filter:['web/**/*','*.mjs','*.cjs','MaguaDraft.exe','win-x64/**/*',isPublic?'public-test.txt':'windows.sealed','notices/**/*']},
  {from:join(stage,'node_modules'),to:'companion/node_modules',filter:['**/*','!**/test/**/*','!**/tests/**/*']})
export default cfg
