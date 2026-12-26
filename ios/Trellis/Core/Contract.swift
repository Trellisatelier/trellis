import Foundation
import CryptoKit

enum CompanionError: LocalizedError, Equatable {
    case invalidLink, expired, unavailable, rejected, paused, removed, stale, incompatible, storage
    case message(String)

    var errorDescription: String? {
        switch self {
        case .invalidLink: "Use the iOS pairing link from Settings → Devices in Trellis on your Mac."
        case .expired: "That link has expired. Make a new one on your Mac."
        case .unavailable: "Couldn’t verify or reach your Mac. Keep Trellis open and check your Wi-Fi or Tailscale connection."
        case .rejected: "This link no longer works. Make a new one on your Mac."
        case .paused: "Resume access in Settings → Devices on your Mac."
        case .removed: "This device was removed from your Mac. Pair again to reconnect."
        case .stale: "The project changed. Reopen it before continuing."
        case .incompatible: "This version of Trellis on your Mac isn’t compatible with the app."
        case .storage: "Couldn’t access Keychain. Unlock the device and try again."
        case .message(let text): text
        }
    }
}

func digest(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

struct Invitation: Sendable {
    let code: String
    let pin: String
    let routes: [URL]
    let expiry: Date

    init(_ text: String, now: Date = Date()) throws {
        let raw = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let prefix = "trellis://join#"
        guard raw.utf8.count <= 4096, raw.hasPrefix(prefix),
              let items = URLComponents(string: "?" + raw.dropFirst(prefix.count), encodingInvalidCharacters: false)?.queryItems,
              items.allSatisfy({ ["v", "code", "pin", "until", "at"].contains($0.name) && $0.value != nil })
        else { throw CompanionError.invalidLink }
        func field(_ name: String) throws -> String {
            let values = items.filter { $0.name == name }
            guard values.count == 1, let value = values.first?.value else { throw CompanionError.invalidLink }
            return value
        }
        guard try field("v") == "1" else { throw CompanionError.incompatible }
        pin = try field("pin")
        code = try field("code")
        guard pin.wholeMatch(of: /[0-9a-f]{64}/) != nil, code.wholeMatch(of: /[a-zA-Z0-9_-]{43}/) != nil,
              let millis = Int64(try field("until")), !raw.dropFirst(prefix.count).contains("#")
        else { throw CompanionError.invalidLink }
        expiry = Date(timeIntervalSince1970: Double(millis) / 1000)
        guard expiry > now else { throw CompanionError.expired }
        routes = try Self.validate(items.filter { $0.name == "at" }.compactMap(\.value))
    }

    static func validate(_ origins: [String]) throws -> [URL] {
        guard (1...32).contains(origins.count) else { throw CompanionError.invalidLink }
        return try origins.map { origin in
            guard let url = URL(string: origin, encodingInvalidCharacters: false),
                  let host = url.host, let port = url.port, origin == "https://\(host):\(port)"
            else { throw CompanionError.invalidLink }
            if port == 47630, host.wholeMatch(of: /[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.local/) != nil { return url }
            let octets = host.split(separator: ".").compactMap { UInt8($0) }
            guard octets.count == 4, octets.map(String.init).joined(separator: ".") == host else { throw CompanionError.invalidLink }
            let a = octets[0], b = octets[1]
            if port == 47630 && (a == 10 || a == 192 && b == 168 || a == 172 && (16...31).contains(b)) { return url }
            if port == 80 && a == 100 && (64...127).contains(b) { return url }
            #if TRELLIS_TEST
            if host == "127.0.0.1", (1024...65535).contains(port) { return url }
            #endif
            throw CompanionError.invalidLink
        }
    }
}

struct Pairing: Codable, Sendable {
    let token: String
    let pin: String
    let name: String
    let routes: [URL]
    // Older pairings require the same disclosure as new ones.
    var allowsAIProcessing: Bool?
}
