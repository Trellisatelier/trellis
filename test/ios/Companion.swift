// Compile the app's actual networking, session and model code. Only storage is in memory.
import Foundation

private final class MemoryStore: PairingStore {
    var record: Pairing?
    func read() -> Pairing? { record }
    func save(_ value: Pairing?) { record = value }
}

@main @MainActor struct Companion {
    enum Failure: Error { case unexpectedlyAccepted, timedOut, missingData, badAction }

    static func wait(_ condition: () -> Bool) async throws {
        for _ in 0..<300 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(20))
        }
        throw Failure.timedOut
    }

    static func main() async throws {
        guard let raw = readLine() else { throw Failure.missingData }
        let invite = try Invitation(raw)
        for bad in [raw + "&v=1", raw + "&at=https://example.com:47630", raw + "&pin=0", "https://192.168.1.2/"] {
            do { _ = try Invitation(bad); throw Failure.unexpectedlyAccepted } catch is CompanionError {}
        }
        do { _ = try Invitation(raw, now: invite.expiry); throw Failure.unexpectedlyAccepted } catch CompanionError.expired {}
        do {
            _ = try await Transport.connect(routes: invite.routes, pin: String(repeating: "0", count: 64))
            throw Failure.unexpectedlyAccepted
        } catch CompanionError.unavailable {}

        let store = MemoryStore()
        let client = Session(store: store)
        client.foreground()
        await client.pair(raw, name: "Test iPhone", tablet: false)
        guard client.phase == .consent, client.renderer == nil, store.record?.allowsAIProcessing != true else { throw Failure.badAction }
        client.background()
        client.foreground()
        guard client.phase == .consent else { throw Failure.badAction }
        client.allowAIProcessing()
        guard store.record?.allowsAIProcessing == true else { throw Failure.badAction }
        try await wait { client.phase == .online }
        guard let id = client.renderer else { throw Failure.missingData }
        var events: [String] = []
        client.deliver = { channel, data in events.append(channel + " " + data) }
        let file = URL(fileURLWithPath: CommandLine.arguments[1])
        let remote = try await client.request(id) { try await $0.upload(file) }
        guard remote == "upload-1" else { throw Failure.badAction }
        do {
            _ = try await client.request(id) { try await $0.call("../pair", args: "[]") }
            throw Failure.unexpectedlyAccepted
        } catch CompanionError.incompatible {}
        let answer = try await client.request(id) {
            try await $0.call("addFiles", args: #"[["upload-1"]]"#)
        }
        guard answer.contains(#""$bytes":"AQI=""#) else { throw Failure.missingData }
        try await wait { events.contains(#"talk {"text":"Overview"}"#) }
        client.background()
        guard client.phase == .connecting else { throw Failure.badAction }
        client.foreground()
        try await wait { client.phase == .online && events.contains(#"changed {"revision":2}"#) }
        guard client.renderer == id else { throw Failure.badAction }
        client.background()
        client.discardRenderer(id)
        guard client.renderer == nil, client.deliver == nil else { throw Failure.badAction }
        client.foreground()
        try await wait { client.phase == .online }
        guard let replacement = client.renderer, replacement != id else { throw Failure.badAction }
        client.discardRenderer(id) // A late callback from the previous web view must do nothing.
        guard client.renderer == replacement else { throw Failure.badAction }
        client.discardRenderer(replacement)
        guard let reloaded = client.renderer, reloaded != replacement else { throw Failure.badAction }
        _ = try await client.request(reloaded) { try await $0.call("look", args: "[]") }
        try await wait { client.phase == .unpaired }
        guard client.renderer == nil, store.record == nil else { throw Failure.badAction }
    }
}
