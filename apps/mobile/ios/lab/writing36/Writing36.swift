#if MAGUA_HOST31 && MAGUA_SYNC_LAB && targetEnvironment(simulator)
import WebKit

// Only the simulator review export registers this narrow page-facing channel.
// Native31 owns storage and SimulatorAccount owns the transport in another world.
final class Writing36: NSObject, WKScriptMessageHandlerWithReply {
    private let page: URL
    init(page: URL) { self.page = page; super.init() }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let denied = "请重新打开本机写作页"
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url,
              url.isFileURL, url.standardizedFileURL == page.standardizedFileURL,
              let web = message.webView, let args = message.body as? [Any], args.count == 2,
              let op = args.first as? String,
              ["status","probe","resumePending","refresh","lifecycle","enter","leave","open",
               "save","checkpoint","close"].contains(op) else {
            replyHandler(nil,denied); return
        }
        // Keep the original frame. No evaluation in a replacement document
        // and no interpolation of user text, account name or password.
        let frame = message.frameInfo
        Task { @MainActor [weak web] in
            guard let web = web, web.url?.standardizedFileURL == self.page.standardizedFileURL else {
                replyHandler(nil,denied); return
            }
            do {
                let raw = try await web.callAsyncJavaScript(
                    "return JSON.stringify(await window.writing36(request))",
                    arguments:["request":args],in:frame,contentWorld:Native31.world)
                guard let json = raw as? String else {replyHandler(nil,denied); return}
                replyHandler(json,nil)
            } catch {replyHandler(nil,denied)}
        }
    }
}
#endif
