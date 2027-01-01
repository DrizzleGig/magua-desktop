#if MAGUA_HOST31 && MAGUA_SYNC_LAB && MAGUA_SMOKE && targetEnvironment(simulator)
extension Native31 {
    @MainActor static func verify(_ web:WKWebView) async {
        let temp = FileManager.default.temporaryDirectory
        var result = "host-start"
        defer {
            try? result.write(to:temp.appendingPathComponent("result.txt"),atomically:true,encoding:.utf8)
        }
        do {
            result = "fixture-unavailable"
            guard let input = SimulatorAccount.launchInput("check31.json") else { return }
            result = "fixture-invalid"
            let inputs = try JSONDecoder().decode([String:String].self,from:input)
            guard let step=inputs["step"],let fixture=inputs["fixture"],UUID(uuidString:fixture) != nil,
                  let file=Bundle.main.url(forResource:"host-check",withExtension:"js") else {return}
            let code = try String(contentsOf:file,encoding:.utf8)
            result = "world-isolation"
            guard try await web.callAsyncJavaScript("return !window.iphone31 && !window.MaguaAccount && !window.webkit?.messageHandlers?.magua31 && !window.webkit?.messageHandlers?.maguaLab",arguments:[:],in:nil,contentWorld:.page) as? Bool == true else {return}
            result = "world-status"
            guard let state = try await perform("status",input:[:],in:web) as? [String:Any],
                  state["phase"] is String else {return}
            result = "private-fixture"
            if let value=try await web.callAsyncJavaScript(code,arguments:["step":step,"fixture":fixture],in:nil,contentWorld:world) as? String,
               value.utf8.count<=40, value.range(of:"^[a-z-]+$",options:.regularExpression) != nil {result=value}
        } catch {return}
    }
}
#endif
