#if MAGUA_SYNC_LAB && targetEnvironment(simulator)
import Foundation
import WebKit
import Security

// Only the temporary simulator can post to its paired Mac process. Web content
// never supplies a URL, headers, keychain service or file path.
final class SimulatorAccount: NSObject, WKScriptMessageHandlerWithReply {
    // The simulator can start without simctl's child environment. Use one
    // launch record for both native requests and the injected page.
    private enum Stage: String, Decodable { case saved, reopened, seed, resume }
    private struct Launch: Decodable {
        let port: UInt16
        let stage: Stage
    }
    private let stage: Stage
    private let endpoint: URL
    private let page: URL
    private let session: URLSession

    private init(endpoint:URL, page:URL, session:URLSession, stage:Stage) {
        self.stage = stage
        self.endpoint = endpoint
        self.page = page
        self.session = session
    }

    // Only simulator diagnostics. Never write the URL, account, payload or error description.
    private static func trace(_ line: String, reset: Bool = false) {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("lab-init.txt")
        let prior = reset ? "" : ((try? String(contentsOf:file, encoding:.utf8)) ?? "")
        if prior.utf8.count < 4096 {
            try? (prior + line + "\n").write(to:file,atomically:true,encoding:.utf8)
        }
    }

    // Simulator inputs must survive a cold launch even if iOS purges tmp.
    // Only fixed, native filenames in this throwaway simulator are accepted.
    static func launchInput(_ name: String) -> Data? {
        guard name == "magua-lab-launch.json" || name == "check31.json",
              let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first else { return nil }
        let file = library.appendingPathComponent("MaguaSimulatorLab", isDirectory:true).appendingPathComponent(name)
        guard let data = try? Data(contentsOf:file), !data.isEmpty, data.count <= 128 else { return nil }
        return data
    }

