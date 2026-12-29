import Foundation

/// Where the share extension leaves images for the app. The extension is a separate program, so the
/// two can only meet in a folder of their app group. Compiled into both.
enum SharedInbox {
  struct Unavailable: LocalizedError {
    var errorDescription: String? { "The folder for shared images is not available" }
  }

  static func directory() throws -> URL {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "SharedAppGroup") as? String,
      let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: group)
    else { throw Unavailable() }
    var directory = container.appendingPathComponent("inbox", isDirectory: true)
    try FileManager.default.createDirectory(
      at: directory, withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    // The images must not get into iCloud or computer backups.
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try directory.setResourceValues(values)
    return directory
  }

  /// The app only sees complete files: a file gets its real name last.
  static func add(to directory: URL, _ write: (URL) throws -> Void) throws {
    let name = UUID().uuidString
    let partial = directory.appendingPathComponent(".\(name)")
    do {
      try write(partial)
      // Copies keep the date of the original, but this is when it was shared.
      try FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: partial.path)
      try FileManager.default.moveItem(at: partial, to: directory.appendingPathComponent(name))
    } catch {
      try? FileManager.default.removeItem(at: partial)
      throw error
    }
  }
}
