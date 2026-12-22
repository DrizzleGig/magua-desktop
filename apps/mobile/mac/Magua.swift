import AppKit
import UniformTypeIdentifiers
import WebKit

@main
final class Magua: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    private let screen = LibraryScreen()
    static func main() {
        let app = NSApplication.shared
        let owner = Magua()
        app.delegate = owner
        app.setActivationPolicy(.regular)
        withExtendedLifetime(owner) { app.run() }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu=NSMenu()
        let app=NSMenu()
        app.addItem(withTitle:"退出 Magua",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let item=NSMenuItem()
        item.submenu=app
        menu.addItem(item)
        let edit=NSMenu(title:"编辑")
        for (name,action,key) in [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:name,action:NSSelectorFromString(action),keyEquivalent:key)
        }
        let editing=NSMenuItem()
        editing.submenu=edit
        menu.addItem(editing)
        NSApp.mainMenu=menu
        let win=NSWindow(contentRect:NSRect(x:0,y:0,width:980,height:740),
            styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        win.title="Magua 2.0 · 轻量测试版"
        win.minSize=NSSize(width:390,height:500)
        win.isReleasedWhenClosed=false
        win.center()
        win.contentView=screen.start()
        window=win
        win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
}

private final class LibraryScreen:NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private var web: WKWebView!
    private let files = Bundle.main.resourceURL!.appendingPathComponent("web",isDirectory:true)
    private let api = URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
    func start()->WKWebView {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self,name:"magua")
        web=WKWebView(frame:NSRect(x:0,y:0,width:980,height:740),configuration:config)
        web.navigationDelegate=self
        web.loadFileURL(files.appendingPathComponent("index.html"),allowingReadAccessTo:files)
        return web
    }
    private func choose(_ id:Int,name:String?,text:String){
        do {
            if let name=name {
                let panel=NSSavePanel()
                panel.nameFieldStringValue=(name as NSString).lastPathComponent
                guard panel.runModal() == .OK,let url=panel.url else { result(id,true,nil);return }
                try Data(text.utf8).write(to:url,options:.withoutOverwriting)
                result(id,true,"ok")
            } else {
                let panel=NSOpenPanel()
                panel.allowsMultipleSelection=false
                panel.allowedContentTypes=[.text,.json,UTType(filenameExtension:"md") ?? .plainText]
                guard panel.runModal() == .OK,let url=panel.url else {result(id,true,nil);return}
                let handle=try FileHandle(forReadingFrom:url)
                defer{try? handle.close()}
                let data=try handle.read(upToCount:8388609) ?? Data()
                guard data.count<=8388608,let value=String(data:data,encoding:.utf8) else { throw Storage.Problem.invalid }
                let json=try JSONSerialization.data(withJSONObject:["name":url.lastPathComponent,"text":value])
                result(id,true,String(data:json,encoding:.utf8))
            }
        }catch{result(id,false,"请使用新文件名导出，或检查导入文件是否为 8 MiB 以内的 UTF-8 文本")}
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        let url = action.request.url
        let local = url?.isFileURL == true && url?.path == files.appendingPathComponent("index.html").path
        decisionHandler(local && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }

    private func result(_ id: Int, _ ok: Bool, _ value: String?) {
        let data: Any = value as Any? ?? NSNull()
        web.callAsyncJavaScript("window.maguaResult(id,ok,value)",arguments:["id":id,"ok":ok,"value":data],
                                in:nil,in:.page,completionHandler:nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              message.frameInfo.request.url?.path == files.appendingPathComponent("index.html").path,
              let json = message.body as? String,
              let obj = try? JSONSerialization.jsonObject(with:Data(json.utf8)) as? [String:Any],
              let id = obj["id"] as? Int, let op = obj["op"] as? String, let mode = obj["mode"] as? String else { return }
        let text = obj["text"] as? String ?? ""
        switch op {
        case "export", "pick":
            choose(id,name:op == "export" ? obj["name"] as? String : nil,text:text)
        case "cancelReply":
            if let target=obj["target"] as? Int { tasks.removeValue(forKey:target)?.cancel() }
            result(id,true,"ok")
        case "model","modelStream":
            ask(id,text,stream:op=="modelStream",key:obj["key"] as? String ?? "")
        default:
            let base = obj["base"] as? Int ?? -1
            Storage.queue.async {
                do {
                    let response = try Storage.execute(op,mode:mode,text:text,base:base)
                    DispatchQueue.main.async { self.result(id,true,response) }
                } catch {
                    DispatchQueue.main.async { self.result(id,false,"本机读写失败") }
                }
            }
        }
    }

    private var tasks:[Int:URLSessionDataTask]=[:]
    private func ask(_ id:Int, _ text:String, stream:Bool, key:String) {
        guard !key.isEmpty,key.count<=256,key.utf8.allSatisfy({ $0>=33 && $0<=126 }),text.count<=100000 else { result(id,false,"请检查密钥和文本长度");return }
        var request = URLRequest(url:URL(string:"https://api.deepseek.com/chat/completions")!,timeoutInterval:90)
        request.httpMethod = "POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        request.httpBody = try? JSONSerialization.data(withJSONObject:[
            "model":"deepseek-flash","max_tokens":2048,"messages":[["role":"user","content":text]]])
        let task=api.dataTask(with:request){ data, response, _ in
            var answer:String?
            if let bytes=data, bytes.count <= 8*1024*1024, (response as? HTTPURLResponse)?.statusCode==200,
               let obj=try? JSONSerialization.jsonObject(with:bytes) as? [String:Any],
               let choice=(obj["choices"] as? [[String:Any]])?.first, choice["finish_reason"] as? String=="stop",
               let message=choice["message"] as? [String:Any], let content=message["content"] as? String,
               !content.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty {
                answer=content
            }
            let value=answer
            DispatchQueue.main.async {
                guard self.tasks.removeValue(forKey:id) != nil else { return }
                if stream,let text=value {
                    self.web.callAsyncJavaScript("window.maguaChunk(id,text);window.maguaResult(id,true,text)",arguments:["id":id,"text":text],in:nil,in:.page,completionHandler:nil)
                    return
                }
                self.result(id,value != nil,value ?? "请求未完成，请检查网络、密钥和余额。正文未改变")
            }
        }
        tasks[id]=task
        task.resume()
    }
    #if MAGUA_SMOKE
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let script=Bundle.main.url(forResource:"smoke",withExtension:"js"),
              let code=try? String(contentsOf:script,encoding:.utf8) else { return }
        webView.callAsyncJavaScript(code,arguments:[:],in:nil,in:.page){ result in
            let token=(try? result.get()) as? String ?? "failed"
            try? token.write(to:FileManager.default.temporaryDirectory.appendingPathComponent("result.txt"),
                             atomically:true,encoding:.utf8)
        }
    }
    #endif
}
private enum Storage {
    static let queue = DispatchQueue(label: "com.maguanovel.preview.files")
    enum Problem: Error { case invalid }
    static func location(_ mode: String) throws -> URL {
        guard ["novel","fanfic","roleplay","creative"].contains(mode) else { throw Problem.invalid }
        let fm = FileManager.default
        let directory = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                   appropriateFor: nil, create: true).appendingPathComponent(Bundle.main.bundleIdentifier!,isDirectory:true).appendingPathComponent(mode,isDirectory: true)
        try fm.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appendingPathComponent("shelf.json")
    }
    static func execute(_ op: String, mode: String, text: String, base: Int) throws -> String? {
        let file = try location(mode)
        let old = FileManager.default.fileExists(atPath:file.path) ? try Data(contentsOf:file) : nil
        if op == "load" {
            guard let old = old else { return nil }
            guard let raw = String(data:old,encoding:.utf8) else { throw Problem.invalid }
            return raw
        }
        var generation = 0
        if let old = old {
            guard let shelf = try JSONSerialization.jsonObject(with:old) as? [String:Any],
                  let n = shelf["generation"] as? Int else { throw Problem.invalid }
            generation = n
        }
        let data = Data(text.utf8)
        guard op == "save", data.count <= 8 * 1024 * 1024, generation == base,
              let next = try JSONSerialization.jsonObject(with:data) as? [String:Any],
              next["generation"] as? Int == base+1, next["mode"] as? String == mode else { throw Problem.invalid }
        try data.write(to:file,options:[.atomic])
        guard try Data(contentsOf:file) == data else { throw Problem.invalid }
        return "ok"
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?)->Void) {
        completionHandler(nil)
    }
}
