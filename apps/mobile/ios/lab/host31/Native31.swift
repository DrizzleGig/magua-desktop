#if MAGUA_HOST31 && MAGUA_SYNC_LAB && targetEnvironment(simulator)
import Security

// Append to Magua.swift only in a new experimental export. Storage is file-private.
// The simulator has one writer process. A shared extension would require a
// cross-process transaction, not just this serial queue.
final class Native31: NSObject, WKScriptMessageHandlerWithReply {
    static let world = WKContentWorld.world(name:"com.maguanovel.lab.private31")
    private let page: URL
    private enum Problem: Error { case stopped }
    private typealias Object = [String:Any]
    private static let empty = #"{"revision":0,"identity":null,"ticket":null}"#
    private static let endpoint = "magua-lab/account/v1"

    init(page: URL) { self.page = page; super.init() }

    // Use structured arguments. Never insert a credential into script source or logs.
    @MainActor static func perform(_ operation: String, input: [String:Any], in web: WKWebView) async throws -> Any? {
        guard ["status","probe","enter","leave","wake","lifecycle"].contains(operation) else { throw Problem.stopped }
        return try await web.callAsyncJavaScript("return await window.iphone31(action,input)",
            arguments:["action":operation,"input":input],in:nil,contentWorld:world)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?,String?) -> Void) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url,
              url.isFileURL, url.path == page.path, let request = message.body as? [String:String] else {
            replyHandler(nil,"联测页无效"); return
        }
        Storage.queue.async {
            do {
                let result = try Self.run(request)
                DispatchQueue.main.async { replyHandler(result as Any? ?? NSNull(),nil) }
            } catch {
                DispatchQueue.main.async { replyHandler(nil,"请解锁设备并核对账号及本机资料") }
            }
        }
    }

    // A reinstall must not silently claim a surviving Keychain item. This
    // identifier stays in the protected local container, outside backups.
    private static func query() throws -> Object {
        let fm = FileManager.default
        var marker = try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,
                               appropriateFor:nil,create:true).appendingPathComponent("lab31-installation")
        if !fm.fileExists(atPath:marker.path) {
            try Data(UUID().uuidString.utf8).write(to:marker,options:[.atomic,.completeFileProtection])
        }
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try marker.setResourceValues(flags)
        let installation = try String(contentsOf:marker,encoding:.utf8)
        guard UUID(uuidString:installation) != nil, let bundle = Bundle.main.bundleIdentifier else {throw Problem.stopped}
        return [kSecClass as String:kSecClassGenericPassword, kSecAttrAccount as String:installation,
                kSecAttrService as String:bundle+".simulator.selector.31",
                kSecAttrSynchronizable as String:false]
    }

    private static func read(_ query:Object) throws -> String {
        var find = query
        find[kSecReturnData as String] = true
        var item:CFTypeRef?
        let code = SecItemCopyMatching(find as CFDictionary,&item)
        if code == errSecItemNotFound {return empty}
        guard code == errSecSuccess,let data = item as? Data,
              let raw = String(data:data,encoding:.utf8) else {throw Problem.stopped}
        return raw
    }

    private struct Row {
        let revision:Int
        let uid:String?
        let name:String?
        let reauth:Bool
        let json:NSDictionary
        init(_ raw:String) throws {
            guard raw.utf8.count < 6144,
                  let v = try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? Object,
                  Set(v.keys)==Set(["revision","identity","ticket"]),
                  let n = v["revision"] as? Int, (0...9_007_199_254_740_991).contains(n)
            else {throw Problem.stopped}
            revision=n
            json=v as NSDictionary
            if v["identity"] is NSNull {
                guard v["ticket"] is NSNull else {throw Problem.stopped}
                uid=nil; name=nil; reauth=false
                return
            }
            guard let who = v["identity"] as? Object, Set(who.keys)==Set(["uid","id","origin","reauth"]),
                  let owner = who["uid"] as? String, UUID(uuidString:owner)?.uuidString.lowercased()==owner,
                  let id = who["id"] as? String, id.range(of:"^[a-z0-9_]{4,32}$",options:.regularExpression) != nil,
                  who["origin"] as? String == Native31.endpoint, let locked = who["reauth"] as? Bool
            else {throw Problem.stopped}
            uid=owner; name=id; reauth=locked
            if !(v["ticket"] is NSNull) {
                guard !locked, let ticket = v["ticket"] as? [String:String],
                      Set(ticket.keys)==Set(["uid","salt","cipher"]), ticket["uid"]==owner,
                      ticket["salt"]?.utf8.count==43, let sealed=ticket["cipher"],
                      (17...4096).contains(sealed.utf8.count),Data(base64Encoded:sealed) != nil
                else {throw Problem.stopped}
            }
        }
    }

    private static func run(_ request:[String:String]) throws -> String? {
        let slot = try query()
        let raw = try read(slot)
        let row = try Row(raw)
        guard let op=request["op"] else {throw Problem.stopped}
        if op=="session" {return raw}
        let text=request["text"] ?? ""
        if op=="replace" {
            let old = try Row(request["prior"] ?? "")
            let next = try Row(text)
            guard row.json.isEqual(old.json),next.revision==row.revision+1,
                  row.uid==nil || next.uid==nil || (row.uid==next.uid && row.name==next.name)
            else {throw Problem.stopped}
            let attributes:Object=[kSecValueData as String:Data(text.utf8),
                kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
            let status:OSStatus
            if row.revision==0 {
                status=SecItemAdd(slot.merging(attributes){ _,new in new } as CFDictionary,nil)
            } else {
                status=SecItemUpdate(slot as CFDictionary,attributes as CFDictionary)
            }
            guard status==errSecSuccess else {throw Problem.stopped}
            return "ok"
        }
        guard let owner=row.uid,!row.reauth,request["owner"]==owner,
              request["revision"]==String(row.revision),let mode=request["mode"],
              ["novel","roleplay"].contains(mode),let base=Int(request["base"] ?? "")
        else {throw Problem.stopped}
        let file = try Storage.location(mode,vault:owner)
        if op=="select" {return "ok"}
        let proof = file.deletingLastPathComponent().appendingPathComponent("pending-31.sealed")
        if op=="proofRead" {
            if !FileManager.default.fileExists(atPath:proof.path) {return nil}
            let value = try String(contentsOf:proof,encoding:.utf8)
            guard (17...2048).contains(value.utf8.count),Data(base64Encoded:value) != nil else {throw Problem.stopped}
            return value
        }
        guard ["proofWrite","load","save","pageRead","pagePut","pageDraftGet","pageCommit"].contains(op),
              !op.hasPrefix("page") || mode=="novel",op != "save" || mode=="roleplay"
        else {throw Problem.stopped}
        if ["proofWrite","save","pageCommit"].contains(op) {
            if mode=="novel",let draft = try Storage.execute("pageDraftGet",mode:mode,vault:owner,text:"",base:-1),
               !draft.isEmpty {throw Problem.stopped}
            let previous = try Storage.execute("load",mode:mode,vault:owner,text:"",base:-1)
            if let value=previous {
                guard let db=try JSONSerialization.jsonObject(with:Data(value.utf8)) as? Object,
                      db["mode"] as? String==mode,db["generation"] as? Int==base else {throw Problem.stopped}
            } else if base != 0 {throw Problem.stopped}
            if op=="proofWrite" {
                guard (17...2048).contains(text.utf8.count),Data(base64Encoded:text) != nil else {throw Problem.stopped}
                let data=Data(text.utf8)
                try data.write(to:proof,options:[.atomic,.completeFileProtection])
                guard try Data(contentsOf:proof)==data else {throw Problem.stopped}
                return "ok"
            }
        }
        return try Storage.execute(op,mode:mode,vault:owner,text:text,base:base)
    }
}
#endif
