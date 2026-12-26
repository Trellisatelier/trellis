import SwiftUI

// Apple decides which builds this tester can install. The same link opens Apple's
// TestFlight instructions in Safari if the TestFlight app isn't installed.
enum CompanionUpdates {
    static let testFlight = URL(string: "https://testflight.apple.com/v1/app/6852337401")!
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
            openURL(CompanionUpdates.testFlight) { accepted in failed = !accepted }
        } label: {
            VStack(spacing: 4) {
                Label("Check in TestFlight", systemImage: "arrow.up.forward.app")
                Text("Trellis Companion \(CompanionUpdates.installed)")
                    .font(.footnote).foregroundStyle(Color.primary)
            }
            .frame(minHeight: 44)
        }
        .alert("Couldn’t open TestFlight", isPresented: $failed) {
            Button("OK") {}
        } message: {
            Text("Open TestFlight and select Trellis Companion to check for updates.")
        }
    }
}
