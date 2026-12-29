// Fast checks on Windows or macOS. No runner, package build, signing identity or account needed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {macSwiftJobPath} from '../scripts/mac-computer-use.ts'
import {localMacOSPackageEnvironment} from '../scripts/desktop-package-environment.mjs'

const root=new URL('../../../',import.meta.url)
const read=path=>readFileSync(new URL(path,root),'utf8').replaceAll('\r\n','\n')
const yaml=createRequire(import.meta.url)('js-yaml')
const workflow=yaml.load(read('.github/workflows/magua-mac-verify.yml'))
const script=read('apps/desktop/scripts/check-magua-mac.sh')
const jobs=workflow.jobs

test('all NovelController remotes stay owner-only before building the desktop',async()=>{
  const ts=createRequire(import.meta.url)('typescript')
  const {VIEWER_ENDPOINT_CLASSES: classes}=await import('../../../packages/experimental/liveshare/src/endpoint-classification.ts')
  const path='packages/magua/api-novel/src/index.ts'
  const source=ts.createSourceFile(path,read(path),ts.ScriptTarget.Latest,true)
  const controller=source.statements.find(node=>ts.isClassDeclaration(node)&&node.name?.text==='NovelController')
  assert(controller)
  const endpoints=controller.members.filter(member=>ts.isMethodDeclaration(member)&&
    ts.getDecorators(member)?.some(({expression})=>{
      const decorator=ts.isCallExpression(expression)?expression.expression:expression
      return ts.isIdentifier(decorator)&&decorator.text==='Remote'
    })
  ).map(member=>'novel/'+member.name.getText(source))
  assert(endpoints.length>0)
  for(const endpoint of endpoints)assert.equal(classes[endpoint],'owner-only',endpoint)
  assert.deepEqual(endpoints.sort(),Object.keys(classes).filter(key=>key.startsWith('novel/')).sort())
})

test('only explicit requests on independent public Mac branches use standard runners',()=>{
  assert.deepEqual(workflow.on,{push:{branches:['test/magua-mac-*']}})
  assert.deepEqual(workflow.permissions,{contents:'read'})
  assert.deepEqual(Object.keys(jobs),['apple-silicon','intel'])
  assert.equal(jobs['apple-silicon']['runs-on'],'macos-26')
  assert.equal(jobs.intel['runs-on'],'macos-15-intel')
  assert.equal(jobs.intel.env.DEVELOPER_DIR,'/Applications/Xcode_26.3.app/Contents/Developer')
  assert.equal(jobs.intel.steps.find(s=>s.name?.startsWith('Verify native architecture')).env.TEST_RUNNER_KIND,'${{ runner.environment }}')
  assert(script.includes('test "$TEST_RUNNER_KIND" = github-hosted'))
  const hash=script.indexOf("'ee82e57774d6650f94aa06302435d6f44a055b9411698db8ecb85d9a3bcc91d0'")
  const signer=script.indexOf("'Developer ID Installer: Swift Open Source (V9AUD2URP3)'")
  assert(hash>0&&hash<signer&&signer<script.indexOf('installer -pkg'))
  assert(script.includes('xcrun swift --version | grep -F'))

  assert.equal(jobs.intel.needs,'apple-silicon')
  assert.match(jobs.intel.if,/needs\.apple-silicon\.result == 'success'/)
  assert.equal(workflow.env.DEVELOPER_DIR,'/Applications/Xcode_26.6.app/Contents/Developer')
  for(const job of Object.values(jobs)){
    assert(job.if.includes("github.repository == 'DrizzleGig/magua-desktop'"))
    assert(job.if.includes('github.event.repository.private == false'))
    for(const step of job.steps.filter(s=>s.uses)){
      assert.match(step.uses,/^actions\/(?:checkout|setup-node|setup-python)@[0-9a-f]{40}$/)
    }
  }
})

