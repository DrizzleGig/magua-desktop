#if MAGUA_HOST31 && MAGUA_SYNC_LAB && MAGUA_SMOKE && targetEnvironment(simulator)
extension Native31 {
    @MainActor static func verify(_ web:WKWebView) async {
        var result = "writing-input"
        defer {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("result.txt")
            try? result.write(to:file,atomically:true,encoding:.utf8)
        }
        do {
            guard let data = SimulatorAccount.launchInput("check31.json"),
                  let args = try JSONSerialization.jsonObject(with:data) as? [String:String],
                  let step = args["step"], ["registered","resumed","chatted","verified"].contains(step),
                  let fixture = args["fixture"], UUID(uuidString:fixture) != nil,
                  let file = Bundle.main.url(forResource:"host-check",withExtension:"js") else { return }
            let code = try String(contentsOf:file,encoding:.utf8)
            if step == "registered" {
                result = "home-arm"
                let state = try await web.callAsyncJavaScript("return window.startHomeCheck()==='armed' ? window.startReceiptCheck() : null",arguments:[:],in:nil,contentWorld:Native31.world)
                guard state as? String == "armed" else { return }
            }
            if step == "resumed" || step == "chatted" {
                result = "edit-arm"
                let mode = step == "resumed" ? "novel" : "roleplay"
                let state = try await web.callAsyncJavaScript("return window.startEditCheck(mode)",arguments:["mode":mode],in:nil,contentWorld:Native31.world)
                guard state as? String == "armed" else { return }
            }
            if step == "verified" {
                result = "login-arm"
                let state = try await web.callAsyncJavaScript("return window.startLoginCheck()",arguments:[:],in:nil,contentWorld:Native31.world)
                guard state as? String == "armed" else { return }
            }
            result = "writing-script"
            if let answer = try await web.callAsyncJavaScript(code,arguments:["step":step,"fixture":fixture],in:nil,contentWorld:.page) as? String,
               answer.utf8.count <= 56, answer.range(of:"^[a-z-]+$",options:.regularExpression) != nil {
                if step == "registered", answer == step {
                    result = "home-evidence"
                    let state = try await web.callAsyncJavaScript("return window.finishReceiptCheck()==='interrupted' && window.finishWakeCheck()==='recovered' ? window.finishHomeCheck() : null",arguments:[:],in:nil,contentWorld:Native31.world)
                    guard state as? String == "recovered" else { return }
                }
                if step == "verified", answer == step {
                    result = "login-evidence"
                    let state = try await web.callAsyncJavaScript("return window.finishLoginCheck()",arguments:[:],in:nil,contentWorld:Native31.world)
                    guard state as? String == "recovered" else { return }
                }
                if (step == "resumed" || step == "chatted"), answer == step {
                    result = "edit-evidence"
                    let state = try await web.callAsyncJavaScript("return window.finishEditCheck()",arguments:[:],in:nil,contentWorld:Native31.world)
                    guard state as? String == "observed" else { return }
                }
                result = answer
            }
        } catch { return }
    }
}
#endif
