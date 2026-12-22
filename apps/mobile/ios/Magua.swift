import UIKit
import UniformTypeIdentifiers
import WebKit

@main
final class Magua: UIResponder, UIApplicationDelegate {}

@objc(MaguaSceneDelegate)
final class MaguaSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let main = UIWindow(windowScene: windowScene)
        main.rootViewController = LibraryScreen()
        window = main
        main.makeKeyAndVisible()
    }
}

// WebKit retains its handler. A disconnected scene must release its in-memory session.
private final class MessageRelay: NSObject, WKScriptMessageHandler {
    weak var owner: LibraryScreen?
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.userContentController(controller, didReceive: message)
    }
}

private final class LibraryScreen: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, UIDocumentPickerDelegate {
    private var web: WKWebView!
    private let files = Bundle.main.bundleURL.appendingPathComponent("web",isDirectory:true)
    private let api = URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let relay = MessageRelay()
        relay.owner = self
        config.userContentController.add(relay,name:"magua")
        web = WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        view.backgroundColor = .systemBackground
        view.addSubview(web)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo:safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:safe.trailingAnchor),web.topAnchor.constraint(equalTo:safe.topAnchor),
            web.bottomAnchor.constraint(equalTo:safe.bottomAnchor)])
        web.loadFileURL(files.appendingPathComponent("index.html"),allowingReadAccessTo:files)
    }

    deinit {
        api.invalidateAndCancel()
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
            let vault = obj["vault"] as? String
            guard obj["vault"] == nil || vault != nil else { result(id,false,"账号格式无效"); return }
            let base = obj["base"] as? Int ?? -1
            Storage.queue.async {
                do {
                    let response = try Storage.execute(op,mode:mode,vault:vault,text:text,base:base)
                    DispatchQueue.main.async { self.result(id,true,response) }
                } catch {
                    DispatchQueue.main.async { self.result(id,false,"本机读写失败") }
                }
            }
        }
    }

    private var pickerID: Int?
    private var exporting: URL?
    private func choose(_ id: Int, name: String?, text: String) {
        guard pickerID == nil else { result(id,false,"请先完成当前选择"); return }
        let picker: UIDocumentPickerViewController
        if let name=name {
            guard (name as NSString).lastPathComponent == name && (name.hasSuffix(".md") || name.hasSuffix(".json"))
                else { result(id,false,"文件名无效");return }
            do {
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
                try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
                let file=folder.appendingPathComponent(name)
                try Data(text.utf8).write(to:file,options:[.atomic,.completeFileProtection])
                exporting=file
                picker=UIDocumentPickerViewController(forExporting:[file],asCopy:true)
            } catch { result(id,false,"导出失败，请检查可用空间");return }
        } else {
            picker=UIDocumentPickerViewController(forOpeningContentTypes:[.text,.json,UTType(filenameExtension:"md") ?? .plainText],asCopy:false)
        }
        pickerID=id
        picker.delegate=self
        picker.allowsMultipleSelection=false
        present(picker,animated:true)
    }
    private func finishPick(_ ok:Bool,_ data:String?){
        guard let id=pickerID else { return }
        if let file=exporting {try? FileManager.default.removeItem(at:file)}
        exporting=nil
        pickerID=nil
        result(id,ok,data)
    }
    func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){finishPick(true,nil)}
    func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]) {
        if exporting != nil { finishPick(true,"ok");return }
        guard let url=urls.first else {finishPick(true,nil);return}
        Storage.queue.async {
            let access=url.startAccessingSecurityScopedResource()
            defer{ if access { url.stopAccessingSecurityScopedResource() } }
            do {
                let stream=try FileHandle(forReadingFrom:url)
                defer{try? stream.close()}
                let limit=8*1024*1024
                var bytes=Data()
                while let block=try stream.read(upToCount:8192), !block.isEmpty {
                    bytes.append(block)
                    guard bytes.count<=limit else {throw Storage.Problem.invalid}
                }
                guard let str=String(data:bytes,encoding:.utf8) else {throw Storage.Problem.invalid}
                let json=try JSONSerialization.data(withJSONObject:["name":url.lastPathComponent,"text":str])
                DispatchQueue.main.async {self.finishPick(true,String(data:json,encoding:.utf8))}
            }catch{ DispatchQueue.main.async {self.finishPick(false,"请检查文件是否为 8 MiB 内的 UTF-8 文本")} }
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
    static func location(_ mode: String, vault: String?) throws -> URL {
        guard ["novel","fanfic","roleplay","creative"].contains(mode) else { throw Problem.invalid }
        let fm = FileManager.default
        var root = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                              appropriateFor: nil, create: true).appendingPathComponent(Bundle.main.bundleIdentifier!,isDirectory:true)
        // Preserve the original guest path. An invalid account must never fall back to it.
        if let key = vault {
            guard let id = UUID(uuidString:key), id.uuidString.lowercased() == key else { throw Problem.invalid }
            root = root.appendingPathComponent("accounts",isDirectory:true).appendingPathComponent(key,isDirectory:true)
        }
        let directory = root.appendingPathComponent(mode,isDirectory:true)
        try fm.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appendingPathComponent("shelf.json")
    }
    static func execute(_ op: String, mode: String, vault: String?, text: String, base: Int) throws -> String? {
        let file = try location(mode,vault:vault)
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
        try data.write(to:file,options:[.atomic,.completeFileProtection])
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
