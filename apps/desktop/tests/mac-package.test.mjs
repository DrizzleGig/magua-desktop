import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runInNewContext} from 'node:vm'
import {createElectronBuilderConfig} from '../scripts/electron-builder-config.mjs'
import {loadDesktopPackageEnvironment,localMacOSPackageEnvironment} from '../scripts/desktop-package-environment.mjs'
import {maguaIdentity,maguaUpgrade} from '../src/release.ts'
import {macAccountId,macWorkspaceCommand} from '../src/mac-workspace-command.ts'
import {macHelperBundle} from '../scripts/mac-computer-use.ts'
import {releaseInputs} from '../scripts/magua-release.ts'

const product='com.maguanovel.desktop.preview'
const base=releaseInputs(join(import.meta.dirname,'..'))
const signed={
  DSH_DESKTOP_APP_ID:product,DSH_DESKTOP_AUTO_UPDATE_ENV:'production',
  DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN:'https://policy.example.com',
  DSH_DESKTOP_MACOS_TEAM_ID:'TEAMID1234',
  DSH_DESKTOP_MACOS_SIGNING_IDENTITY:'Example Company (TEAMID1234)',
  APPLE_KEYCHAIN_PROFILE:'synthetic-profile',DOWNLOAD_PROD_ORIGIN:'https://updates.example.com',
}
for(const arch of ['arm64','x64']){
  for(const sign of [false,true]){
    test(arch+' '+(sign?'Developer ID config':'ad-hoc config')+' owns its identity, chat resources and update scope',()=>{
      const env=sign?signed:localMacOSPackageEnvironment({...signed,GITHUB_TOKEN:'unused',DSH_DESKTOP_UPDATE_CHANNEL:'nightly'})
      const build=createElectronBuilderConfig(env,'darwin',arch)
      assert.equal(build.appId,product)
      assert.equal(build.extraMetadata.maguaProduct,product)
      assert.equal(build.protocols[0].schemes[0],'magua-mac-preview')
      assert(build.extraResources.some(r=>r.to==='companion'))
      assert(build.asarUnpack.some(p=>p.includes('dsh-cua-macos/native/bin')))
      assert.equal(build.mac.notarize,sign)
      assert.equal(build.mac.forceCodeSigning,sign)
      assert.equal(build.mac.hardenedRuntime,true)
      assert.deepEqual(build.mac.target,sign?['dmg','zip']:['dmg'])
      if(sign){
        assert.equal(build.publish[0].url,'https://updates.example.com/magua-mac-preview/feeds/mac-'+arch+'/')
      }else{
        assert.equal(build.publish,null)
        assert.equal(build.mac.identity,'-')
        for(const k of ['APPLE_KEYCHAIN_PROFILE','DSH_DESKTOP_MACOS_SIGNING_IDENTITY','GITHUB_TOKEN','DOWNLOAD_PROD_ORIGIN','DSH_DESKTOP_UPDATE_CHANNEL'])assert(!(k in env))
      }
    })
  }
  test(arch+' rejects the other CPU, Windows, older versions and unrelated update feeds',()=>{
    const identity=maguaIdentity({version:base.version,maguaRuntimeVersion:base.runtime,maguaProduct:product})
    const current=/^(.*-alpha\.)(\d+)$/.exec(base.version)
    assert(current,'expected a numbered Magua alpha version')
    const newer=current[1]+(Number(current[2])+1)
    const older=current[1]+(Number(current[2])-1)
    const info={maguaProduct:product,maguaArch:arch,maguaPlatform:'darwin',maguaChannel:'stable',version:newer}
    const accepts=extra=>maguaUpgrade(identity,{...info,...extra},'stable','darwin',arch)
    assert(accepts({}))
    for(const extra of [{maguaArch:arch==='x64'?'arm64':'x64'},{maguaProduct:base.product},{version:'2.0.0-alpha.5'},{version:older},{version:base.version},{maguaPlatform:'win32'},{maguaChannel:'nightly'}])assert(!accepts(extra))
    for(const origin of [undefined,'http://unsafe.invalid','https://download.deepseek.com']){
      assert.throws(()=>createElectronBuilderConfig({...signed,DOWNLOAD_PROD_ORIGIN:origin},'darwin',arch))
    }
  })
}

