import SwiftUI

enum CompanionUpdates {
    static let appStore = URL(string: "https://apps.apple.com/app/id6852337401")!
    static let privacy = URL(string: "https://trellisatelier.com/companion-privacy.html")!
    static let installed: String = {
        let bundle = Bundle.main
        let version = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        let build = bundle.object(forInfoDictionaryKey: "CFBundleVersion") as? String
        return [version, build.map { "(\($0))" }].compactMap { $0 }.joined(separator: " ")
    }()
}

/// Also available when the Mac is unreachable or no pairing exists yet.
struct CompanionUpdateLink: View {
    @Environment(\.openURL) private var openURL
    @State private var failed = false

    var body: some View {
        Button {
            openURL(CompanionUpdates.appStore) { accepted in failed = !accepted }
        } label: {
            VStack(spacing: 4) {
                Label("View in App Store", systemImage: "arrow.up.forward.app")
                Text("Trellis Companion \(CompanionUpdates.installed)")
                    .font(.footnote).foregroundStyle(Color.primary)
            }
            .frame(minHeight: 44)
        }
        .alert("Couldn’t open the App Store", isPresented: $failed) {
            Button("OK") {}
        } message: {
            Text("Search the App Store for Trellis Companion to check for updates.")
        }
    }
}
