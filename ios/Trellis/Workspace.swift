import QuickLook
import SwiftUI
import WebKit

struct Workspace: View {
    @Bindable var session: Session
    let id: UUID
    @State private var tools = FileTools()
    @State private var voice = VoiceInput()
    @State private var appearance: ColorScheme?
    @Environment(\.scenePhase) private var scene
    @State private var slow = false

    var body: some View {
        Renderer(session: session, id: id, tools: tools, voice: voice, appearance: $appearance)
            // Let the workspace paint behind the system bars. SwiftUI still handles the keyboard.
            .ignoresSafeArea(.container)
            .preferredColorScheme(session.phase == .online ? appearance : nil)
            .sheet(isPresented: $voice.presented, onDismiss: { if !voice.presented { voice.dismiss() } }) {
                DictationSheet(voice: voice).presentationDetents([.medium, .large])
            }
            .onChange(of: scene) { _, phase in
                if phase == .background { voice.dismiss() }
                else if phase == .inactive { voice.finish() }
            }
            .onChange(of: session.phase) { _, phase in
                guard phase != .online else { return }
                voice.dismiss()
                // Startup calls interrupted by suspension cannot complete on the next connection.
                if !tools.opened { session.discardRenderer(id) }
            }
            .task(id: tools.opened) {
                slow = false
                guard !tools.opened else { return }
                try? await Task.sleep(for: .seconds(20))
                if !Task.isCancelled { slow = true }
            }
            .overlay(alignment: .bottom) {
                if slow && !tools.opened {
                    Button("Reload workspace") { session.reload() }
                        .buttonStyle(.borderedProminent).padding()
                }
            }
            .sheet(isPresented: $tools.picking, onDismiss: { tools.finish([]) }) {
                AttachmentSheet(single: !tools.many, copies: tools.photos, confirm: tools.finish)
                    .presentationDetents([.medium, .large])
            }
            .quickLookPreview($tools.preview)
            .sheet(item: $tools.share, onDismiss: tools.cleanup) { ShareSheet(file: $0.url) }
            .sheet(isPresented: $session.showConnection) {
                NavigationStack {
                    Form {
                        LabeledContent("Mac", value: session.host)
                        LabeledContent("This device", value: session.device)
                        Button("Reconnect") { session.showConnection = false; session.reconnect() }
                        CompanionUpdateLink()
                        Link("Privacy Policy", destination: CompanionUpdates.privacy)
                        ForgetButton()
                    }
                    .navigationTitle("Mac connection")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("Done") { session.showConnection = false } }
                }.presentationDetents([.medium, .large])
            }
            .onChange(of: tools.preview) { _, url in if url == nil { tools.cleanup() } }
    }
}

private struct ShareSheet: UIViewControllerRepresentable {
    let file: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [file], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

@MainActor @Observable private final class FileTools {
    struct File: Identifiable { let url: URL; var id: URL { url } }
    var opened = false
    var photos = PhotoCopies()
    var picking = false
    var many = false
    var preview: URL?
    var share: File?
    private var pending: CheckedContinuation<[URL], Never>?
    private var directory: URL?

    func pick(multiple: Bool) async throws -> [URL] {
        guard pending == nil else { throw CompanionError.unavailable }
        many = multiple
        return await withCheckedContinuation { reply in
            pending = reply
            picking = true
        }
    }

    func finish(_ files: [URL]) {
        pending?.resume(returning: files)
        pending = nil
    }

    func cleanup() {
        if let directory { try? FileManager.default.removeItem(at: directory) }
        directory = nil
    }