test('probe-only requests cannot select packaging or mounting and Intel depends on ARM',()=>{
  const modes=text=>Array.from(text.matchAll(/startsWith\(github.event.head_commit.message, '\[mac:(\w+)\] '\)/g),m=>m[1])
  assert.deepEqual(modes(jobs['apple-silicon'].if),['native','pair','full'])
  assert.deepEqual(modes(jobs.intel.if),['pair','full'])
  for(const job of Object.values(jobs)){
    const steps=job.steps.filter(s=>s.run?.includes('check-magua-mac.sh'))
    assert.deepEqual(steps.map(s=>s.run.trim().split(' ').at(-1)),['swift','prepare','native','recovery','build','mounted'])
    for(const s of steps.slice(0,-2))assert.equal(s.if,undefined)
    for(const s of steps.slice(-2))assert.equal(s.if,"success() && startsWith(github.event.head_commit.message, '[mac:full] ')")
    assert(!job.steps.some(s=>s['continue-on-error']))
  }
  for(const name of ['workspace-read-fence.spec.ts','mac-keychain-runner.mjs','mac-index-crash.mjs','mac-novel-keychain.mjs','account/chapters.test.mjs','account/pages.test.mjs','account/transfer.test.mjs','storage-retry.spec.ts','mac-continuity.mts','mac-snapshots.mts']){
    assert(script.includes(name)&&script.indexOf(name)<script.indexOf('pnpm run "package:desktop:mac:'))
  }
  assert(script.slice(script.indexOf('\nmounted)')).includes('account/chapters.mjs'))
  const appkit=script.indexOf('apps/desktop/tests/mac-ci-window.m')
  assert(appkit>0&&appkit<script.indexOf('xcrun python3 packages/computer-use'))
  for(const event of ['NSWindowDidMiniaturizeNotification','NSWindowDidDeminiaturizeNotification']){
    assert(read('apps/desktop/tests/mac-ci-window.m').includes(event))
  }
  assert(script.slice(script.indexOf('\nmounted)')).includes('account/transfer.mjs'))
  assert(read('apps/desktop/tests/mac-mounted-smoke.mjs').includes('MAC_MOUNTED_COMMAND_F_IME_SEARCH_SELECTION_OK'))
  const reopens=script.match(/node apps\/desktop\/tests\/mac-mounted-smoke\.mjs .+/g)
  assert.deepEqual(reopens,[
    'node apps/desktop/tests/mac-mounted-smoke.mjs "$exe" "$registry"',
    'node apps/desktop/tests/mac-mounted-smoke.mjs "$exe" "$registry" reopen',
    'node apps/desktop/tests/mac-mounted-smoke.mjs "$copy/Contents/MacOS/Magua" "$registry" copy',
  ])
  assert(script.indexOf('codesign --verify --strict --deep "$copy"') < script.indexOf(reopens[2]))
  assert(script.includes('mac-mounted-smoke.mjs "$exe" "$registry"'))
  assert(script.includes('test "$(cat "$gate")" = "$previous"'))
})

test('SwiftPM incremental state is confined to a single immutable native job',()=>{
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'DrizzleGig/magua-desktop',RUNNER_TEMP:tmpdir(),
    GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'100',GITHUB_RUN_ATTEMPT:'1',GITHUB_JOB:'apple-silicon',ARCH:'arm64',
    MAGUA_MAC_RECHECK_SWIFT:'1',DEVELOPER_DIR:workflow.env.DEVELOPER_DIR,TOOLCHAINS:'org.swift.test'}
  const build=localMacOSPackageEnvironment(env)
  const path=macSwiftJobPath('arm64',env)
  assert.equal(path,join(realpathSync.native(tmpdir()),'magua-swift-100-1-arm64-'+env.GITHUB_SHA))
  assert.equal(macSwiftJobPath('arm64',build),path)
  assert.equal(build.MAGUA_MAC_RECHECK_SWIFT,'1')
  assert.equal(build.DEVELOPER_DIR,env.DEVELOPER_DIR)
  assert.equal(build.TOOLCHAINS,env.TOOLCHAINS)
  assert.notEqual(macSwiftJobPath('x64',{...env,ARCH:'x64',GITHUB_JOB:'intel'}),path)
  for(const delta of [{GITHUB_SHA:'b'.repeat(40)},{GITHUB_RUN_ID:'101'},{GITHUB_RUN_ATTEMPT:'2'}]){
    assert.notEqual(macSwiftJobPath('arm64',{...env,...delta}),path)
  }
  for(const delta of [{ARCH:'x64'},{GITHUB_JOB:'intel'},{GITHUB_RUN_ID:'../'},{RUNNER_TEMP:'relative'},
    {GITHUB_SHA:'HEAD'},{GITHUB_REPOSITORY:'other/repo'},{GITHUB_ACTIONS:''}]){
    assert.throws(()=>macSwiftJobPath('arm64',{...env,...delta}),/invalid Swift preflight scope/)
  }
})
