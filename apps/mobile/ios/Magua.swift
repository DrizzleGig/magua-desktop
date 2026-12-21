import UIKit
import WebKit

@main
final class Magua: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let main = UIWindow(frame: UIScreen.main.bounds)
        main.rootViewController = LibraryScreen()
        window = main
        main.makeKeyAndVisible()
        return true
    }
}

private enum Storage {
    static let queue = DispatchQueue(label: "com.maguanovel.preview.files")
    enum Problem: Error { case invalid }
    static func location(_ mode: String) throws -> URL {
        guard ["novel","fanfic","roleplay","creative"].contains(mode) else { throw Problem.invalid }
        let fm = FileManager.default
        let directory = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                   appropriateFor: nil, create: true).appendingPathComponent(mode,isDirectory: true)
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

private final class LibraryScreen: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var web: WKWebView!
    private let files = Bundle.main.bundleURL.appendingPathComponent("web",isDirectory:true)
    private let api = URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self,name:"magua")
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
        case "export":
            let share = UIActivityViewController(activityItems:[text],applicationActivities:nil)
            share.popoverPresentationController?.sourceView = view
            present(share,animated:true)
            result(id,true,"ok")
        case "model":
            ask(id,text,key:obj["key"] as? String ?? "")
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

    private func ask(_ id:Int, _ text:String, key:String) {
        var request = URLRequest(url:URL(string:"https://api.deepseek.com/chat/completions")!,timeoutInterval:90)
        request.httpMethod = "POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        request.httpBody = try? JSONSerialization.data(withJSONObject:[
            "model":"deepseek-flash","max_tokens":2048,"messages":[["role":"user","content":text]]])
        api.dataTask(with:request){ data, response, _ in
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
                self.result(id,value != nil,value ?? "请求未完成，请检查网络、密钥和余额。正文未改变")
            }
        }.resume()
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
