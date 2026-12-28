import CryptoKit
import ExpoModulesCore
import LocalAuthentication
import Security

/// The vault key in the Keychain. The phone's secure hardware only releases it after Face ID,
/// Touch ID or the passcode, so skipping the app's lock screen gains nothing.
///
/// New faces and fingerprints do not matter to it. It never leaves this iPhone, not even in a
/// backup, so on a new phone the recovery code is needed.
enum DeviceKey {
  private static var query: [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "private-vault",
      kSecAttrAccount: "vault-key",
    ]
  }

  static var canAuthenticate: Bool {
    LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
  }

  /// Blocks while the person answers, so call it off the main thread. Returns the ticket that
  /// opens the vault.
  static func save(_ key: SymmetricKey, reason: String) throws -> Int {
    _ = try confirm(reason)
    let ticket = VaultSession.ticket()
    guard
      let access = SecAccessControlCreateWithFlags(
        nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .userPresence, nil)
    else { throw storageError(errSecParam) }
    var item = query
    item[kSecAttrAccessControl] = access
    item[kSecValueData] = key.withUnsafeBytes { Data($0) }
    // The Keychain survives deleting the app, so an old key may still be there.
    SecItemDelete(query as CFDictionary)
    let status = SecItemAdd(item as CFDictionary, nil)
    guard status == errSecSuccess else { throw storageError(status) }
    return ticket
  }

  /// Blocks like `save`. Throws `keyLostError` if only the recovery code can help.
  static func load(reason: String) throws -> (key: SymmetricKey, ticket: Int) {
    var search = query
    search[kSecUseAuthenticationContext] = try confirm(reason)
    let ticket = VaultSession.ticket()
    search[kSecReturnData] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(search as CFDictionary, &result)
    switch status {
    case errSecSuccess:
      guard let data = result as? Data, data.count == VaultFormat.keySize else {
        throw keyLostError()
      }
      return (SymmetricKey(data: data), ticket)
    case errSecItemNotFound, errSecAuthFailed:
      throw keyLostError()
    case errSecUserCanceled:
      throw cancelledError()
    default:
      throw storageError(status)
    }
  }

  private static func confirm(_ reason: String) throws -> LAContext {
    let context = LAContext()
    let answered = DispatchSemaphore(value: 0)
    var failure: Error?
    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { isConfirmed, error in
      failure = isConfirmed ? nil : (error ?? LAError(.authenticationFailed))
      answered.signal()
    }
    answered.wait()
    guard let failure else { return context }
    switch (failure as? LAError)?.code {
    case .userCancel, .appCancel, .systemCancel:
      throw cancelledError()
    default:
      throw vaultError("ERR_VAULT_AUTHENTICATION", failure.localizedDescription)
    }
  }

  private static func storageError(_ status: OSStatus) -> Exception {
    let reason = SecCopyErrorMessageString(status, nil) as String? ?? "Error \(status)"
    return vaultError("ERR_VAULT_STORAGE", "Could not use the Keychain. \(reason)")
  }
}
