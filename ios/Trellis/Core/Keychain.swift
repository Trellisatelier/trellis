import Foundation
import Security

protocol PairingStore {
    func read() throws -> Pairing?
    func save(_ pairing: Pairing?) throws
}

struct Keychain: PairingStore {
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "org.trellis.companion",
         kSecAttrAccount as String: "paired-mac"]
    }

    func read() throws -> Pairing? {
        var request = query
        request[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data,
              let pairing = try? JSONDecoder().decode(Pairing.self, from: data)
        else { throw CompanionError.storage }
        return pairing
    }

    func save(_ pairing: Pairing?) throws {
        guard let pairing else {
            let status = SecItemDelete(query as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw CompanionError.storage }
            return
        }
        let values: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(pairing),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let update = SecItemUpdate(query as CFDictionary, values as CFDictionary)
        if update == errSecItemNotFound {
            let insert = query.merging(values) { _, new in new }
            guard SecItemAdd(insert as CFDictionary, nil) == errSecSuccess else { throw CompanionError.storage }
        } else if update != errSecSuccess { throw CompanionError.storage }
    }
}
