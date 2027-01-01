"""Create a disposable, simulator-only host overlay. Never edit the offline export."""
from pathlib import Path
import sys, shutil, subprocess as sp, json, hashlib
here=Path(__file__).resolve().parent
original,target=map(lambda p:Path(p).resolve(),sys.argv[1:3])
assert not target.exists() and not target.is_relative_to(original)
def index(root):
    return {p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(root.rglob('*')) if p.is_file()}
flags=sys.argv[3:]
page_lifecycle=flags[-1:]==['--page-lifecycle']
if page_lifecycle:flags=flags[:-1]
assert flags in ([],['--frozen'])
before=index(original)
assert len(before)==32 and 'lab/client.js' in before
shutil.copytree(original,target)
def read(name):return (target/name).read_text('utf8')
def write(name,content):(target/name).write_text(content,encoding='utf8',newline='\n')
def swap(s,old,new):
    assert s.count(old)==1,old
    return s.replace(old,new)
s=read('Magua.swift')
s=swap(s,'            let vault = obj["vault"] as? String','''            #if MAGUA_HOST31 && MAGUA_SYNC_LAB && targetEnvironment(simulator)
            // The page owns guest files only. Private operations use the native world.
            guard obj["vault"] == nil else {result(id,false,"请使用独立账号入口");return}
            #endif
            let vault = obj["vault"] as? String''')
# The writing page flushes confirmed keyboard input before suspending its
# session. A second native request could invalidate that in-flight save.
if not page_lifecycle:
    s=swap(s,'        appActive = active',"""        appActive = active
        #if MAGUA_HOST31 && MAGUA_SYNC_LAB && targetEnvironment(simulator)
        if pageReady, !needsRecovery, let target=web {
            Task { @MainActor [weak self] in
                guard let self=self, self.appActive==active, self.web === target, self.pageReady else {return}
                _ = try? await Native31.perform("lifecycle",input:["active":active],in:target)
            }
        }
        #endif""")
s=swap(s,'        openShortcut()\n        #if MAGUA_SMOKE','''        openShortcut()
        #if MAGUA_HOST31 && MAGUA_SYNC_LAB && targetEnvironment(simulator)
        #if MAGUA_SMOKE
        Task { @MainActor in await Native31.verify(webView) }
        #endif
        return
        #endif
        #if MAGUA_SMOKE''')
write('Magua.swift',s+'\n'+(here/'Native31.swift').read_text('utf8')+'\n'+(here/'Check.swift').read_text('utf8'))
s=read('SimulatorAccount.swift')
s=swap(s,'        guard let file = Bundle.main.url(forResource:"lab-client",withExtension:"js"),','''        #if MAGUA_HOST31
        guard launch.stage == .saved || launch.stage == .reopened,
              let file = Bundle.main.url(forResource:"host31",withExtension:"js"),
              let script = try? String(contentsOf:file,encoding:.utf8), !script.isEmpty else {return}
        let entry = files.appendingPathComponent("index.html")
        let handler = SimulatorAccount(endpoint:url,page:entry,session:session,stage:launch.stage)
        let hub = config.userContentController
        hub.addScriptMessageHandler(handler,contentWorld:Native31.world,name:"maguaLab")
        hub.addScriptMessageHandler(Native31(page:entry),contentWorld:Native31.world,name:"magua31")
        hub.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,
                                      forMainFrameOnly:true,in:Native31.world))
        trace("bootstrap registered")
        #else
        guard let file = Bundle.main.url(forResource:"lab-client",withExtension:"js"),''')
s=swap(s,'forMainFrameOnly:true))','forMainFrameOnly:true))\n        #endif')
s=swap(s,'        if op != "post" {','''        #if MAGUA_HOST31
        guard op == "post" else {replyHandler(nil,"操作不可用");return}
        #else
        if op != "post" {''')
s=swap(s,'        guard stage != .reopened else {','        #endif\n        guard stage != .reopened else {')
write('SimulatorAccount.swift',s)
if flags==['--frozen']:
    shutil.copyfile(here/'host31.js',target/'lab/host31.js')
else:
    sp.run(['node','-e',"""const build=require('esbuild').buildSync
    build({entryPoints:['bootstrap.mjs'],outfile:process.argv[1],target:'safari16',
     platform:'browser',bundle:true,inject:['../transport.mjs'],format:'iife',legalComments:'none'})""",
            str(target/'lab/host31.js')],cwd=here,check=True)
js=read('lab/host31.js')
assert 'window.iphone31' in js and 'magua31' in js and 'https://sync.' not in js
assert before==index(original)
after=index(target)
assert {k for k in after if after[k]!=before.get(k)}=={'Magua.swift','SimulatorAccount.swift','lab/host31.js'}
print('separate host experiment; offline export unchanged')
print(json.dumps({k:v for k,v in after.items() if before.get(k)!=v},indent=2))
