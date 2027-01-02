"""Build the batch 36 simulator experiment without touching the offline or Keychain exports."""
import sys, hashlib, subprocess as sp, shutil
from pathlib import Path
here=Path(__file__).resolve().parent
original,target=map(lambda n:Path(n).resolve(),sys.argv[1:3])
frozen=sys.argv[3:]==['--frozen']
assert frozen or len(sys.argv)==3
def index(folder):
    return {f.relative_to(folder).as_posix():hashlib.sha256(f.read_bytes()).hexdigest() for f in folder.rglob('*') if f.is_file()}
before=index(original)
assert not target.exists() and not target.is_relative_to(original) and len(before)==32
sp.run([sys.executable,'-I','-B',here.parent/'host31/stage.py',original,target,*sys.argv[3:],'--page-lifecycle'],check=True)
def swap(name,a,b):
    p=target/name
    s=p.read_text('utf8')
    assert s.count(a)==1,(name,a)
    p.write_text(s.replace(a,b),encoding='utf8',newline='\n')
def local(name):return (here/name).read_text('utf8')
# Keep the previous isolated-world checks in their own job.
swap('SimulatorAccount.swift','        hub.addUserScript(WKUserScript(source:script,','''        hub.addScriptMessageHandler(Writing36(page:entry),contentWorld:.page,name:"maguaWriting36")
        hub.addUserScript(WKUserScript(source:script,''')
swap('Magua.swift',(here.parent/'host31/Check.swift').read_text('utf8'),local('Writing36.swift')+'\n'+local('Check36.swift'))
# Exercise a real WK reply rejection before chat data reaches the file.
commit='        return try Storage.execute(op,mode:mode,vault:owner,text:text,base:base)'
swap('Magua.swift',commit,'''        #if MAGUA_SMOKE
        if op == "save", mode == "roleplay", request["testLoss"] == "chat-before-write" {
            throw Problem.stopped
        }
        #endif
'''+commit)
swap('web/app.js','const nativeWriting=null // trusted writing host',local('writing-page.mjs').replace('export async function','async function')+"""
let savingInTest=0
const nativeWriting=attachWritingPage(async request=>{
  if(request[0]==='save')savingInTest++
  const value=await window.webkit.messageHandlers.maguaWriting36.postMessage(request)
  if(request[0]==='save')savingInTest--
  const response=JSON.parse(value)
  if(request[0]==='lifecycle'&&response.ok){
    window.dispatchEvent(new CustomEvent('writingLifecycleCheck',{
      detail:{active:request[1],saving:savingInTest}
    }))
  }
  return response
})""")
dest=target/'lab/host31.js'
if frozen:shutil.copyfile(here/'writing36.js',dest)
else:
    # Substitute the simulator-only account origin during bundling; leave the shared source intact.
    sp.run(['node','-e',r"""const fs=require('node:fs')
    require('esbuild').build({entryPoints:['private36.mjs'],outfile:process.argv[1],
      target:'safari16',platform:'browser',bundle:true,inject:['./home39.mjs'],format:'iife',legalComments:'none',
      plugins:[{name:'simulator-only',setup(build){
        build.onLoad({filter:/[\\/]account-entry\.mjs$/},args=>{
          const text=fs.readFileSync(args.path,'utf8')
          const origin='https://sync.maguanovel.com/account/v1'
          if(text.split(origin).length!==2) throw Error('Inspect the account origin')
          return {contents:text.replace(origin,'magua-lab/account/v1'),loader:'js'}
        })
      }}]}).catch(()=>{process.exitCode=1})""",str(dest)],cwd=here,check=True)
s=dest.read_text('utf8')
assert all(k in s for k in ['window.writing36','window.iphone31','magua31','createWritingSession','bindPageEditor','magua-lab/account/v1'])
assert not any(k in s for k in ['https://sync.', 'privateSynthetic35', 'node:sqlite'])
swap('verify-simulator.sh','for step in bound unlocked revoked switched cleared; do','for step in registered resumed chatted verified; do')
swap('verify-simulator.sh','if [[ "$step" == unlocked || "$step" == cleared ]]','if [[ "$step" == resumed || "$step" == chatted ]]')
swap('verify-simulator.sh','echo "Private host and Keychain: $step"','echo "Verified writing session and scoped resume: $step"')
swap('verify-simulator.sh',"""    if [[ "$step" == bound ]]; then
      echo 'Batch 33: lost roleplay receipt, automatic settlement, one message and revision verified'
    fi""","""    if [[ "$step" == registered ]]; then
      echo 'Verified missing native chat receipt, passive wake blocked and manual review completed'
      echo 'Verified automatic home recovery after interrupted reads without an online event'
    fi
    if [[ "$step" == resumed ]]; then
      echo 'Verified offline Chinese composition and confirmed save before the writing session paused'
    fi
    if [[ "$step" == verified ]]; then
      echo 'Verified ignored late login response, locked shelves and explicit sign-in'
      echo 'Verified offline chapter and chat resume, restored cursor, new character, original account and logout'
    fi""")
assert 'Native31.perform("lifecycle"' not in (target/'Magua.swift').read_text('utf8')
assert "new CustomEvent('maguaForeground'" in (target/'Magua.swift').read_text('utf8')
assert index(original)==before
after=index(target)
assert {k for k in after if after[k]!=before.get(k)}=={'web/app.js','lab/host31.js','Magua.swift','SimulatorAccount.swift','verify-simulator.sh'}
assert set(before)<=set(after)
print('Verified simulator-only writing overlay and unchanged baseline')