test('The signed Mac production preset can supply its own public update origin',()=>{
  const dir=mkdtempSync(join(tmpdir(),'Mac preset '))
  mkdirSync(join(dir,'presets'))
  mkdirSync(join(dir,'secrets'))
  const lines=keys=>keys.map(key=>key+'='+signed[key]).join('\n')+'\n'
  writeFileSync(join(dir,'presets','production.env'),lines(['DSH_DESKTOP_APP_ID','DSH_DESKTOP_AUTO_UPDATE_ENV','DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN','DOWNLOAD_PROD_ORIGIN']))
  writeFileSync(join(dir,'secrets','macos-signing.env'),lines(['DSH_DESKTOP_MACOS_TEAM_ID','DSH_DESKTOP_MACOS_SIGNING_IDENTITY','APPLE_KEYCHAIN_PROFILE']))
  const env=loadDesktopPackageEnvironment('darwin',{DSH_PACKAGING_PRESET:'production',DSH_PACKAGING_CONFIG_DIR:dir,DOWNLOAD_PROD_ORIGIN:'https://stale.invalid'},dir)
  assert.equal(createElectronBuilderConfig(env,'darwin','arm64').publish[0].url,'https://updates.example.com/magua-mac-preview/feeds/mac-arm64/')
})

test('Only a missing selector or explicit logout can open the guest library on Mac',()=>{
  const file=join(mkdtempSync(join(tmpdir(),'Mac selector ')),'active.json')
  const uid='4d30ce47-ee67-4ff1-ac26-d06822c30391'
  assert.equal(macAccountId(file),undefined)
  writeFileSync(file,'{}')
  assert.equal(macAccountId(file),undefined)
  for(const item of ['{','[]','null','{"sealed":"orphan"}',JSON.stringify({uid}),JSON.stringify({uid,sealed:'stub',protection:'windows-user-v1'})]){
    writeFileSync(file,item)
    assert.throws(()=>macAccountId(file))
    assert.equal(readFileSync(file,'utf8'),item)
  }
  for(const protection of [undefined,'mac-keychain-v1']){
    writeFileSync(file,JSON.stringify({uid,sealed:'stub',protection}))
    assert.equal(macAccountId(file),uid)
  }
})

test('Mac helper receipt cannot redirect outside its architecture',()=>{
  const dir=mkdtempSync(join(tmpdir(),'helper-'))
  for(const bundle of ['../another','',null,'f'.repeat(63)]){
    writeFileSync(join(dir,'current.json'),JSON.stringify({bundle}))
    assert.throws(()=>macHelperBundle(dir))
  }
  writeFileSync(join(dir,'current.json'),JSON.stringify({bundle:'f'.repeat(64)}))
  assert.equal(macHelperBundle(dir),join(dir,'f'.repeat(64),'DSH Computer Use.app'))
})

test('Workspace launch passes separate guest and account roots as sandbox parameters',()=>{
  const app=mkdtempSync(join(tmpdir(),'Mac test '))
  const root=join(app,'Magua Mac 2 Preview Accounts','sample','registry')
  mkdirSync(join(root,'workspaces','ws-novel'),{recursive:true})
  const cmd=macWorkspaceCommand(root,'ws-novel','node',[],app)
  assert.equal(cmd.executable,'/usr/bin/sandbox-exec')
  assert(cmd.args.some(k=>k.startsWith('MAGUA_GUEST=')&&k.endsWith(join('Magua Mac 2 Preview','registry'))))
  assert(cmd.args.some(k=>k.startsWith('MAGUA_ACCOUNTS=')&&k.endsWith('Magua Mac 2 Preview Accounts')))
  assert.throws(()=>macWorkspaceCommand(root,'../ws-novel','node',[],app))
  assert.throws(()=>macWorkspaceCommand(root,'ws-novel','node',[],root))
})

test('Widget avoids Mac traffic lights even without a visible overlay',()=>{
  const src=readFileSync(new URL('../../../packages/magua/widget/assets/magua-widget.js',import.meta.url),'utf8')
  const code=src.slice(src.indexOf('function desktopTitlebarBottom()'),src.indexOf('var body = document.createElement',src.indexOf('function desktopTitlebarBottom()')))
  const min=(mac,overlay,fullscreen)=>runInNewContext(code+';clampWidgetTop(-40,600)',{
    navigator:{windowControlsOverlay:overlay},
    document:{documentElement:{dataset:{platform:mac?'darwin':'win32',fullscreen}}},
  })
  assert.equal(min(true,{visible:false}),48)
  assert.equal(min(true,undefined,'true'),0)
  assert.equal(min(false,undefined),0)
  assert.equal(min(false,{getTitlebarAreaRect:()=>({y:0,height:36})}),36)
})
