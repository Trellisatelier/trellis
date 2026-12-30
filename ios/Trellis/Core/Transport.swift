import Foundation
import Security

private final class PinnedDelegate: NSObject, URLSessionTaskDelegate {
    let pin: String
    init(_ pin: String) { self.pin = pin }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge)
        async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first,
              digest(SecCertificateCopyData(leaf) as Data) == pin
        else { return (.cancelAuthenticationChallenge, nil) }
        return (.useCredential, URLCredential(trust: trust))
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest)
        async -> URLRequest? { nil }
}

struct Transport: Sendable {
    let origin: URL
    let session: URLSession
    let page: String
    private let token: String?

    private init(origin: URL, pin: String, token: String?, page: String) {
        self.origin = origin
        self.page = page
        self.token = token
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.connectionProxyDictionary = [:]
        config.tlsMinimumSupportedProtocolVersion = .TLSv13
        session = URLSession(configuration: config, delegate: PinnedDelegate(pin), delegateQueue: nil)
    }

    private func request(_ path: String) -> URLRequest {
        var req = URLRequest(url: origin.appending(path: "v1/" + path))
        req.timeoutInterval = path == "web/events" ? 50 : path == "info" ? 5 : 20
        if let token {
            req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            req.setValue(page, forHTTPHeaderField: "X-Trellis-Page")
        }
        return req
    }

    private func check(_ response: URLResponse, pair: Bool = false) throws {
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200 where !pair, 201 where pair: return
        case 401: throw CompanionError.removed
        case 403: throw pair ? CompanionError.rejected : CompanionError.paused
        case 413: throw CompanionError.message("This upload is too large.")
        case 409: throw CompanionError.stale
        default: throw CompanionError.incompatible
        }
    }

    private func fetch<T: Decodable>(_ path: String, body: Data? = nil) async throws -> T {
        var req = request(path)
        if let body {
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = body
        }
        let (data, response) = try await session.data(for: req)
        try check(response, pair: path == "pair")
        return try JSONDecoder().decode(T.self, from: data)
    }

    // Only probe alternate routes with a side-effect-free GET. Never repeat a pairing or a command.
    static func connect(routes: [URL], pin: String, token: String? = nil, page: String = UUID().uuidString) async throws -> Transport {
        struct Info: Decodable { let version: Int }
        for route in try Invitation.validate(routes.map(\.absoluteString)) {
            try Task.checkCancellation()
            let candidate = Transport(origin: route, pin: pin, token: token, page: page)
            do {
                var req = candidate.request("info")
                req.setValue(nil, forHTTPHeaderField: "Authorization")
                let (data, response) = try await candidate.session.data(for: req)
                try candidate.check(response)
                guard try JSONDecoder().decode(Info.self, from: data).version == 1 else { throw CompanionError.incompatible }
                return candidate
            } catch {
                candidate.close()
                if error is CompanionError { throw error }
            }
        }
        throw CompanionError.unavailable
    }

    private struct Record: Decodable {
        let token: String?
        let version: Int
        let name: String
        let routes: [String]
        let features: [String]?

        func pairing(pin: String, previous: String? = nil) throws -> Pairing {
            guard version == 1, let secret = previous ?? token,
                  secret.wholeMatch(of: /[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/) != nil else { throw CompanionError.incompatible }
            return Pairing(token: secret, pin: pin, name: name, routes: try Invitation.validate(routes))
        }
    }

    static func pair(_ invite: Invitation, name: String, tablet: Bool) async throws -> Pairing {
        let mac = try await connect(routes: invite.routes, pin: invite.pin)
        defer { mac.close() }
        guard invite.expiry > Date() else { throw CompanionError.expired }
        let body = ["name": name, "kind": tablet ? "tablet" : "phone", "code": invite.code]
        let record: Record = try await mac.fetch("pair", body: JSONEncoder().encode(body))
        return try record.pairing(pin: invite.pin)
    }

    func refresh(_ saved: Pairing) async throws -> (Pairing, Set<String>) {
        let record: Record = try await fetch("me")
        var current = try record.pairing(pin: saved.pin, previous: saved.token)
        current.allowsAIProcessing = saved.allowsAIProcessing
        return (current, Set(record.features ?? []))
    }

    func upload(_ url: URL) async throws -> String {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let info = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard info.isRegularFile == true, let size = info.fileSize, size <= 50_000_000 else {
            throw CompanionError.message("Choose a file up to 50 MB.")
        }
        var req = request("web/file")
        req.httpMethod = "POST"
        req.timeoutInterval = 90
        req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        req.setValue(url.lastPathComponent.precomposedStringWithCanonicalMapping.addingPercentEncoding(withAllowedCharacters: .alphanumerics), forHTTPHeaderField: "X-Name")
        let (data, response) = try await session.upload(for: req, fromFile: url)
        try check(response)
        let reply = try JSONDecoder().decode(Reply<String>.self, from: data)
        if let error = reply.error { throw CompanionError.message(error) }
        guard let file = reply.value else { throw CompanionError.incompatible }
        return file
    }

    private struct Reply<T: Decodable>: Decodable { let value: T?; let error: String? }

    // Only named remote methods. The renderer never supplies a URL, headers or credentials.
    func call(_ method: String, args: String) async throws -> String {
        guard method.wholeMatch(of: /[a-zA-Z]{1,64}/) != nil else { throw CompanionError.incompatible }
        var req = request("web/api/" + method)
        req.httpMethod = "POST"
        req.timeoutInterval = 120
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = Data(args.utf8)
        let (data, response) = try await session.data(for: req)
        try check(response)
        return String(decoding: data, as: UTF8.self)
    }

    // The Mac sends one JSON line per event. Keep opaque payloads intact for web.ts.
    func listen(_ receive: @Sendable (String, String) async throws -> Void) async throws {
        let (stream, response) = try await session.bytes(for: request("web/events"))
        try check(response)
        guard response.mimeType == "text/event-stream" else { throw CompanionError.incompatible }
        var channel = ""
        for try await line in stream.lines {
            try Task.checkCancellation()
            if line.hasPrefix("event: ") { channel = String(line.dropFirst(7)) }
            guard line.hasPrefix("data: ") else { continue }
            let payload = String(line.dropFirst(6))
            if channel == "access" {
                let message = try JSONDecoder().decode([String: String].self, from: Data(payload.utf8))
                throw message["reason"] == "removed" ? CompanionError.removed : CompanionError.paused
            }
            try await receive(channel, payload)
            channel = ""
        }
        throw CompanionError.unavailable
    }

    func close() { session.invalidateAndCancel() }
}