    static func install(in config:WKWebViewConfiguration, files:URL, session:URLSession) {
        trace("bootstrap begin", reset:true)
        guard let data = launchInput("magua-lab-launch.json") else { trace("bootstrap record-unavailable"); return }
        guard let launch = try? JSONDecoder().decode(Launch.self,from:data) else { trace("bootstrap record-invalid"); return }
        guard launch.port > 1023, let url = URL(string:"http://127.0.0.1:\(launch.port)/account/v1"),
              url.host == "127.0.0.1" else { trace("bootstrap endpoint-invalid"); return }
        trace("bootstrap library-record")
        trace("bootstrap \(launch.stage.rawValue)")
        guard let file = Bundle.main.url(forResource:"lab-client",withExtension:"js"),
              let script = try? String(contentsOf:file,encoding:.utf8), !script.isEmpty else { trace("bootstrap resource-missing"); return }
        trace("bootstrap registered")
        let handler = SimulatorAccount(endpoint:url, page:files.appendingPathComponent("index.html"), session:session, stage:launch.stage)
        config.userContentController.addScriptMessageHandler(handler, contentWorld:.page, name:"maguaLab")
        let offline = launch.stage == .reopened
        let transfer = launch.stage == .seed || launch.stage == .resume ? launch.stage.rawValue : ""
        let setup = "window.maguaTestOffline=\(offline);window.maguaTestTransfer='\(transfer)';\n"
        config.userContentController.addUserScript(WKUserScript(source:setup+script,
                                                               injectionTime:.atDocumentStart, forMainFrameOnly:true))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, url.isFileURL, url.path == page.path,
              let payload = message.body as? [String:String], let op = payload["op"] else {
            replyHandler(nil,"联测页无效"); return
        }
        if op != "post" {
            do {
                let stored = try ticket(op, payload)
                replyHandler(stored as Any? ?? NSNull(),nil)
            }
            catch { replyHandler(nil,"请解锁模拟器后重试离线凭据") }
            return
        }
        guard stage != .reopened else {
            replyHandler(nil,"模拟器断网测试"); return
        }
        guard let raw = payload["body"], raw.utf8.count <= 11_500_000 else {
            replyHandler(nil,"请检查联测资料大小"); return
        }
        var request = URLRequest(url:endpoint, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:15)
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        let body = Data(raw.utf8)
        request.httpBody = body
        // Only inspect small fixture requests. Never log the account or credentials.
        let action = body.count <= 2048 ? (try? JSONSerialization.jsonObject(with:body) as? [String:Any])?["action"] as? String : nil
        let registering = action == "register"
        // The JS client checks its 20 s deadline after WebKit returns.
        // Let a slow first registration finish before one confirming login.
        // A 15 s native timeout can otherwise race the uncommitted insert.
        if registering { request.timeoutInterval = 45 }
        // Use the account client's deadline for a single login. Never replay it.
        let loggingIn = action == "login"
        if loggingIn { request.timeoutInterval = 30 }
        let began = ProcessInfo.processInfo.systemUptime
        if registering { Self.trace("fixture register") }
        if loggingIn { Self.trace("fixture login") }
        let transferStage = stage
        session.dataTask(with:request) { data, response, failure in
            DispatchQueue.main.async {
                if registering || loggingIn {
                    let elapsed = Int((ProcessInfo.processInfo.systemUptime - began) * 1000)
                    let metric = registering ? "registration-ms" : "login-ms"
                    Self.trace("\(metric) \(elapsed)")
                }
                if let error = failure as? URLError {
                    Self.trace("transport \(error.code.rawValue)")
                    if loggingIn && error.code == .timedOut {
                        replyHandler(nil,"MAGUA_LAB_LOGIN_TIMEOUT")
                    } else if registering && error.code == .timedOut {
                        replyHandler(nil,"MAGUA_LAB_REGISTER_TIMEOUT")
                    } else {
                        replyHandler(nil,"联测服务不可用")
                    }
                    return
                } else if let status = (response as? HTTPURLResponse)?.statusCode {
                    Self.trace("http \(status)")
                }
                guard let response = response as? HTTPURLResponse, !(300..<400).contains(response.statusCode),
                      let data = data, data.count <= 11_500_000, let body = String(data:data,encoding:.utf8) else {
                    replyHandler(nil,"联测服务不可用"); return
                }
                // Deliberately lose a successful registration receipt in the
                // isolated transfer test. Admission requires a fresh login.
                if registering && response.statusCode == 200 && transferStage == .seed {
                    Self.trace("fixture withheld")
                    replyHandler(nil,"MAGUA_LAB_REGISTER_TIMEOUT")
                    return
                }
                // Log only confirmed slot numbers, never an account, ticket or chapter.
                if transferStage == .seed || transferStage == .resume,
                   response.statusCode == 200, raw.contains("\"novelStage\""),
                   let sent = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String:Any],
                   let slot = sent["slot"] as? Int, sent["action"] as? String == "novelStage",
                   let receipt = try? JSONSerialization.jsonObject(with: data) as? [String:Any],
                   receipt["slot"] as? Int == slot {
                    let log = FileManager.default.temporaryDirectory.appendingPathComponent("slots.txt")
                    let previous = (try? String(contentsOf:log,encoding:.utf8)) ?? ""
                    do {
                        try (previous + "\(slot)\n").write(to:log,atomically:true,encoding:.utf8)
                    } catch {
                        replyHandler(nil,"联测记录写入失败"); return
                    }
                    if transferStage == .seed && slot == 3 {
                        // The host terminates this app before the reply can reach JavaScript.
                        DispatchQueue.main.asyncAfter(deadline:.now()+90) { replyHandler(nil,"中断测试超时") }
                        return
                    }
                }
                replyHandler(["status":response.statusCode,"body":body],nil)
            }
        }.resume()
    }

    private enum Invalid: Error { case ticket }
    private func ticket(_ op:String, _ payload:[String:String]) throws -> String? {
        guard let key = payload["key"], Data(base64Encoded:key)?.count == 32 else { throw Invalid.ticket }
        let query:[String:Any] = [kSecClass as String:kSecClassGenericPassword, kSecAttrAccount as String:key,
            kSecAttrService as String:(Bundle.main.bundleIdentifier ?? "magua")+".simulator.ticket.v1"]
        switch op {
        case "readTicket":
            var read = query
            read[kSecReturnData as String] = true
            var item:CFTypeRef?
            let status = SecItemCopyMatching(read as CFDictionary,&item)
            if status == errSecItemNotFound { return nil }
            guard status == errSecSuccess, let bytes = item as? Data, let raw = String(data:bytes,encoding:.utf8)
                else { throw Invalid.ticket }
            return raw
        case "deleteTicket":
            let status = SecItemDelete(query as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw Invalid.ticket }
        case "writeTicket":
            guard let raw = payload["body"], raw.utf8.count < 4096,
                  let record = try? JSONDecoder().decode([String:String].self,from:Data(raw.utf8)),
                  Set(record.keys) == Set(["uid","salt","cipher"]), UUID(uuidString:record["uid"] ?? "") != nil,
                  let cipher = record["cipher"], Data(base64Encoded:cipher) != nil else { throw Invalid.ticket }
            let update:[String:Any] = [kSecValueData as String:Data(raw.utf8),
                kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
            let status = SecItemUpdate(query as CFDictionary,update as CFDictionary)
            if status == errSecItemNotFound {
                let entry = query.merging(update) { _, value in value }
                guard SecItemAdd(entry as CFDictionary,nil) == errSecSuccess else { throw Invalid.ticket }
            } else if status != errSecSuccess { throw Invalid.ticket }
        default: throw Invalid.ticket
        }
        return nil
    }
}
#endif
