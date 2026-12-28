import CryptoKit
import ExpoModulesCore

/// JavaScript reacts to these codes. They are the same on Android.
func vaultError(_ code: String, _ message: String) -> Exception {
  Exception(name: "VaultError", description: message, code: code)
}

func lockedError() -> Exception { vaultError("ERR_VAULT_LOCKED", "The vault is locked") }
func cancelledError() -> Exception { vaultError("ERR_VAULT_CANCELLED", "Cancelled") }
func keyLostError() -> Exception {
  vaultError("ERR_VAULT_KEY_LOST", "The phone's key for this vault is gone")
}

/// Holds the vault key while the vault is open. JavaScript never sees the key.
enum VaultSession {
  static let didLock = Notification.Name("PrivateVaultDidLock")
  private static let mutex = NSLock()
  private static var key: SymmetricKey?
  private static var lockCount = 0

  static var isOpen: Bool {
    mutex.withLock { key != nil }
  }

  /// Take one as soon as the person has confirmed, and pass it to `open`.
  static func ticket() -> Int {
    mutex.withLock { lockCount }
  }

  /// Refuses if the app went to the background since `ticket`, so it never opens unseen.
  static func open(_ vaultKey: SymmetricKey, _ ticket: Int) throws {
    try mutex.withLock {
      guard ticket == lockCount else { throw lockedError() }
      key = vaultKey
    }
  }

  /// CryptoKit wipes the key from memory once the work that still uses it is finished.
  static func lock() {
    let wasOpen = mutex.withLock { () -> Bool in
      lockCount += 1
      defer { key = nil }
      return key != nil
    }
    if wasOpen { NotificationCenter.default.post(name: didLock, object: nil) }
  }

  static func currentKey() throws -> SymmetricKey {
    guard let key = mutex.withLock({ key }) else { throw lockedError() }
    return key
  }
}
