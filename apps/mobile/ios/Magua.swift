import UIKit
import Darwin
import UniformTypeIdentifiers
import WebKit
import Security
import UserNotifications
import EventKit
import EventKitUI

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
    func sceneWillResignActive(_ scene:UIScene) {
        (window?.rootViewController as? LibraryScreen)?.foreground(false)
    }
    func sceneDidBecomeActive(_ scene:UIScene) {
        (window?.rootViewController as? LibraryScreen)?.foreground(true)
    }
}

// WebKit retains its handler. A disconnected scene must release its in-memory session.
private final class MessageRelay: NSObject, WKScriptMessageHandler {
    weak var owner: LibraryScreen?
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.userContentController(controller, didReceive: message)
    }
}

private final class LibraryScreen: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, UIDocumentPickerDelegate, EKEventEditViewDelegate, UNUserNotificationCenterDelegate {
    private var web: WKWebView!
    private let files = Bundle.main.bundleURL.appendingPathComponent("web",isDirectory:true)
    private let api = URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
    private var pageReady = false
    private var appActive = false
    private var needsRecovery = false
    private var recovering = false
    // JavaScript request numbers restart at 1 on every load. Keep native work
    // unique across WebKit restarts so a late reply cannot enter a new vault.
    private var nextNativeID = 0
    private var replyIDs: [Int:Int] = [:]
    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let relay = MessageRelay()
        relay.owner = self
        config.userContentController.add(relay,name:"magua")
        #if MAGUA_SYNC_LAB && targetEnvironment(simulator)
        SimulatorAccount.install(in: config, files: files, session: api)
        #endif
        let saved=UserDefaults.standard.string(forKey:"writingStyle") ?? ""
        let style=Self.validStyle(saved) ? saved : "medium:normal"
        let calendar = ProcessInfo.processInfo.isOperatingSystemAtLeast(.init(majorVersion:17,minorVersion:0,patchVersion:0))
        let start=WKUserScript(source:"window.maguaHandset=true;window.maguaVault=true;window.maguaNovelStorage=40;window.maguaLocalPages=1;window.maguaLocalPieces=1;window.maguaReadingFile=true;window.maguaWritingStyle='\(style)';window.maguaCalendarEditor=\(calendar)",
                               injectionTime:.atDocumentStart,forMainFrameOnly:true)
        config.userContentController.addUserScript(start)
        web = WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.keyboardDismissMode = .interactive
        web.allowsBackForwardNavigationGestures = false
        let swipe = UIScreenEdgePanGestureRecognizer(target:self, action:#selector(swipedBack(_:)))
        swipe.edges = .left
        view.addGestureRecognizer(swipe)
        web.scrollView.panGestureRecognizer.require(toFail:swipe)
        UNUserNotificationCenter.current().delegate = self
        ShortcutRoute.receiver = { [weak self] in self?.openShortcut() }
        view.backgroundColor = .systemBackground
        view.addSubview(web)
        let safe = view.safeAreaLayoutGuide
        let bottom = web.bottomAnchor.constraint(equalTo:safe.bottomAnchor)
        bottom.priority = .defaultHigh
        NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo:safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:safe.trailingAnchor),web.topAnchor.constraint(equalTo:safe.topAnchor),
            bottom, web.bottomAnchor.constraint(lessThanOrEqualTo:safe.bottomAnchor),
            web.bottomAnchor.constraint(lessThanOrEqualTo:view.keyboardLayoutGuide.topAnchor)])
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

    private func result(_ nativeID: Int, _ ok: Bool, _ value: String?) {
        guard let id = replyIDs.removeValue(forKey:nativeID) else { return }
        let data: Any = value as Any? ?? NSNull()
        web.callAsyncJavaScript("window.maguaResult(id,ok,value)",arguments:["id":id,"ok":ok,"value":data],
                                in:nil,in:.page,completionHandler:nil)
    }

    private func finishStream(_ nativeID: Int, _ text: String) {
        guard let id = replyIDs.removeValue(forKey:nativeID) else { return }
        web.callAsyncJavaScript("window.maguaChunk(id,text);window.maguaResult(id,true,text)",
                                arguments:["id":id,"text":text],in:nil,in:.page,completionHandler:nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              message.frameInfo.request.url?.path == files.appendingPathComponent("index.html").path,
              let json = message.body as? String,
              let obj = try? JSONSerialization.jsonObject(with:Data(json.utf8)) as? [String:Any],
              let pageID = obj["id"] as? Int, let op = obj["op"] as? String else { return }
        nextNativeID += 1
        let id = nextNativeID
        replyIDs[id] = pageID
        let text = obj["text"] as? String ?? ""
        switch op {
        #if MAGUA_SMOKE
        #if targetEnvironment(simulator)
        case "testOrientation":
            guard let scene = view.window?.windowScene, ["landscape","portrait"].contains(text) else {
                result(id,false,"invalid-orientation");return
            }
            let target: UIInterfaceOrientationMask = text == "landscape" ? .landscapeRight : .portrait
            scene.requestGeometryUpdate(.iOS(interfaceOrientations:target))
            // The page must observe the resulting geometry before it can pass.
            result(id,true,"requested")
        #endif
        case "capture":
            guard ["home","settings","style","chat","pace","agent","tools","writing","relaunch",
                   "library","actions","chattools","multiline","landscape"].contains(text) else {
                result(id,false,"invalid-stage");return
            }
            let config=WKSnapshotConfiguration()
            config.afterScreenUpdates=true
            web.takeSnapshot(with:config){ image,_ in
                guard let bytes=image?.pngData() else {self.result(id,false,"invalid-snapshot");return}
                do {
                    try bytes.write(to:FileManager.default.temporaryDirectory.appendingPathComponent(text+".png"),options:.atomic)
                    self.result(id,true,"captured")
                } catch {self.result(id,false,"capture-failed")}
            }
        #endif
        case "modelStatus", "rememberModel", "forgetModel":
            guard view.window?.windowScene?.activationState == .foregroundActive else{result(id,false,"请回到应用再试");return}
            do {result(id,true,try ModelVault.access(op,obj))}
            catch {result(id,false,"系统钥匙串不可用，请解锁或重新配置密钥")}
        case "writingStyle":
            guard let style=obj["style"] as? String,Self.validStyle(style) else{result(id,false,"请核对排版");return}
            UserDefaults.standard.set(style,forKey:"writingStyle")
            result(id,true,style)
        case "phoneAction": phoneAction(id,obj)
        case "export", "pick":
            choose(id,name:op == "export" ? obj["name"] as? String : nil,text:text,
                   persona:op == "pick" && obj["persona"] as? Bool == true)
        case "cancelReply":
            if let target=obj["target"] as? Int,
               let nativeID=tasks.keys.first(where:{ replyIDs[$0] == target }) {
                replyIDs.removeValue(forKey:nativeID)
                tasks.removeValue(forKey:nativeID)?.cancel()
            }
            result(id,true,"ok")
        case "model","modelStream":
            if obj["natural"] as? Bool == true && view.window?.windowScene?.activationState != .foregroundActive {
                result(id,false,"接话已暂停");return
            }
            var bearer=obj["key"] as? String ?? ""
            if bearer=="@magua:on-device" {
                do {bearer=try ModelVault.access("resolve",obj)}
                catch {result(id,false,"请重新配置密钥");return}
            }
            #if MAGUA_SMOKE
            guard op=="modelStream", bearer=="fixture-only",
                  text.contains("我有两张船票"),text.contains("明天去渡口") else {
                result(id,false,"unexpected-fixture");return
            }
            let line="那就还坐早班船。我在老地方等你。"
            finishStream(id,line)
            #else
            ask(id,text,stream:op=="modelStream",key:bearer)
            #endif
        default:
            guard let mode=obj["mode"] as? String else {result(id,false,"请选择空间");return}
            let vault = obj["vault"] as? String
            guard obj["vault"] == nil || vault != nil else { result(id,false,"账号格式无效"); return }
            let base = obj["base"] as? Int ?? -1
            Storage.queue.async {
                do {
                    let response = try Storage.execute(op,mode:mode,vault:vault,text:text,base:base)
                    DispatchQueue.main.async { self.result(id,true,response) }
                } catch {
                    let problem = error as NSError
                    let full = (problem.domain == NSCocoaErrorDomain && problem.code == NSFileWriteOutOfSpaceError)
                        || (problem.domain == NSPOSIXErrorDomain && problem.code == Int(ENOSPC))
                    DispatchQueue.main.async { self.result(id,false,full ? "LOW_SPACE" : "本机读写失败") }
                }
            }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === web else { return }
        pageReady = false
        needsRecovery = true
        replyIDs.removeAll()
        for task in tasks.values { task.cancel() }
        tasks.removeAll()
        // Do not interrupt the storage queue. It finishes outstanding atomic
        // saves before the fresh page can load. Never replay a phone action.
        if appActive && !recovering { restoreContent() }
    }

    private func restoreContent() {
        needsRecovery = false
        recovering = true
        web.loadFileURL(files.appendingPathComponent("index.html"),allowingReadAccessTo:files)
    }

    func foreground(_ active:Bool) {
        appActive = active
        if needsRecovery {
            if active { restoreContent() }
            return
        }
        web?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('maguaForeground',{detail:\(active)}))")
        if active { openShortcut() }
    }

    @objc private func swipedBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard gesture.state == .ended, appActive, pageReady, presentedViewController == nil else { return }
        let delta = gesture.translation(in:view)
        guard delta.x >= min(96, view.bounds.width * 0.24), delta.x > abs(delta.y) * 1.4 else { return }
        web.evaluateJavaScript("window.maguaIPhone?.back()")
    }

    private func openShortcut() {
        guard appActive, pageReady, let route = ShortcutRoute.pending else { return }
        guard presentedViewController == nil else { ShortcutRoute.pending = nil; return }
        ShortcutRoute.pending = nil
        web.callAsyncJavaScript("return window.maguaIPhone.shortcut(route)",
                                arguments:["route":route.rawValue], in:nil, in:.page, completionHandler:nil)
    }

    private static func validStyle(_ value:String) -> Bool {
        let parts=value.components(separatedBy:":")
        return parts.count==2 && ["small","medium","large"].contains(parts[0])
            && ["compact","normal","loose"].contains(parts[1])
    }

    private var eventID:Int?
    private var eventStore:EKEventStore?
    private let timerID = "magua.focus.v1"

    func eventEditViewController(_ editor:EKEventEditViewController, didCompleteWith action:EKEventEditViewAction) {
        let id=eventID
        eventID=nil
        eventStore=nil
        editor.dismiss(animated:true) { [weak self] in
            if let id=id { self?.result(id,true,action == .saved ? "saved" : "cancelled") }
        }
    }

    func userNotificationCenter(_ center:UNUserNotificationCenter, willPresent notification:UNNotification,
                                withCompletionHandler done:@escaping (UNNotificationPresentationOptions)->Void) {
        done([.banner,.sound])
    }

    private func phoneAction(_ id:Int,_ request:[String:Any]) {
        guard view.window?.windowScene?.activationState == .foregroundActive,
              presentedViewController == nil, pickerID == nil, eventID == nil else {
            result(id,false,"请回到麻瓜后再试")
            return
        }
        func value(_ field:String,_ limit:Int)->String? {
            guard let text=request[field] as? String,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                  text.utf16.count<=limit,!text.contains("\0") else {return nil}
            return text
        }
        func minutes()->Int? {
            guard let number=request["minutes"] as? NSNumber,CFGetTypeID(number) != CFBooleanGetTypeID(),
                  number.doubleValue==Double(number.intValue),(1...180).contains(number.intValue) else{return nil}
            return number.intValue
        }
        switch request["task"] as? String {
        case "timerStatus","cancelTimer":
            let center = UNUserNotificationCenter.current()
            let cancel = request["task"] as? String == "cancelTimer"
            let identifier = timerID
            let expected = request["end"] as? String
            center.getPendingNotificationRequests { requests in
                let note = requests.first { $0.identifier == identifier }
                let end = note?.content.userInfo["end"] as? String
                DispatchQueue.main.async {
                    guard let end = end else { self.result(id,true,"none"); return }
                    guard cancel else { self.result(id,true,end); return }
                    guard expected == end, self.appActive else {
                        self.result(id,false,"提醒已变化，请重新查看"); return
                    }
                    center.removePendingNotificationRequests(withIdentifiers:[identifier])
                    self.result(id,true,"removed")
                }
            }
        case "notificationSettings":
            guard let link = URL(string:UIApplication.openNotificationSettingsURLString) else {
                result(id,false,"请在设置中打开麻瓜的通知"); return
            }
            UIApplication.shared.open(link) { ok in self.result(id,ok,ok ? "opened" : "请在设置中打开麻瓜的通知") }
        case "timer":
            guard let duration=minutes() else{result(id,false,"请检查计时分钟数");return}
            let center=UNUserNotificationCenter.current()
            center.delegate=self
            center.requestAuthorization(options:[.alert,.sound]) { granted,_ in
                DispatchQueue.main.async {
                    guard granted else {self.result(id,false,"请在 iPhone 设置中允许麻瓜发送通知，再开始计时");return}
                    guard self.view.window?.windowScene?.activationState == .foregroundActive else {
                        self.result(id,false,"已暂停，请回到麻瓜后重新确认");return
                    }
                    let content=UNMutableNotificationContent()
                    content.title="写作时间到"
                    content.body="已专注 \(duration) 分钟，休息一下吧。"
                    content.userInfo = ["end": String(Int64(Date().timeIntervalSince1970 * 1000) + Int64(duration * 60000))]
                    content.sound = .default
                    let trigger=UNTimeIntervalNotificationTrigger(timeInterval:Double(duration*60),repeats:false)
                    let note=UNNotificationRequest(identifier:self.timerID,content:content,trigger:trigger)
                    center.add(note){ error in
                        DispatchQueue.main.async {
                            self.result(id,error==nil,error==nil ? "scheduled":"未能安排提醒")
                        }
                    }
                }
            }
        case "calendar":
            guard #available(iOS 17.0,*) else {result(id,false,"请改存为日历文件，再导入日历");return}
            guard let raw=request["start"] as? Double,raw.isFinite,let duration=minutes(),
                  let title=value("title",80) else {result(id,false,"请核对日程内容");return}
            let start=Date(timeIntervalSince1970:raw/1000)
            guard start.timeIntervalSinceNow>0 && start.timeIntervalSinceNow<=366*86400 else {
                result(id,false,"请核对日程时间");return
            }
            let store=EKEventStore()
            let event=EKEvent(eventStore:store)
            event.title=title
            event.startDate=start
            event.endDate=start.addingTimeInterval(Double(duration*60))
            let editor=EKEventEditViewController()
            editor.eventStore=store
            editor.event=event
            editor.editViewDelegate=self
            editor.isModalInPresentation=true
            eventID=id
            eventStore=store
            present(editor,animated:true)
        case "map":
            guard let place=value("query",80) else {result(id,false,"请先填写地点");return}
            var link=URLComponents(string:"https://maps.apple.com/")
            let field=request["route"] as? Bool == true ? "daddr":"q"
            link?.queryItems=[URLQueryItem(name:field,value:place)]
            guard let url=link?.url else{result(id,false,"地点有误");return}
            UIApplication.shared.open(url,options:[.universalLinksOnly:true]){ok in
                self.result(id,ok,ok ? "opened":"未能打开苹果地图")
            }
        case "open","search":
            guard value("app",40)=="地图" else {result(id,false,"此版本只支持苹果地图");return}
            var parts=URLComponents(string:"https://maps.apple.com/")
            if request["task"] as? String == "search" {
                guard let query=value("query",80) else{result(id,false,"请核对搜索词");return}
                parts?.queryItems=[URLQueryItem(name:"q",value:query)]
            }
            guard let url=parts?.url else {result(id,false,"请核对地点");return}
            UIApplication.shared.open(url,options:[.universalLinksOnly:true]) { ok in
                self.result(id,ok,ok ? "opened":"未能打开苹果地图")
            }
        case "share":
            guard let text=value("excerpt",2000) else {result(id,false,"请先核对选段");return}
            let sheet=UIActivityViewController(activityItems:[text],applicationActivities:nil)
            sheet.popoverPresentationController?.sourceView=view
            sheet.popoverPresentationController?.sourceRect=CGRect(x:view.bounds.midX,y:view.bounds.midY,width:1,height:1)
            sheet.completionWithItemsHandler={ [weak self] _,done,_,error in
                self?.result(id,error==nil,error != nil ? "未能分享选段" : (done ? "shared":"cancelled"))
            }
            present(sheet,animated:true)
        default: result(id,false,"不支持这个操作")
        }
    }
    private var pickerID: Int?
    private var pickingPersona = false
    private var exporting: URL?
    private func choose(_ id: Int, name: String?, text: String, persona: Bool) {
        guard appActive, pickerID == nil, presentedViewController == nil, eventID == nil else {
            result(id,false,"请回到麻瓜并先完成当前选择"); return
        }
        let picker: UIDocumentPickerViewController
        if let name=name {
            guard (name as NSString).lastPathComponent == name && (name.hasSuffix(".md") || name.hasSuffix(".json") || name.hasSuffix(".ics") || name.hasSuffix(".txt"))
                else { result(id,false,"文件名无效");return }
            do {
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
                try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
                let file=folder.appendingPathComponent(name)
                try Data(text.utf8).write(to:file,options:[.atomic,.completeFileProtection])
                #if MAGUA_SMOKE && targetEnvironment(simulator)
                if let stage=ProcessInfo.processInfo.environment["MAGUA_UPGRADE_STAGE"],
                   ["blocked","review"].contains(stage), name.hasSuffix(".txt") {
                    let output=FileManager.default.temporaryDirectory.appendingPathComponent(stage+"-export.txt")
                    try FileManager.default.moveItem(at:file,to:output)
                    result(id,true,"ok")
                    return
                }
                #endif
                exporting=file
                picker=UIDocumentPickerViewController(forExporting:[file],asCopy:true)
            } catch {
                // Files needs a local staging file, even for an external destination.
                guard name.hasSuffix(".txt"),!text.isEmpty else {
                    result(id,false,"导出失败，请检查可用空间");return
                }
                let alert=UIAlertController(title:"无法创建临时文件",message:"可将全文复制到本机剪贴板，粘贴到其他位置后核对。复制不会保存书稿。",preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:"取消",style:.cancel){ [weak self] _ in
                    self?.result(id,false,"未导出")
                })
                alert.addAction(UIAlertAction(title:"复制全文",style:.default){ [weak self] _ in
                    UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier:text]],options:[.localOnly:true])
                    self?.result(id,false,"请粘贴并核对全文，书稿仍未保存")
                })
                present(alert,animated:true)
                return
            }
        } else {
            var types:[UTType] = [.text,.json,UTType(filenameExtension:"md") ?? .plainText]
            if persona, let word = UTType(filenameExtension:"docx") { types.append(word) }
            picker=UIDocumentPickerViewController(forOpeningContentTypes:types,asCopy:false)
        }
        pickingPersona=persona
        pickerID=id
        picker.delegate=self
        picker.allowsMultipleSelection=false
        present(picker,animated:true)
    }
    private func finishPick(_ ok:Bool,_ data:String?){
        guard let id=pickerID else { return }
        if let file=exporting {try? FileManager.default.removeItem(at:file)}
        exporting=nil
        pickingPersona=false
        pickerID=nil
        result(id,ok,data)
    }
    func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){finishPick(true,nil)}
    func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]) {
        if exporting != nil { finishPick(true,"ok");return }
        guard let url=urls.first else {finishPick(true,nil);return}
        let persona = pickingPersona
        let word = persona && url.pathExtension.lowercased() == "docx"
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
                var result = ["name":url.lastPathComponent]
                if word {
                    result["docx"] = bytes.base64EncodedString()
                } else {
                    guard let str=String(data:bytes,encoding:.utf8) else {throw Storage.Problem.invalid}
                    result["text"] = str
                }
                let json=try JSONSerialization.data(withJSONObject:result)
                DispatchQueue.main.async {self.finishPick(true,String(data:json,encoding:.utf8))}
            }catch{ DispatchQueue.main.async {
                self.finishPick(false,persona ? "请选择 8 MiB 内的 UTF-8 文本、JSON 或 DOCX 人设" : "请检查文件是否为 8 MiB 内的 UTF-8 文本")
            }}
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
                    self.finishStream(id,text)
                    return
                }
                self.result(id,value != nil,value ?? "请求未完成，请检查网络、密钥和余额。正文未改变")
            }
        }
        tasks[id]=task
        task.resume()
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === web, !needsRecovery else { return }
        pageReady = true
        if recovering {
            recovering = false
            webView.evaluateJavaScript("window.maguaIPhone?.recovered()")
        }
        openShortcut()
        #if MAGUA_SMOKE
        guard let script=Bundle.main.url(forResource:"smoke",withExtension:"js"),
              let code=try? String(contentsOf:script,encoding:.utf8) else { return }
        let stage = ProcessInfo.processInfo.environment["MAGUA_UPGRADE_STAGE"] ?? ""
        webView.callAsyncJavaScript(code,arguments:["extraScreens":true,"upgradeStage":stage],in:nil,in:.page){ result in
            let token=(try? result.get()) as? String ?? "failed"
            try? token.write(to:FileManager.default.temporaryDirectory.appendingPathComponent("result.txt"),
                             atomically:true,encoding:.utf8)
        }
        #endif
    }
}
private enum ModelVault {
    enum Issue: Error { case invalid }
    private static func query(_ input:[String:Any]) throws -> [String:Any] {
        var owner="guest"
        if let raw=input["vault"] {
            guard let uid=raw as? String,UUID(uuidString:uid)?.uuidString.lowercased()==uid else{throw Issue.invalid}
            owner=uid
        }
        return [kSecClass as String:kSecClassGenericPassword,
                kSecAttrAccount as String:owner,
                kSecAttrService as String:(Bundle.main.bundleIdentifier ?? "magua")+".deepseek.v1"]
    }
    static func access(_ op:String, _ input:[String:Any]) throws -> String {
        let selector=try query(input)
        if op=="forgetModel" {
            let status=SecItemDelete(selector as CFDictionary)
            guard status==errSecSuccess || status==errSecItemNotFound else{throw Issue.invalid}
            return ""
        }
        var read=selector
        read[kSecReturnData as String]=true
        read[kSecMatchLimit as String]=kSecMatchLimitOne
        var item:CFTypeRef?
        let status=SecItemCopyMatching(read as CFDictionary,&item)
        var model=[String:String]()
        if status==errSecSuccess,let bytes=item as? Data {
            model=try JSONDecoder().decode([String:String].self,from:bytes)
        }else if status != errSecItemNotFound {throw Issue.invalid}
        if op=="rememberModel" {
            guard let supplied=input["key"] as? String,let prefs=input["prefs"] as? String,
                   prefs.utf8.count<=32000 else{throw Issue.invalid}
            if supplied != "@magua:on-device" {model["key"]=supplied}
            guard let key=model["key"],!key.isEmpty,key.count<=256,
                  key.utf8.allSatisfy({$0 >= 33 && $0 <= 126}) else{throw Issue.invalid}
            model["prefs"]=prefs
            let data=try JSONEncoder().encode(model)
            var update=[String:Any]()
            update[kSecValueData as String]=data
            update[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            if status==errSecSuccess {
                guard SecItemUpdate(selector as CFDictionary,update as CFDictionary)==errSecSuccess else{throw Issue.invalid}
            }else {
                let entry=selector.merging(update){_,v in v}
                guard SecItemAdd(entry as CFDictionary,nil)==errSecSuccess else{throw Issue.invalid}
            }
        }
        if op=="resolve" {
            guard let key=model["key"] else{throw Issue.invalid}
            return key
        }
        return model["prefs"] ?? ""
    }
}

private enum Storage {
    static let queue = DispatchQueue(label: "com.maguanovel.preview.files")
    enum Problem: Error { case invalid }
    static func location(_ mode: String, vault: String?) throws -> URL {
        guard ["novel","fanfic","roleplay","creative","agent","pocket"].contains(mode) else { throw Problem.invalid }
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
    private static func pageFile(_ root:URL,_ key:String) throws -> URL {
        guard key.utf8.count==64,key.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {throw Problem.invalid}
        return root.appendingPathComponent("unit-"+key+".json")
    }
    private static func keep(_ data:Data, at file:URL) throws {
        if !FileManager.default.fileExists(atPath:file.path) {
            try data.write(to:file,options:[.atomic,.completeFileProtection])
        }
        guard try Data(contentsOf:file)==data else {throw Problem.invalid}
    }
    private static func pages(_ index:[String:Any],_ root:URL,_ bytes:Int) throws -> Set<String> {
        guard let format=index["format"] as? Int,(format==2 || format==3),let records=index["records"] as? [[String:Any]] else {throw Problem.invalid}
        var total=bytes
        var names=Set<String>()
        for book in records {
            guard let units=book["units"] as? [[String:Any]] else {throw Problem.invalid}
            for unit in units {
                guard let ref=unit["page"] as? [String:Any],let key=ref["key"] as? String,
                      let size=ref["size"] as? Int,size>0,size<=40*1024*1024 else {throw Problem.invalid}
                let path=try pageFile(root,key)
                let stored=try path.resourceValues(forKeys:[.fileSizeKey]).fileSize
                var physical=size
                if ref["parts"] != nil {
                    guard format==3,let parts=ref["parts"] as? [[Any]],let header=ref["stored"] as? Int,
                          header>0,header<=size,stored==header else {throw Problem.invalid}
                    physical=header
                    for part in parts {
                        guard part.count==3,let id=part[0] as? String,let n=part[1] as? Int,
                              n>0,n<=size-physical else {throw Problem.invalid}
                        let block=try pageFile(root,id)
                        let bytes=try block.resourceValues(forKeys:[.fileSizeKey]).fileSize
                        guard bytes==n else {throw Problem.invalid}
                        names.insert(block.lastPathComponent)
                        physical+=n
                    }
                } else if stored != size {throw Problem.invalid}
                guard physical==size else {throw Problem.invalid}
                names.insert(path.lastPathComponent)
                total+=size
                guard total<=160*1024*1024 else {throw Problem.invalid}
            }
        }
        return names
    }
    #if MAGUA_SMOKE && targetEnvironment(simulator)
    // The harness terminates the disposable simulator app while this serial
    // storage queue is paused on either side of the atomic index replacement.
    private static func cut(_ stage: String) throws {
        guard ProcessInfo.processInfo.environment["MAGUA_UPGRADE_STAGE"] == stage else {return}
        let result=FileManager.default.temporaryDirectory.appendingPathComponent("result.txt")
        try stage.write(to:result,atomically:true,encoding:.utf8)
        Thread.sleep(forTimeInterval:120)
        throw Problem.invalid
    }
    #endif
    static func execute(_ op: String, mode: String, vault: String?, text: String, base: Int) throws -> String? {
        let file = try location(mode,vault:vault)
        let root=file.deletingLastPathComponent()
        if op.hasPrefix("page") && mode != "novel" {throw Problem.invalid}
        // Local navigation on a legacy shelf must not force its first migration.
        // This optional cursor is never a manuscript, journal or sync input.
        if op=="pageReadingGet" || op=="pageReadingPut" {
            let position=root.appendingPathComponent("reading-v1.json")
            if op=="pageReadingGet" {
                guard let n=try? position.resourceValues(forKeys:[.fileSizeKey]).fileSize,
                      n<=2048,let value=try? Data(contentsOf:position) else {return nil}
                return String(data:value,encoding:.utf8)
            }
            guard text.utf8.count<=2048 else {throw Problem.invalid}
            try Data(text.utf8).write(to:position,options:[.atomic,.completeFileProtection])
            return "ok"
        }
        #if MAGUA_SMOKE && targetEnvironment(simulator)
        let phase=ProcessInfo.processInfo.environment["MAGUA_UPGRADE_STAGE"] ?? ""
        if (phase=="blocked" && ["pageDraftPut","pagePut","pageCommit"].contains(op))
            || (phase=="limited" && op=="pageCommit") {
            throw NSError(domain:NSCocoaErrorDomain,code:NSFileWriteOutOfSpaceError)
        }
        #endif
        let draft=root.appendingPathComponent("long-draft.json")
        if op=="pageDraftGet" {
            if !FileManager.default.fileExists(atPath:draft.path) { return nil }
            guard let value=String(data:try Data(contentsOf:draft),encoding:.utf8) else {throw Problem.invalid}
            return value
        }
        if op=="pageRead" {
            let path=try pageFile(root,text)
            guard let raw=String(data:try Data(contentsOf:path),encoding:.utf8) else {throw Problem.invalid}
            return raw
        }
        if op=="pagePut" {
            let pair=text.split(separator:"\n",maxSplits:1,omittingEmptySubsequences:false)
            guard pair.count==2,!pair[1].isEmpty,pair[1].utf8.count<=40*1024*1024 else {throw Problem.invalid}
            try keep(Data(pair[1].utf8),at:pageFile(root,String(pair[0])))
            return "ok"
        }
        let old = FileManager.default.fileExists(atPath:file.path) ? try Data(contentsOf:file) : nil
        if op == "load" {
            guard let old = old else { return nil }
            guard let raw = String(data:old,encoding:.utf8) else { throw Problem.invalid }
            return raw
        }
        var generation = 0
        var format = 1
        if let old = old {
            guard let shelf = try JSONSerialization.jsonObject(with:old) as? [String:Any],
                  shelf["mode"] as? String == mode, let n = shelf["generation"] as? Int,
                  n >= 1, n < 9_007_199_254_740_991 else { throw Problem.invalid }
            generation = n
            format = shelf["format"] as? Int ?? 1
        }
        let data = Data(text.utf8)
        let limit = mode == "novel" ? 40 * 1024 * 1024 : 8 * 1024 * 1024
        if op=="pageDraftPut" {
            guard generation==base,data.count<=8*1024*1024 else {throw Problem.invalid}
            if text.isEmpty {try FileManager.default.removeItem(at:draft);return "ok"}
            try data.write(to:draft,options:[.atomic,.completeFileProtection])
            guard try Data(contentsOf:draft)==data else {throw Problem.invalid}
            return "ok"
        }
        let paged=op=="pageCommit"
        if paged && data==old {return "ok"}
        guard (paged || (op=="save" && (mode != "novel" || format==1))), data.count <= limit, generation == base,
              let next = try JSONSerialization.jsonObject(with:data) as? [String:Any],
              next["generation"] as? Int == base+1, next["mode"] as? String == mode else { throw Problem.invalid }
        var live = paged ? try pages(next,root,data.count) : nil
        if paged,format>=2,let original=old {
            guard let last=try JSONSerialization.jsonObject(with:original) as? [String:Any] else {throw Problem.invalid}
            let previousFiles=try pages(last,root,original.count)
            live?.formUnion(previousFiles)
            if format==2 {
                // The rolling previous index changes again on the very next edit.
                // Keep the original v2 shelf independently of orphan collection.
                let fm=FileManager.default
                let folder=root.appendingPathComponent("original-v2",isDirectory:true)
                let index=folder.appendingPathComponent("shelf.json")
                if !fm.fileExists(atPath:index.path) {
                    try fm.createDirectory(at:folder,withIntermediateDirectories:true)
                    for name in previousFiles {
                        let from=root.appendingPathComponent(name),to=folder.appendingPathComponent(name)
                        if !fm.fileExists(atPath:to.path) {
                            do {try fm.linkItem(at:from,to:to)}
                            catch {try fm.copyItem(at:from,to:to)}
                        }
                        guard fm.contentsEqual(atPath:from.path,andPath:to.path) else {throw Problem.invalid}
                    }
                    try keep(original,at:index)
                }
            }
            let previous=root.appendingPathComponent("shelf-previous.json")
            try original.write(to:previous,options:[.atomic,.completeFileProtection])
            guard try Data(contentsOf:previous)==original else {throw Problem.invalid}
        }
        if paged,format==1,let original=old {
            try keep(original,at:root.appendingPathComponent("shelf-v1-\(base).json"))
        }
        #if MAGUA_SMOKE && targetEnvironment(simulator)
        if paged && old != nil && format<=2 {
            if phase == "nospace" {
                throw NSError(domain:NSCocoaErrorDomain,code:NSFileWriteOutOfSpaceError)
            }
            try cut("interrupted")
        }
        #endif
        try data.write(to:file,options:[.atomic,.completeFileProtection])
        guard try Data(contentsOf:file) == data else { throw Problem.invalid }
        #if MAGUA_SMOKE && targetEnvironment(simulator)
        if paged && format<=2 && old != nil {try cut("committed")}
        #endif
        if paged {
            try? FileManager.default.removeItem(at:draft)
            if format==1 {try? FileManager.default.removeItem(at:root.appendingPathComponent("reading-v1.json"))}
        }
        if let live=live,let files=try? FileManager.default.contentsOfDirectory(atPath:root.path) {
            for name in files where !live.contains(name) && name.hasPrefix("unit-") && name.hasSuffix(".json") {
                let key=String(name.dropFirst(5).dropLast(5))
                if let orphan=try? pageFile(root,key){try? FileManager.default.removeItem(at:orphan)}
            }
        }
        return "ok"
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?)->Void) {
        completionHandler(nil)
    }
}
