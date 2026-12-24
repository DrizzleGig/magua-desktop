import AppIntents
import Foundation

// Hold one requested destination in memory while the scene and bundled page load.
enum ShortcutRoute: String {
    case write, chat, focus

    @MainActor static var pending: ShortcutRoute?
    @MainActor static var receiver: (() -> Void)?

    @MainActor func request() {
        Self.pending = self
        Self.receiver?()
    }
}

struct ContinueWriting: AppIntent {
    static var title: LocalizedStringResource = "接着写"
    static var openAppWhenRun: Bool { true }
    @MainActor func perform() async throws -> some IntentResult {
        ShortcutRoute.write.request()
        return .result()
    }
}

struct ContinueChatting: AppIntent {
    static var title: LocalizedStringResource = "接着聊"
    static var openAppWhenRun: Bool { true }
    @MainActor func perform() async throws -> some IntentResult {
        ShortcutRoute.chat.request()
        return .result()
    }
}

struct PrepareFocus: AppIntent {
    static var title: LocalizedStringResource = "准备写作计时"
    static var openAppWhenRun: Bool { true }
    @MainActor func perform() async throws -> some IntentResult {
        ShortcutRoute.focus.request()
        return .result()
    }
}

struct MaguaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: ContinueWriting(), phrases: ["用\(.applicationName)接着写"],
                    shortTitle: "接着写", systemImageName: "square.and.pencil")
        AppShortcut(intent: ContinueChatting(), phrases: ["在\(.applicationName)接着聊"],
                    shortTitle: "接着聊", systemImageName: "bubble.left.and.bubble.right")
        AppShortcut(intent: PrepareFocus(), phrases: ["用\(.applicationName)准备写作计时"],
                    shortTitle: "准备写作计时", systemImageName: "timer")
    }
}
