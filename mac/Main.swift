import AppKit
import WebKit

private struct ServiceAddress {
    let initial: URL
    let root: URL

    init?(_ line: String) {
        // The setup secret travels only through the process pipe and the first
        // embedded navigation. The browser command always uses the root URL.
        guard line.range(
            of: #"^http://127\.0\.0\.1:[0-9]{1,5}/(?:#setup=[A-Za-z0-9_-]+)?$"#,
            options: .regularExpression
        ) != nil,
        let initialURL = URL(string: line),
        let port = initialURL.port,
        (1...65535).contains(port),
        let rootURL = URL(string: "http://127.0.0.1:\(port)/"),
        initialURL.absoluteString == line else { return nil }

        initial = initialURL
        root = rootURL
    }

    func contains(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "http" && url.host == "127.0.0.1"
            && url.port == root.port && url.user == nil && url.password == nil
    }

    func contains(_ origin: WKSecurityOrigin) -> Bool {
        origin.protocol == "http" && origin.host == "127.0.0.1" && origin.port == root.port
    }

    func containsDownload(_ url: URL) -> Bool {
        if contains(url) { return true }
        guard url.scheme == "blob", let nested = URL(string: String(url.absoluteString.dropFirst(5))) else {
            return false
        }
        return contains(nested)
    }
}

// This helper owns the private pipes for the entire App session. EOF on the
// input pipe is also the server's instruction to stop serving this instance.
private final class LocalService {
    private let process = Process()
    private let input = Pipe()
    private let output = Pipe()
    private var header = Data()
    private var finishedHeader = false
    private var stopped = false
    private var deadline: DispatchWorkItem?

    var onAddress: ((ServiceAddress) -> Void)?
    var onFailure: (() -> Void)?

    func start() {
        guard let executable = Bundle.main.url(forAuxiliaryExecutable: "notes-server") else {
            fail()
            return
        }
        process.executableURL = executable
        process.arguments = ["--app"]
        process.standardInput = input
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { self?.fail() }
        }

        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async { self?.consume(data) }
        }

        do {
            try process.run()
            let timeout = DispatchWorkItem { [weak self] in
                guard let self, !self.finishedHeader else { return }
                self.fail()
            }
            deadline = timeout
            DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: timeout)
        } catch {
            fail()
        }
    }

    private func consume(_ data: Data) {
        guard !finishedHeader, !stopped else { return }
        guard !data.isEmpty else { fail(); return }

        if let newline = data.firstIndex(of: 10) {
            header.append(data[..<newline])
            guard header.count <= 1024,
                  let line = String(data: header, encoding: .utf8),
                  let address = ServiceAddress(line) else {
                fail()
                return
            }
            header.removeAll()
            finishedHeader = true
            deadline?.cancel()
            // Keep draining stdout after startup. The native App never logs it.
            onAddress?(address)
        } else {
            header.append(data)
            if header.count > 1024 { fail() }
        }
    }

    private func fail() {
        guard !stopped else { return }
        stop()
        onFailure?()
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        deadline?.cancel()
        header.removeAll()
        output.fileHandleForReading.readabilityHandler = nil
        try? input.fileHandleForWriting.close()
        try? output.fileHandleForReading.close()
    }

    deinit { stop() }
}

private enum NotebookTheme: String {
    case ink, graphite, white, paper, mint, system

    var appearance: NSAppearance? {
        switch self {
        case .system: return nil
        case .ink, .graphite: return NSAppearance(named: .darkAqua)
        default: return NSAppearance(named: .aqua)
        }
    }

    var background: NSColor {
        switch self {
        case .ink: return .init(srgbRed: 24/255, green: 24/255, blue: 24/255, alpha: 1)
        case .graphite: return .init(srgbRed: 41/255, green: 41/255, blue: 41/255, alpha: 1)
        case .white: return .init(srgbRed: 241/255, green: 241/255, blue: 241/255, alpha: 1)
        case .paper: return .init(srgbRed: 238/255, green: 231/255, blue: 219/255, alpha: 1)
        case .mint: return .init(srgbRed: 238/255, green: 243/255, blue: 238/255, alpha: 1)
        case .system:
            return NSColor(name: nil) { appearance in
                appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                    ? NotebookTheme.ink.background : NotebookTheme.white.background
            }
        }
    }
}