    func present(_ bytes: Data, name: String, quickLook: Bool) throws {
        guard directory == nil, !name.isEmpty, name != ".", name != "..",
              !name.contains("/"), !name.contains("\0") else { throw CompanionError.incompatible }
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
        directory = root
        let file = root.appending(component: name)
        do { try bytes.write(to: file, options: [.atomic, .completeFileProtection]) }
        catch { cleanup(); throw error }
        if quickLook { preview = file } else { share = File(url: file) }
    }
}

private struct Renderer: UIViewRepresentable {
    let session: Session
    let id: UUID
    let tools: FileTools
    let voice: VoiceInput
    @Binding var appearance: ColorScheme?

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleAssets(), forURLScheme: "trellis-ui")
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "trellisIOS")
        // Keep language, appearance and reading positions private to the current pairing.
        if let profile = session.profile {
            config.websiteDataStore = WKWebsiteDataStore(forIdentifier: profile)
        } else {
            config.websiteDataStore = .nonPersistent()
        }
        let view = WKWebView(frame: .zero, configuration: config)
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.keyboardDismissMode = .interactive
        view.scrollView.bounces = false
        view.navigationDelegate = context.coordinator
        session.deliver = { [weak view] channel, data in
            view?.callAsyncJavaScript(
                "window.dispatchEvent(new CustomEvent('trellis-event', {detail: {channel, data}}))",
                arguments: ["channel": channel, "data": data], in: nil, in: .page)
        }
        view.load(URLRequest(url: BundleAssets.index))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.stopLoading()
        view.configuration.userContentController.removeScriptMessageHandler(forName: "trellisIOS", contentWorld: .page)
        coordinator.owner.voice.dismiss()
        coordinator.owner.tools.finish([])
        coordinator.owner.tools.cleanup()
    }

    @MainActor final class Coordinator: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
        let owner: Renderer
        init(_ owner: Renderer) { self.owner = owner }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            if action.targetFrame?.isMainFrame == true && url == BundleAssets.index {
                owner.voice.dismiss()
                owner.tools.opened = false
                return .allow
            }
            if action.targetFrame?.isMainFrame == false && url.scheme == "blob" { return .allow }
            if action.navigationType == .linkActivated && action.sourceFrame.isMainFrame {
                _ = try? await visit(url)
            }
            return .cancel
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            owner.session.discardRenderer(owner.id)
        }

        private func visit(_ url: URL) async throws {
            guard ["http", "https"].contains(url.scheme?.lowercased()), url.host != nil,
                  url.user == nil, url.password == nil, await UIApplication.shared.open(url)
            else { throw CompanionError.message("Couldn’t open this link.") }
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
            let session = owner.session, id = owner.id
            guard message.frameInfo.isMainFrame, message.frameInfo.request.url == BundleAssets.index,
                  session.renderer == id, session.phase == .online,
                  let body = message.body as? [String: String] else { return (nil, "Connection unavailable.") }
            do {
                switch body["action"] {
                case "call":
                    let result = try await session.request(id) { transport in
                        try await transport.call(body["method"] ?? "", args: body["args"] ?? "")
                    }
                    return (result, nil)
                case "pick":
                    let files = try await owner.tools.pick(multiple: body["many"] == "true")
                    defer { owner.tools.photos = PhotoCopies() }
                    guard !files.isEmpty else { return ("[]", nil) }
                    let result = try await session.request(id) { transport in
                        var paths: [String] = []
                        for file in files { paths.append(try await transport.upload(file)) }
                        return String(decoding: try JSONEncoder().encode(paths), as: UTF8.self)
                    }
                    return (result, nil)
                case "dictate":
                    let words = await owner.voice.dictate(body["token"] ?? "")
                    guard session.renderer == id, session.phase == .online else { return ("", nil) }
                    return (words, nil)
                case "cancelDictation": owner.voice.cancel(body["token"] ?? "")
                case "opened":
                    owner.tools.opened = true
                    #if DEBUG && TRELLIS_TEST && targetEnvironment(simulator)
                    if ProcessInfo.processInfo.environment["TRELLIS_TEST_PDF"] == "1",
                       let web = message.webView,
                       let url = Bundle.main.url(forResource: "pdf-smoke", withExtension: "js", subdirectory: "Web") {
                        Task {
                            let output = FileManager.default.temporaryDirectory.appending(path: "pdf-smoke.txt")
                            do {
                                let script = try String(contentsOf: url, encoding: .utf8)
                                web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
                                    let status: String
                                    switch result {
                                    case .success(let value): status = value as? String ?? "No result"
                                    case .failure(let error): status = error.localizedDescription
                                    }
                                    try? status.write(to: output, atomically: true, encoding: .utf8)
                                }
                            } catch { try? error.localizedDescription.write(to: output, atomically: true, encoding: .utf8) }
                        }
                    }
                    #endif
                case "appearance":
                    switch body["scheme"] {
                    case "light": owner.appearance = .light
                    case "dark": owner.appearance = .dark
                    default: owner.appearance = nil
                    }
                case "connection": session.showConnection = true
                case "companionVersion": return (CompanionUpdates.installed, nil)
                case "openAppStore": try await visit(CompanionUpdates.appStore)
                case "visit":
                    guard let url = URL(string: body["url"] ?? "") else { throw CompanionError.invalidLink }
                    try await visit(url)
                case "share":
                    try owner.tools.present(Data((body["text"] ?? "").utf8), name: body["name"] ?? "", quickLook: false)
                case "preview":
                    let data = Data(base64Encoded: body["data"] ?? "") ?? Data()
                    let name: String
                    if body["picture"] == "true" && data.starts(with: [0x89, 0x50, 0x4e, 0x47]) { name = "Image.png" }
                    else if body["picture"] == "true" && data.starts(with: [0xff, 0xd8, 0xff]) { name = "Image.jpg" }
                    else if data.starts(with: "%PDF-".utf8) { name = "Document.pdf" }
                    else { throw CompanionError.message("Couldn’t open this file.") }
                    try owner.tools.present(data, name: name, quickLook: true)
                default: throw CompanionError.incompatible
                }
                return ("", nil)
            } catch {
                if ["preview", "share"].contains(body["action"]) {
                    session.alert = error.localizedDescription
                    return ("", nil)
                }
                return (nil, error.localizedDescription)
            }
        }
    }
}

// Serve just the signed renderer bundle. No local HTTP listener or filesystem access from JS.
@MainActor private final class BundleAssets: NSObject, WKURLSchemeHandler {
    static let index = URL(string: "trellis-ui://app/index.html")!
    private let types = ["html": "text/html", "js": "text/javascript", "css": "text/css",
                         "woff2": "font/woff2", "woff": "font/woff", "svg": "image/svg+xml", "png": "image/png"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app",
              url == Self.index || url.path.wholeMatch(of: /\/assets\/[A-Za-z0-9._-]+/) != nil,
              let mime = types[url.pathExtension], let root = Bundle.main.resourceURL,
              let data = try? Data(contentsOf: root.appending(path: "Web" + url.path), options: .mappedIfSafe)
        else { task.didFailWithError(URLError(.fileDoesNotExist)); return }
        task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: nil))
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
