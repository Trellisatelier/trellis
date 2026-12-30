import Foundation
import Observation

@MainActor @Observable final class Session {
    enum Phase: Equatable { case unpaired, pairing, consent, connecting, online, paused, offline, locked, update }
    private(set) var phase = Phase.unpaired
    // A resumed seat keeps the same web view, including unfinished edits and scroll position.
    private(set) var renderer: UUID?
    private(set) var profile: UUID?
    @ObservationIgnored var deliver: ((String, String) async -> Void)?
    var showConnection = false
    private(set) var host = ""
    private(set) var device = ""
    var alert: String?

    @ObservationIgnored private var connection: Transport?
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var epoch = 0
    @ObservationIgnored private let store: PairingStore
    private var page = UUID().uuidString
    private var active = false
    private let uncertain = "The connection ended before your Mac confirmed the action. Check the project before trying again."

    init(store: PairingStore = Keychain()) { self.store = store }

    func foreground() {
        guard !active else { return }
        active = true
        #if DEBUG && TRELLIS_TEST && targetEnvironment(simulator)
        if phase == .unpaired, let link = ProcessInfo.processInfo.environment["TRELLIS_TEST_INVITATION"] {
            task = Task {
                await pair(link, name: "Simulator", tablet: false)
                allowAIProcessing()
            }
            return
        }
        #endif
        reconnect()
    }

    func background() {
        active = false
        if phase == .pairing { return } // let a single pending exchange finish saving its credential
        disconnect()
        if phase == .online { phase = .connecting }
    }

    private func disconnect() {
        epoch += 1
        task?.cancel()
        task = nil
        connection?.close()
        connection = nil
    }

    private func clearRenderer() {
        renderer = nil
        deliver = nil
        showConnection = false
    }

    // A replacement web view must wait for a live bridge before it can request its initial state.
    func discardRenderer(_ id: UUID) {
        guard renderer == id else { return }
        clearRenderer()
        if phase == .online { renderer = UUID() }
    }

    func forget() {
        disconnect()
        clearRenderer()
        profile = nil
        page = UUID().uuidString
        host = ""
        device = ""
        do { try store.save(nil); phase = .unpaired }
        catch { phase = .locked }
    }

    func pair(_ text: String, name: String, tablet: Bool) async {
        guard phase == .unpaired else { return }
        phase = .pairing
        do {
            let invite = try Invitation(text)
            let record = try await Transport.pair(invite, name: name, tablet: tablet)
            try store.save(record)
            phase = .connecting
            if active { reconnect() }
        } catch {
            phase = .unpaired
            alert = (error as? CompanionError)?.localizedDescription
                ?? "Pairing wasn’t confirmed. Check Devices on your Mac, remove any incomplete pairing, and make a new link."
        }
    }

    func reload() {
        clearRenderer()
        reconnect()
    }

    func allowAIProcessing() {
        guard phase == .consent else { return }
        do {
            guard var saved = try store.read() else { phase = .unpaired; return }
            saved.allowsAIProcessing = true
            try store.save(saved)
            reconnect()
        } catch { phase = .locked }
    }

    func reconnect() {
        guard phase != .pairing else { return }
        disconnect()
        do {
            guard let saved = try store.read() else { clearRenderer(); phase = .unpaired; return }
            let identifier = String(saved.token.prefix(36))
            profile = identifier == "00000000-0000-0000-0000-000000000000" ? nil : UUID(uuidString: identifier)
            device = saved.name
            guard saved.allowsAIProcessing == true else {
                clearRenderer()
                phase = .consent
                return
            }
            phase = .connecting
            let ticket = epoch
            task = Task { await maintain(saved, ticket: ticket) }
        } catch { clearRenderer(); phase = .locked }
    }

    private func maintain(_ initial: Pairing, ticket initialEpoch: Int) async {
        var next = initialEpoch
        var saved = initial
        var delay = 2
        while epoch == next && active {
            let ticket = next
            do {
                let transport = try await Transport.connect(routes: saved.routes, pin: saved.pin, token: saved.token, page: page)
                guard ticket == epoch else { transport.close(); return }
                connection = transport
                defer { transport.close() }
                let (current, supported) = try await transport.refresh(saved)
                try Task.checkCancellation()
                if current.routes != saved.routes || current.name != saved.name { try store.save(current) }
                guard supported.contains("web-ui-v1") else {
                    connection = nil
                    clearRenderer()
                    phase = .update
                    return
                }
                saved = current
                device = current.name
                host = transport.origin.host ?? ""
                try await transport.listen { channel, payload in
                    try await self.receive(channel, payload, ticket: ticket)
                }
            } catch {
                guard ticket == epoch else { return }
                // An automatic retry also invalidates pending replies from the old transport.
                epoch += 1
                next = epoch
                connection = nil
                if phase == .online { delay = 2 }
                if handleAccess(error) { return }
                phase = .offline
                try? await Task.sleep(for: .seconds(delay))
                delay = min(delay * 2, 30)
            }
        }
    }

    private func handleAccess(_ error: Error) -> Bool {
        switch error as? CompanionError {
        case .paused: clearRenderer(); disconnect(); phase = .paused
        case .removed: forget(); alert = CompanionError.removed.localizedDescription
        case .storage: clearRenderer(); disconnect(); phase = .locked
        default: return false
        }
        return true
    }

    private func receive(_ channel: String, _ payload: String, ticket: Int) async throws {
        guard ticket == epoch else { throw CancellationError() }
        if channel == "hello" {
            let hello = try JSONDecoder().decode([String: Bool].self, from: Data(payload.utf8))
            if renderer == nil || hello["fresh"] == true {
                clearRenderer()
                renderer = UUID()
            }
            phase = .online
        } else if ["ready", "changed", "all", "talk"].contains(channel) {
            await deliver?(channel, payload)
        }
    }

    func request(_ id: UUID, perform: (Transport) async throws -> String) async throws -> String {
        guard id == renderer, phase == .online, let connection else { throw CompanionError.unavailable }
        let ticket = epoch
        do {
            let result = try await perform(connection)
            guard ticket == epoch, renderer == id else { throw CompanionError.stale }
            return result
        } catch {
            if epoch == ticket && !handleAccess(error) {
                if case CompanionError.stale = error { reconnect() }
                if error is URLError { reconnect(); throw CompanionError.message(uncertain) }
            }
            throw error
        }
    }
}
