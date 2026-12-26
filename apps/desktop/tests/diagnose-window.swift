// Only in a disposable hosted GUI session. No accessibility or input automation.
import AppKit

guard ProcessInfo.processInfo.environment["TEST_RUNNER_KIND"] == "github-hosted",
      ProcessInfo.processInfo.environment["GITHUB_REPOSITORY"] == "DrizzleGig/magua-desktop" else { exit(2) }
let app = NSApplication.shared
_ = app.setActivationPolicy(.regular)
app.finishLaunching()
func pauseLoop(_ seconds: Double) {
    RunLoop.main.run(until: Date(timeIntervalSinceNow: seconds))
}
func sample(_ label: String, _ behavior: NSWindow.AnimationBehavior) -> Bool {
    let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock")
    print("APPKIT", label, "dock", dock.count, "screens", NSScreen.screens.count,
          "dockReady", dock.first?.isFinishedLaunching ?? false,
          "reduceMotion", NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
    let window = NSWindow(contentRect: NSRect(x: 40, y: 70, width: 460, height: 290),
        styleMask: [.titled, .resizable, .miniaturizable, .closable], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.animationBehavior = behavior
    window.title = "Window test"
    let center = NotificationCenter.default
    var down = false
    var up = false
    let events = [NSWindow.willMiniaturizeNotification, NSWindow.didMiniaturizeNotification,
                  NSWindow.didDeminiaturizeNotification, NSWindow.didResignKeyNotification,
                  NSWindow.didBecomeKeyNotification]
    let tokens = events.map { name in
        center.addObserver(forName: name, object: window, queue: .main) { event in
            print("APPKIT_EVENT", label, event.name.rawValue)
            if event.name == NSWindow.didMiniaturizeNotification { down = true }
            if event.name == NSWindow.didDeminiaturizeNotification { up = true }
        }
    }
    defer {
        tokens.forEach {center.removeObserver($0)}
        window.close()
    }
    window.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    pauseLoop(1)
    print("APPKIT_SHOW", label, window.isVisible, window.isKeyWindow)
    window.miniaturize(nil)
    for _ in 0..<40 { pauseLoop(0.1); if down {break} }
    print("APPKIT_DOWN", label, down, window.isMiniaturized, window.isVisible, window.isKeyWindow)
    let wasDown = down && window.isMiniaturized
    window.deminiaturize(nil)
    for _ in 0..<40 { pauseLoop(0.1); if up && window.isVisible {break} }
    print("APPKIT_UP", label, up, window.isMiniaturized, window.isVisible, window.isKeyWindow)
    return wasDown && up && !window.isMiniaturized && window.isVisible
}
let normal = sample("regular", .default)
let reduced = sample("noAnimation", .none)
print("APPKIT_SUMMARY", normal, reduced)
if !(normal && reduced) {exit(3)}