private struct EditorPreferences {
    static let keys = ["note-text-sizes", "note-view", "note-order", "show-examples"]
    private static let defaultsKey = "NotebookEditorPreferences"
    private(set) var values: [String: String] = [:]

    init() {
        let saved = UserDefaults.standard.dictionary(forKey: Self.defaultsKey) as? [String: String] ?? [:]
        for (key, value) in saved {
            if let valid = Self.validate(value, for: key) { values[key] = valid }
        }
    }

    private static func validate(_ value: String, for key: String) -> String? {
        switch key {
        case "note-view":
            return ["summary", "compact"].contains(value) ? value : nil
        case "note-order":
            return ["updated", "created", "name"].contains(value) ? value : nil
        case "show-examples":
            return ["yes", "no"].contains(value) ? value : nil
        case "note-text-sizes":
            guard let data = value.data(using: .utf8), data.count <= 256,
                  let sizes = try? JSONDecoder().decode([String: Double].self, from: data) else { return nil }
            for (name, size) in sizes {
                switch name {
                case "sidebar":
                    guard (12...24).contains(size), size.rounded() == size else { return nil }
                case "list":
                    guard (12...24).contains(size), (size * 2).rounded() == size * 2 else { return nil }
                case "body":
                    guard (14...32).contains(size), size.rounded() == size else { return nil }
                default:
                    return nil
                }
            }
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.sortedKeys]
            guard let normalized = try? encoder.encode(sizes) else { return nil }
            return String(data: normalized, encoding: .utf8)
        default:
            return nil
        }
    }

    mutating func receive(_ payload: String) -> Bool {
        guard let data = payload.data(using: .utf8), data.count <= 1024,
              let object = try? JSONSerialization.jsonObject(with: data) as? [Any],
              object.count == 2, let key = object[0] as? String, Self.keys.contains(key) else { return false }
        if object[1] is NSNull {
            guard values.removeValue(forKey: key) != nil else { return false }
        } else {
            guard let value = object[1] as? String, let valid = Self.validate(value, for: key),
                  values[key] != valid else { return false }
            values[key] = valid
        }
        UserDefaults.standard.set(values, forKey: Self.defaultsKey)
        return true
    }
}

