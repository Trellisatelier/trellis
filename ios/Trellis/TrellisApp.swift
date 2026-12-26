import SwiftUI
import WebKit

extension Color {
    static let thread = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.73, green: 0.67, blue: 1, alpha: 1)
            : UIColor(red: 0.34, green: 0.22, blue: 0.76, alpha: 1)
    })
}

@main struct TrellisApp: App {
    @State private var session = Session()
    @Environment(\.scenePhase) private var scene

    var body: some Scene {
        WindowGroup {
            ZStack {
                if let id = session.renderer {
                    Workspace(session: session, id: id)
                        .id(id)
                        .opacity(session.phase == .online ? 1 : 0)
                        .allowsHitTesting(session.phase == .online)
                        .accessibilityHidden(session.phase != .online)
                }
                switch session.phase {
                case .unpaired, .pairing: PairView()
                case .online: EmptyView()
                default: ConnectionView()
                }
            }
            .environment(session)
            .tint(Color.thread)
            .alert("Trellis Companion", isPresented: Binding(get: { session.alert != nil }, set: { if !$0 { session.alert = nil } })) {
                Button("OK") { session.alert = nil }
            } message: { Text(session.alert ?? "") }
            .overlay {
                if scene != .active {
                    Color(uiColor: .systemBackground).ignoresSafeArea()
                        .overlay { Mark().frame(width: 54, height: 54) }
                }
            }
            .onChange(of: session.profile) { old, current in
                if let old, old != current {
                    Task {
                        // WebKit requires the old view to have been released first.
                        for _ in 0..<4 {
                            try? await Task.sleep(for: .milliseconds(500))
                            do { try await WKWebsiteDataStore.remove(forIdentifier: old); return }
                            catch { continue }
                        }
                    }
                }
            }
            .onChange(of: scene, initial: true) { _, phase in
                if phase == .active { session.foreground() }
                if phase == .background { session.background() }
            }
        }
    }
}

struct ForgetButton: View {
    @Environment(Session.self) private var session
    @State private var confirm = false

    var body: some View {
        Button("Forget this Mac", role: .destructive) { confirm = true }
            .confirmationDialog("Forget this Mac?", isPresented: $confirm, titleVisibility: .visible) {
                Button("Forget Mac", role: .destructive) { session.forget() }
            } message: {
                Text("This deletes the pairing on this device. Remove it from Settings → Devices on your Mac too.")
            }
    }
}

private struct ConnectionView: View {
    @Environment(Session.self) private var session

    var body: some View {
        ContentUnavailableView {
            switch session.phase {
            case .paused: Label("Access paused", systemImage: "pause.circle")
            case .update: Label("Update Trellis on your Mac", systemImage: "arrow.down.circle")
            case .locked: Label("Keychain unavailable", systemImage: "lock")
            case .connecting: Label("Connecting to Mac", systemImage: "desktopcomputer")
            default: Label("Mac offline", systemImage: "wifi.slash")
            }
        } description: {
            switch session.phase {
            case .paused: Text(CompanionError.paused.localizedDescription)
            case .update: Text("This app needs the Mac version with shared workspace support. Your pairing is saved. Try again after updating.")
            case .locked: Text(CompanionError.storage.localizedDescription)
            case .connecting: ProgressView()
            default: Text("Keep Trellis open on your Mac and check Wi-Fi or Tailscale. Trellis Companion will retry automatically.")
            }
        } actions: {
            if session.phase != .connecting {
                Button("Try again") { session.reconnect() }.buttonStyle(.borderedProminent)
            }
            CompanionUpdateLink()
            ForgetButton()
        }
    }
}
