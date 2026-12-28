import CryptoKit
import Foundation

/// The vault's files: one per screenshot, plus the recovery file. Everything is written encrypted,
/// to a temporary name first, so a crash never leaves half a file under a real name.
final class VaultStore {
  struct RestoreResult: Equatable {
    var added = 0
    var skipped = 0
    var damaged = 0
  }

  private let items: URL
  private let recovery: URL
  private let codeSeen: URL
  private static let temporary = ".tmp"

  init(directory: URL) throws {
    items = directory.appendingPathComponent("items", isDirectory: true)
    recovery = directory.appendingPathComponent("recovery.key")
    codeSeen = directory.appendingPathComponent("code-seen")
    try FileManager.default.createDirectory(at: items, withIntermediateDirectories: true)
    for name in try FileManager.default.contentsOfDirectory(atPath: items.path)
    where name.hasSuffix(Self.temporary) {
      try? FileManager.default.removeItem(at: items.appendingPathComponent(name))
    }
  }

  /// The recovery file is written last during setup, so without it there is no vault.
  var exists: Bool { FileManager.default.fileExists(atPath: recovery.path) }

  /// Whether the person has confirmed that they saved the recovery code.
  var isCodeSeen: Bool { FileManager.default.fileExists(atPath: codeSeen.path) }

  func setCodeSeen() throws {
    try Data().write(to: codeSeen)
  }

  func saveRecovery(_ data: Data) throws {
    try save(recovery) { try $0.write(contentsOf: data) }
  }

  func readRecovery() throws -> Data {
    try Data(contentsOf: recovery)
  }

  func ids() throws -> [String] {
    try FileManager.default.contentsOfDirectory(atPath: items.path).filter(Self.isId)
  }

  /// Encrypts a picture and reads it back. The original may be deleted once this returns, because
  /// the copy is on disk and known to be complete.
  func add(_ key: SymmetricKey, meta: Data, thumbnail: Data, from source: URL) throws -> String {
    let id = VaultFormat.randomBytes(VaultFormat.idSize)
    let name = id.map { String(format: "%02x", $0) }.joined()
    let input = try Reader(source)
    var hash = SHA256()
    try save(try file(name)) { output in
      let writer = try VaultFormat.ItemWriter(
        key: key, id: id, meta: meta, thumbnail: thumbnail, output: output)
      while try autoreleasepool(invoking: {
        let data = try input.upTo(VaultFormat.chunkSize)
        hash.update(data: data)
        try writer.write(data)
        return !data.isEmpty
      }) {}
      try writer.finish()
    }
    do {
      var copy = SHA256()
      try readContent(key, name) { copy.update(data: $0) }
      guard copy.finalize() == hash.finalize() else { throw VaultFileError.notSaved }
    } catch {
      try? remove(name)
      throw error
    }
    return name
  }

  func readMeta(_ key: SymmetricKey, _ id: String) throws -> (meta: Data, size: Int) {
    let input = try Reader(try file(id))
    let fileSize = input.remaining
    let item = try VaultFormat.openItem(key, input)
    return (item.meta, item.contentSize(fileSize: fileSize))
  }

  func readThumbnail(_ key: SymmetricKey, _ id: String) throws -> Data {
    let input = try Reader(try file(id))
    return try VaultFormat.openItem(key, input).readThumbnail(input)
  }

  func readContent(_ key: SymmetricKey, _ id: String) throws -> Data {
    var content = Data(capacity: try readMeta(key, id).size)
    try readContent(key, id) { content.append($0) }
    return content
  }

  private func readContent(
    _ key: SymmetricKey, _ id: String, to output: (Data) throws -> Void
  ) throws {
    let input = try Reader(try file(id))
    let item = try VaultFormat.openItem(key, input)
    _ = try item.readThumbnail(input)
    try item.readContent(input, to: output)
  }

  func remove(_ id: String) throws {
    let file = try file(id)
    if FileManager.default.fileExists(atPath: file.path) {
      try FileManager.default.removeItem(at: file)
    }
  }

  /// Copies the encrypted files as they are. The recovery code opens them on any phone.
  func writeBackup(to target: URL) throws {
    try Data().write(to: target)
    let output = try FileHandle(forWritingTo: target)
    defer { try? output.close() }
    try VaultFormat.writeBackup(
      recovery: try readRecovery(), items: try ids().map { try file($0) }, to: output)
  }

  private func isIntact(_ key: SymmetricKey, _ id: String) -> Bool {
    (try? readContent(key, id) { _ in }) != nil
  }

  /// Adds the items of a backup, encrypted for this vault. Items that are already here are skipped,
  /// unless they are damaged: then the backup's copy replaces them.
  func restoreBackup(_ key: SymmetricKey, code: String, from source: URL) throws -> RestoreResult {
    let input = try Reader(source)
    let backupKey = try VaultFormat.openRecovery(
      try VaultFormat.readBackupRecovery(input), code: code)
    var result = RestoreResult()
    try VaultFormat.readBackupItems(input) { stream in
      do {
        let item = try VaultFormat.openItem(backupKey, stream)
        let id = item.id.map { String(format: "%02x", $0) }.joined()
        if isIntact(key, id) {
          result.skipped += 1
          return
        }
        let thumbnail = try item.readThumbnail(stream)
        try save(try file(id)) { output in
          let writer = try VaultFormat.ItemWriter(
            key: key, id: item.id, meta: item.meta, thumbnail: thumbnail, output: output)
          try item.readContent(stream, to: writer.write)
          try writer.finish()
        }
        result.added += 1
      } catch let error as VaultFileError where [.damaged, .incomplete, .tooNew].contains(error) {
        result.damaged += 1
      }
    }
    return result
  }

  private static func isId(_ name: String) -> Bool {
    name.count == 32 && name.allSatisfy { $0.isASCII && $0.isHexDigit && !$0.isUppercase }
  }

  private func file(_ id: String) throws -> URL {
    guard Self.isId(id) else { throw VaultFileError.damaged }
    return items.appendingPathComponent(id)
  }

  private func save(_ target: URL, _ body: (FileHandle) throws -> Void) throws {
    let temporary = items.appendingPathComponent(target.lastPathComponent + Self.temporary)
    defer { try? FileManager.default.removeItem(at: temporary) }
    try Data().write(to: temporary)
    let output = try FileHandle(forWritingTo: temporary)
    do {
      try body(output)
      try output.synchronize()
      try output.close()
    } catch {
      try? output.close()
      throw error
    }
    // Replaces the target in one step.
    guard rename(temporary.path, target.path) == 0 else { throw VaultFileError.notSaved }
  }
}