private final class LocalNotesApp: NSObject, NSApplicationDelegate, WKNavigationDelegate,
    WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler, NSWindowDelegate {

    private var window: NSWindow!
    private var view: WKWebView!
    private var service: LocalService?
    private var address: ServiceAddress?
    private var initialPageLoaded = false
    private var browserNoticeShown = false
    private var quitToken: UUID?
    private var language = UserDefaults.standard.string(forKey: "NotebookLanguage") == "en" ? "en" : "zh-CN"
    private var theme = NotebookTheme(rawValue: UserDefaults.standard.string(forKey: "NotebookAppearance") ?? "") ?? .ink
    private var editorPreferences = EditorPreferences()

    private func text(_ zh: String, _ en: String) -> String {
        language == "en" ? en : zh
    }

    private var isLocalPage: Bool { address?.contains(view.url) == true }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1400, height: 900)
        let size = NSSize(width: min(screen.width * 0.94, 1340), height: min(screen.height * 0.91, 900))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 750, height: 525)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("TipoNotesLocalMain")

        // The encrypted store is owned by the local server. Use ephemeral
        // WebKit storage so note contents and login sessions never persist here.
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self, name: "tipoLogin")
        view = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.autoresizingMask = [.width, .height]
        view.allowsBackForwardNavigationGestures = false
        window.contentView = view
        applyTheme(theme)
        setupMenu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        startService()
    }

    private func startService() {
        address = nil
        initialPageLoaded = false
        let loading = NSProgressIndicator()
        loading.style = .spinning
        loading.translatesAutoresizingMaskIntoConstraints = false
        loading.startAnimation(nil)
        view.addSubview(loading)
        NSLayoutConstraint.activate([
            loading.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            loading.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])

        let newService = LocalService()
        service = newService
        newService.onAddress = { [weak self, weak newService] location in
            guard let self, let newService, self.service === newService else { return }
            loading.removeFromSuperview()
            self.address = location
            self.installPreferences()
            self.view.load(URLRequest(url: location.initial, cachePolicy: .reloadIgnoringLocalCacheData))
        }
        newService.onFailure = { [weak self, weak newService] in
            guard let self, let newService, self.service === newService else { return }
            loading.removeFromSuperview()
            self.address = nil
            self.service = nil
            self.serverFailed()
        }
        newService.start()
    }

    private func serverFailed() {
        presentRetry(
            text("无法连接本地笔记服务", "Couldn’t connect to the local notes service"),
            details: text("请重新启动本地服务以继续使用。", "Restart the local service to continue."),
            retry: { [weak self] in self?.startService() })
    }

    private func presentRetry(_ title: String, details: String, retry: @escaping () -> Void) {
        guard window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = details
        alert.addButton(withTitle: text("重试", "Retry"))
        alert.addButton(withTitle: text("取消", "Cancel"))
        alert.beginSheetModal(for: window) { answer in
            if answer == .alertFirstButtonReturn { retry() }
        }
    }

    private func applyTheme(_ choice: NotebookTheme) {
        theme = choice
        window.appearance = choice.appearance
        window.backgroundColor = choice.background
        view.underPageBackgroundColor = choice.background
    }

    private func installPreferences() {
        guard let address,
              let valueData = try? JSONEncoder().encode(editorPreferences.values),
              let values = String(data: valueData, encoding: .utf8),
              let keyData = try? JSONEncoder().encode(EditorPreferences.keys),
              let keys = String(data: keyData, encoding: .utf8) else { return }
        // All interpolated preference values come from a fixed vocabulary.
        // The root URL carries no setup fragment.
        let source = """
        if (location.origin + '/' === '\(address.root.absoluteString)') {
            try {
                const store = localStorage;
                const preferences = \(values);
                const keys = new Set(\(keys));
                store.setItem('note-language', '\(language)');
                store.setItem('note-theme', '\(theme.rawValue)');
                for (const [key, value] of Object.entries(preferences)) store.setItem(key, value);
                const nativeSet = Storage.prototype.setItem;
                const nativeRemove = Storage.prototype.removeItem;
                const notify = key => {
                    if (!keys.has(key)) return;
                    try {
                        window.webkit?.messageHandlers?.tipoLogin?.postMessage(
                            'preferences:' + JSON.stringify([key, store.getItem(key)])
                        );
                    } catch {}
                };
                Storage.prototype.setItem = function(key, value) {
                    nativeSet.apply(this, arguments);
                    if (this === store) notify(key);
                };
                Storage.prototype.removeItem = function(key) {
                    nativeRemove.apply(this, arguments);
                    if (this === store) notify(key);
                };
            } catch {}
        }
        """
        let controller = view.configuration.userContentController
        controller.removeAllUserScripts()
        controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard quitToken == nil else { return .terminateLater }
        if browserNoticeShown {
            let token = UUID()
            quitToken = token
            DispatchQueue.main.async { [weak self] in
                guard let self, self.quitToken == token else { return }
                let alert = NSAlert()
                alert.messageText = self.text("退出拾页本地版？", "Quit Tipo Notes Local?")
                alert.informativeText = self.text(
                    "退出应用后，本机浏览器将无法继续连接笔记服务。请先保存浏览器里的笔记。",
                    "Quitting the App will disconnect your local browser from the notes service. Save any edits in the browser first."
                )
                alert.addButton(withTitle: self.text("保持开启", "Keep App Open"))
                alert.addButton(withTitle: self.text("退出", "Quit"))
                self.quitToken = nil
                if alert.runModal() == .alertSecondButtonReturn {
                    self.verifyAndQuit()
                } else {
                    NSApp.reply(toApplicationShouldTerminate: false)
                }
            }
            return .terminateLater
        }
        guard initialPageLoaded || isLocalPage else { return .terminateNow }
        DispatchQueue.main.async { [weak self] in self?.verifyAndQuit() }
        return .terminateLater
    }

    private func verifyAndQuit() {
        guard initialPageLoaded || isLocalPage else {
            NSApp.reply(toApplicationShouldTerminate: true)
            return
        }
        guard isLocalPage else {
            confirmUnverifiedQuit()
            return
        }

        let token = UUID()
        quitToken = token
        view.callAsyncJavaScript("""
            if (typeof window.tipoCanQuit !== 'function') return false;
            return (await window.tipoCanQuit()) === true;
            """, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self, self.quitToken == token else { return }
            self.quitToken = nil
            if case let .success(value) = result, value as? Bool == true {
                NSApp.reply(toApplicationShouldTerminate: true)
            } else {
                self.confirmUnverifiedQuit()
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
            guard let self, self.quitToken == token else { return }
            self.quitToken = nil
            self.confirmUnverifiedQuit()
        }
    }

    private func confirmUnverifiedQuit() {
        let token = UUID()
        quitToken = token
        let alert = NSAlert()
        alert.messageText = text("无法确认所有笔记已经保存", "Couldn’t confirm that all notes were saved")
        alert.informativeText = text(
            "请等待保存完成再退出。强制退出可能丢失尚未保存的修改。",
            "Wait for saving to finish before quitting. Quitting now may lose unsaved changes."
        )
        alert.addButton(withTitle: text("继续使用", "Keep App Open"))
        alert.addButton(withTitle: text("仍然退出", "Quit Anyway"))
        alert.alertStyle = .warning
        alert.buttons[1].hasDestructiveAction = true
        let result = alert.runModal()
        quitToken = nil
        NSApp.reply(toApplicationShouldTerminate: result == .alertSecondButtonReturn)
    }

    func applicationWillTerminate(_ notification: Notification) {
        service?.stop()
    }

    private func setupMenu() {
        window.title = text("拾页本地版", "Tipo Notes Local")
        let root = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            let child = NSMenu(title: title)
            root.addItem(item)
            item.submenu = child
            return child
        }
        func add(_ target: NSMenu, _ title: String, _ key: String, _ selector: Selector,
                 _ modifiers: NSEvent.ModifierFlags = .command, native: Bool = false) {
            let item = NSMenuItem(title: title, action: selector, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            if !native { item.target = self }
            target.addItem(item)
        }

        let app = menu(text("拾页本地版", "Tipo Notes Local"))
        add(app, text("关于拾页本地版", "About Tipo Notes Local"), "",
            #selector(NSApplication.orderFrontStandardAboutPanel(_:)), [], native: true)
        app.addItem(.separator())
        add(app, text("隐藏拾页本地版", "Hide Tipo Notes Local"), "h",
            #selector(NSApplication.hide(_:)), native: true)
        add(app, text("退出拾页本地版", "Quit Tipo Notes Local"), "q",
            #selector(NSApplication.terminate(_:)), native: true)

        let notes = menu(text("笔记", "Notes"))
        add(notes, text("新建笔记", "New Note"), "n", #selector(newNote))
        add(notes, text("搜索笔记", "Search Notes"), "k", #selector(search))
        add(notes, text("保存", "Save"), "s", #selector(save))
        notes.addItem(.separator())
        add(notes, text("导入备份…", "Import Backup…"), "i", #selector(importBackup), [.command, .shift])
        add(notes, text("导出全部笔记…", "Export All Notes…"), "e", #selector(exportAll), [.command, .shift])
        notes.addItem(.separator())
        add(notes, text("在本机浏览器打开…", "Open in Local Browser…"), "o", #selector(openBrowser))
        add(notes, text("锁定笔记", "Lock Notes"), "l", #selector(lockNotes), [.command, .shift])
        add(notes, text("关闭窗口", "Close Window"), "w", #selector(NSWindow.performClose(_:)), native: true)

        let edit = menu(text("编辑", "Edit"))
        for (label, key, selector) in [
            (text("撤销", "Undo"), "z", "undo:"),
            (text("重做", "Redo"), "Z", "redo:"),
            (text("剪切", "Cut"), "x", "cut:"),
            (text("拷贝", "Copy"), "c", "copy:"),
            (text("粘贴", "Paste"), "v", "paste:"),
            (text("全选", "Select All"), "a", "selectAll:")
        ] {
            add(edit, label, key.lowercased(), NSSelectorFromString(selector),
                key == "Z" ? [.command, .shift] : .command, native: true)
        }

        let visual = menu(text("显示", "View"))
        let languageItem = NSMenuItem(title: text("语言", "Language"), action: nil, keyEquivalent: "")
        let languageMenu = NSMenu(title: languageItem.title)
        for (label, code) in [("简体中文", "zh-CN"), ("English", "en")] {
            let item = NSMenuItem(title: label, action: #selector(selectLanguage(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = code
            item.state = language == code ? .on : .off
            languageMenu.addItem(item)
        }
        languageItem.submenu = languageMenu
        visual.addItem(languageItem)
        add(visual, text("外观主题…", "Appearance…"), "", #selector(showThemes), [])
        add(visual, text("字体大小…", "Text Size…"), "", #selector(showTextSize), [])
        add(visual, text("刷新笔记", "Refresh Notes"), "r", #selector(refreshNotes))
        add(visual, text("专注模式", "Focus Mode"), "f", #selector(focus), [.command, .shift])
        add(visual, text("显示或隐藏侧栏", "Show or Hide Sidebar"), "1", #selector(sidebar))
        add(visual, text("进入全屏幕", "Enter Full Screen"), "f",
            #selector(NSWindow.toggleFullScreen(_:)), [.control, .command], native: true)

        let windows = menu(text("窗口", "Window"))
        add(windows, text("最小化", "Minimize"), "m", #selector(NSWindow.performMiniaturize(_:)), native: true)
        NSApp.windowsMenu = windows
        NSApp.mainMenu = root
    }

    private func run(_ command: String, _ value: String = "") {
        guard isLocalPage else { return }
        window.makeKeyAndOrderFront(nil)
        view.callAsyncJavaScript("await window.tipoCommand?.(command, value)",
                                 arguments: ["command": command, "value": value],
                                 in: nil, in: .page, completionHandler: nil)
    }

    @objc private func newNote() { run("new") }
    @objc private func search() { run("search") }
    @objc private func save() { run("sync") }
    @objc private func importBackup() { run("import") }
    @objc private func exportAll() { run("backup") }
    @objc private func showThemes() { run("theme") }
    @objc private func showTextSize() { run("textSize") }
    @objc private func focus() { run("focus") }
    @objc private func sidebar() { run("sidebar") }
    @objc private func refreshNotes() {
        if service == nil {
            startService()
        } else if isLocalPage {
            run("refresh")
        } else if let address, !view.isLoading {
            view.load(URLRequest(url: address.initial, cachePolicy: .reloadIgnoringLocalCacheData))
        }
    }

    private func changeLanguage(_ next: String) {
        guard ["zh-CN", "en"].contains(next), language != next else { return }
        language = next
        UserDefaults.standard.set(next, forKey: "NotebookLanguage")
        installPreferences()
        setupMenu()
    }

    @objc private func selectLanguage(_ item: NSMenuItem) {
        guard let code = item.representedObject as? String else { return }
        changeLanguage(code)
        run("language", code)
    }

    @objc private func lockNotes() {
        guard isLocalPage else { return }
        view.callAsyncJavaScript("await window.tipoLock?.()", arguments: [:], in: nil, in: .page) { [weak self] result in
            if case .failure = result {
                self?.showError(self?.text("无法锁定笔记，请检查保存状态。", "Couldn’t lock notes. Check their save status.") ?? "")
            }
        }
    }

    @objc private func openBrowser() {
        guard let address else {
            showError(text("本地笔记服务尚未就绪。", "The local notes service is not ready yet."))
            return
        }
        if browserNoticeShown {
            NSWorkspace.shared.open(address.root)
            return
        }
        let alert = NSAlert()
        alert.messageText = text("在本机浏览器中使用拾页", "Use Tipo Notes in Your Local Browser")
        alert.informativeText = text(
            "首次安装请先在拾页本地版中设置密码。使用浏览器期间请保持本应用开启，以便本地笔记服务持续运行。",
            "On first use, set your password in Tipo Notes Local. Keep this App running while using the browser so the local notes service stays available."
        )
        alert.addButton(withTitle: text("打开浏览器", "Open Browser"))
        alert.addButton(withTitle: text("取消", "Cancel"))
        alert.beginSheetModal(for: window) { [weak self] answer in
            guard let self, answer == .alertFirstButtonReturn, let root = self.address?.root else { return }
            self.browserNoticeShown = true
            NSWorkspace.shared.open(root)
        }
    }

    private func showError(_ description: String) {
        guard window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = description
        alert.beginSheetModal(for: window)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "tipoLogin", message.webView === view,
              message.frameInfo.isMainFrame, isLocalPage,
              address?.contains(message.frameInfo.securityOrigin) == true,
              let action = message.body as? String else { return }
        switch action {
        case "language:zh-CN", "language:en":
            changeLanguage(String(action.dropFirst(9)))
        case "browser":
            openBrowser()
        default:
            if action.hasPrefix("theme:"), let choice = NotebookTheme(rawValue: String(action.dropFirst(6))) {
                applyTheme(choice)
                UserDefaults.standard.set(choice.rawValue, forKey: "NotebookAppearance")
                installPreferences()
            } else if action.hasPrefix("preferences:"), editorPreferences.receive(String(action.dropFirst(12))) {
                installPreferences()
            }
        }
    }

    private func trustedFrame(_ frame: WKFrameInfo) -> Bool {
        frame.isMainFrame && address?.contains(frame.securityOrigin) == true
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, let address else {
            decisionHandler(.cancel)
            return
        }
        let mainTarget = navigationAction.targetFrame?.isMainFrame
        let trustedSource = trustedFrame(navigationAction.sourceFrame)
        if navigationAction.shouldPerformDownload, trustedSource, address.containsDownload(url) {
            decisionHandler(.download)
            return
        }
        if address.contains(url), mainTarget != nil {
            decisionHandler(.allow)
            return
        }
        if trustedSource, navigationAction.navigationType == .linkActivated,
           mainTarget == nil, ["http", "https"].contains(url.scheme ?? "") {
            decisionHandler(.allow)
            return
        }
        if trustedSource, navigationAction.navigationType == .linkActivated,
           mainTarget == true, ["http", "https"].contains(url.scheme ?? "") {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if trustedFrame(navigationAction.sourceFrame),
           navigationAction.navigationType == .linkActivated,
           let url = navigationAction.request.url, ["http", "https"].contains(url.scheme ?? "") {
            if address?.contains(url) == true {
                webView.load(navigationAction.request)
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard let url = navigationResponse.response.url, address?.contains(url) == true else {
            decisionHandler(.cancel)
            return
        }
        if navigationResponse.response.mimeType == "application/zip" || !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if isLocalPage { initialPageLoaded = true }
    }

    private func retryPage() {
        guard let address else { return }
        presentRetry(text("无法打开本地笔记", "Couldn’t open local notes"),
                     details: text("请检查服务后重试。", "Check the local service and try again.")) { [weak self] in
            guard let self else { return }
            let url = self.initialPageLoaded ? address.root : address.initial
            self.view.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        if code != NSURLErrorCancelled && code != 102 { retryPage() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        if code != NSURLErrorCancelled && code != 102 { retryPage() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { retryPage() }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard isLocalPage, trustedFrame(frame) else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { answer in
            completionHandler(answer == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard let url = response.url, address?.containsDownload(url) == true else {
            completionHandler(nil)
            return
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { answer in
            completionHandler(answer == .OK ? panel.url : nil)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if (error as NSError).code != NSURLErrorCancelled {
            showError(text("下载未完成，请重试。", "The download did not complete. Try again."))
        }
    }
}

@main struct TipoNotesLocalApplication {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = LocalNotesApp()
        app.setActivationPolicy(.regular)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
