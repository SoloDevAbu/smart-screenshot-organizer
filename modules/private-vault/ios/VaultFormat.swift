import CryptoKit
import Foundation

enum VaultFileError: LocalizedError, Equatable {
  case damaged
  case incomplete
  case notABackup
  case tooNew
  case wrongRecoveryCode
  case notSaved

  var errorDescription: String? {
    switch self {
    case .damaged: return "Damaged vault file"
    case .incomplete: return "The file is incomplete"
    case .notABackup: return "This is not a vault backup"
    case .tooNew: return "Made by a newer version of the app"
    case .wrongRecoveryCode: return "This recovery code does not match"
    case .notSaved: return "The encrypted copy is not complete"
    }
  }
}

/// The encrypted file formats. `VaultFormat.kt` implements the same ones and describes them, so a
/// backup made on one system opens on the other: change both together, and raise `version`.
enum VaultFormat {
  static let version: UInt8 = 1
  static let keySize = 32
  static let idSize = 16
  static let chunkSize = 64 * 1024
  private static let saltSize = 16
  private static let tagSize = 16
  private static let headerSize = 4 + 1 + idSize + saltSize + 4 + 4
  private static let maxMeta = 64 * 1024
  private static let maxThumbnail = 1024 * 1024
  private static let codeLetters = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
  private static let codeSize = 28
  static let recoverySize = 4 + 1 + saltSize + keySize + tagSize + codeSize + tagSize

  fileprivate enum Section: UInt8 {
    case meta = 1
    case thumbnail = 2
    case content = 3
  }

  static func randomBytes(_ count: Int) -> Data {
    SymmetricKey(size: .init(bitCount: count * 8)).withUnsafeBytes { Data($0) }
  }

  // MARK: - Items

  /// The opened start of an item. Its pictures are read separately, so lists stay fast.
  struct Item {
    let id: Data
    let meta: Data
    fileprivate let header: Data
    fileprivate let thumbnailSize: Int
    fileprivate let cipher: SectionCipher

    /// Reads on from where `openItem` stopped.
    func readThumbnail(_ input: Reader) throws -> Data {
      try cipher.open(.thumbnail, 0, true, header, input.exactly(thumbnailSize + tagSize))
    }

    /// Decrypts the picture piece by piece. A failure can come after some output was written, so
    /// callers must throw that output away.
    func readContent(_ input: Reader, to output: (Data) throws -> Void) throws {
      let sealedSize = chunkSize + tagSize
      var current = try input.upTo(sealedSize)
      var index: UInt32 = 0
      while true {
        let isDone = try autoreleasepool { () -> Bool in
          let next = current.count == sealedSize ? try input.upTo(sealedSize) : Data()
          try output(cipher.open(.content, index, next.isEmpty, header, current))
          current = next
          return next.isEmpty
        }
        if isDone { return }
        index += 1
      }
    }

    /// Size of the decrypted picture in a file of `fileSize` bytes.
    func contentSize(fileSize: Int) -> Int {
      let sealed = fileSize - headerSize - meta.count - thumbnailSize - 2 * tagSize
      let chunks = (sealed + chunkSize + tagSize - 1) / (chunkSize + tagSize)
      return max(0, sealed - chunks * tagSize)
    }
  }

  /// Encrypts a picture as it is written, one chunk in memory at a time. The item is only complete
  /// after `finish`.
  final class ItemWriter {
    private let output: FileHandle
    private let header: Data
    private let cipher: SectionCipher
    private var pending = Data()
    private var index: UInt32 = 0

    init(key: SymmetricKey, id: Data, meta: Data, thumbnail: Data, output: FileHandle) throws {
      guard id.count == idSize, meta.count <= maxMeta, thumbnail.count <= maxThumbnail else {
        throw VaultFileError.damaged
      }
      let salt = randomBytes(saltSize)
      let sizes = bigEndian(UInt32(meta.count)) + bigEndian(UInt32(thumbnail.count))
      header = magic("V") + id + salt + sizes
      cipher = SectionCipher(derive(key, salt, "sso-vault item"))
      self.output = output
      try output.write(contentsOf: header)
      try output.write(contentsOf: cipher.seal(.meta, 0, true, header, meta))
      try output.write(contentsOf: cipher.seal(.thumbnail, 0, true, header, thumbnail))
    }

    func write(_ data: Data) throws {
      pending.append(data)
      // Only when more follows, because the last chunk is marked as the last.
      while pending.count > chunkSize {
        try flush(Data(pending.prefix(chunkSize)), isLast: false)
        pending = Data(pending.dropFirst(chunkSize))
      }
    }

    func finish() throws {
      try flush(pending, isLast: true)
      pending = Data()
    }

    private func flush(_ chunk: Data, isLast: Bool) throws {
      try output.write(contentsOf: cipher.seal(.content, index, isLast, header, chunk))
      index += 1
    }
  }

  static func openItem(_ key: SymmetricKey, _ input: Reader) throws -> Item {
    let header = try input.exactly(headerSize)
    try checkMagic(header, "V")
    let id = header.subdata(in: 5..<21)
    let salt = header.subdata(in: 21..<37)
    let metaSize = Int(number(header.subdata(in: 37..<41)))
    let thumbnailSize = Int(number(header.subdata(in: 41..<45)))
    guard metaSize <= maxMeta, thumbnailSize <= maxThumbnail else { throw VaultFileError.damaged }
    let cipher = SectionCipher(derive(key, salt, "sso-vault item"))
    let meta = try cipher.open(.meta, 0, true, header, input.exactly(metaSize + tagSize))
    return Item(id: id, meta: meta, header: header, thumbnailSize: thumbnailSize, cipher: cipher)
  }

  // MARK: - Recovery

  static func newRecoveryCode() -> String {
    String(randomBytes(codeSize).map { codeLetters[Int($0 & 31)] })
  }

  /// Accepts spaces, dashes, small letters, and the letters people confuse with digits.
  private static func normalize(_ code: String) -> Data {
    let replaced = code.uppercased().map { letter -> Character in
      switch letter {
      case "O": return "0"
      case "I", "L": return "1"
      default: return letter
      }
    }
    return Data(String(replaced.filter(codeLetters.contains)).utf8)
  }

  static func writeRecovery(_ key: SymmetricKey, code: String) throws -> Data {
    let salt = randomBytes(saltSize)
    let header = magic("K") + salt
    let codeBytes = normalize(code)
    guard codeBytes.count == codeSize else { throw VaultFileError.wrongRecoveryCode }
    let codeCipher = SectionCipher(derive(SymmetricKey(data: codeBytes), salt, "sso-vault recovery"))
    let keyCipher = SectionCipher(derive(key, salt, "sso-vault code"))
    let keyBytes = key.withUnsafeBytes { Data($0) }
    var recovery = header
    recovery.append(try codeCipher.seal(.meta, 0, true, header, keyBytes))
    recovery.append(try keyCipher.seal(.meta, 0, true, header, codeBytes))
    return recovery
  }

  static func openRecovery(_ recovery: Data, code: String) throws -> SymmetricKey {
    let (header, salt) = try recoveryHeader(recovery)
    let sealed = recovery.subdata(in: header.count..<(header.count + keySize + tagSize))
    let codeBytes = normalize(code)
    guard codeBytes.count == codeSize else { throw VaultFileError.wrongRecoveryCode }
    let cipher = SectionCipher(derive(SymmetricKey(data: codeBytes), salt, "sso-vault recovery"))
    do {
      return SymmetricKey(data: try cipher.open(.meta, 0, true, header, sealed))
    } catch VaultFileError.damaged {
      throw VaultFileError.wrongRecoveryCode
    }
  }

  /// Lets an unlocked vault show its recovery code again.
  static func readRecoveryCode(_ recovery: Data, _ key: SymmetricKey) throws -> String {
    let (header, salt) = try recoveryHeader(recovery)
    let sealed = recovery.subdata(in: (header.count + keySize + tagSize)..<recovery.count)
    let cipher = SectionCipher(derive(key, salt, "sso-vault code"))
    return String(decoding: try cipher.open(.meta, 0, true, header, sealed), as: UTF8.self)
  }

  private static func recoveryHeader(_ recovery: Data) throws -> (Data, Data) {
    guard recovery.count == recoverySize else { throw VaultFileError.damaged }
    try checkMagic(recovery, "K")
    let size = 5 + saltSize
    return (recovery.subdata(in: 0..<size), recovery.subdata(in: 5..<size))
  }

  // MARK: - Backups

  /// The items are already encrypted, so this only copies them.
  static func writeBackup(recovery: Data, items: [URL], to output: FileHandle) throws {
    try output.write(contentsOf: magic("B") + recovery)
    for url in items {
      let input = try Reader(url)
      // An empty file holds nothing, and its size would read as the end of the backup.
      if input.remaining == 0 { continue }
      try output.write(contentsOf: bigEndian(UInt64(input.remaining)))
      while try autoreleasepool(invoking: {
        let data = try input.upTo(chunkSize)
        try output.write(contentsOf: data)
        return !data.isEmpty
      }) {}
    }
    try output.write(contentsOf: bigEndian(UInt64(0)))
  }

  /// The recovery part of a backup. `readBackupItems` continues from there.
  static func readBackupRecovery(_ input: Reader) throws -> Data {
    let start = try input.upTo(5)
    guard start.count == 5 else { throw VaultFileError.notABackup }
    try checkMagic(start, "B")
    return try input.exactly(recoverySize)
  }

  /// Calls `body` with a reader for exactly one item, which it may leave half read.
  static func readBackupItems(_ input: Reader, _ body: (Reader) throws -> Void) throws {
    while true {
      let size = number(try input.exactly(8))
      if size == 0 { return }
      guard size <= UInt64(input.remaining) else { throw VaultFileError.incomplete }
      let item = input.part(Int(size))
      try body(item)
      try input.skip(past: item)
    }
  }

  // MARK: - Building blocks

  /// Encrypts the parts of one file. The nonce says which part it is and whether it is the last.
  fileprivate struct SectionCipher {
    private let key: SymmetricKey

    init(_ key: SymmetricKey) {
      self.key = key
    }

    func seal(
      _ section: Section, _ index: UInt32, _ isLast: Bool, _ header: Data, _ data: Data
    ) throws -> Data {
      let box = try AES.GCM.seal(
        data, using: key, nonce: try nonce(section, index, isLast), authenticating: header)
      return box.ciphertext + box.tag
    }

    func open(
      _ section: Section, _ index: UInt32, _ isLast: Bool, _ header: Data, _ data: Data
    ) throws -> Data {
      guard data.count >= tagSize else { throw VaultFileError.damaged }
      let box = try AES.GCM.SealedBox(
        nonce: try nonce(section, index, isLast), ciphertext: data.dropLast(tagSize),
        tag: data.suffix(tagSize))
      guard let opened = try? AES.GCM.open(box, using: key, authenticating: header) else {
        throw VaultFileError.damaged
      }
      return opened
    }

    private func nonce(_ section: Section, _ index: UInt32, _ isLast: Bool) throws -> AES.GCM.Nonce {
      var bytes = Data([section.rawValue])
      bytes.append(Data(count: 6))
      bytes.append(bigEndian(index))
      bytes.append(isLast ? 1 : 0)
      return try AES.GCM.Nonce(data: bytes)
    }
  }

  private static func derive(_ secret: SymmetricKey, _ salt: Data, _ purpose: String) -> SymmetricKey {
    HKDF<SHA256>.deriveKey(
      inputKeyMaterial: secret, salt: salt, info: Data(purpose.utf8), outputByteCount: keySize)
  }

  private static func bigEndian<T: FixedWidthInteger>(_ value: T) -> Data {
    withUnsafeBytes(of: value.bigEndian) { Data($0) }
  }

  private static func number(_ bytes: Data) -> UInt64 {
    bytes.reduce(0) { $0 << 8 | UInt64($1) }
  }

  private static func magic(_ kind: String) -> Data {
    Data("SSO\(kind)".utf8) + [version]
  }

  private static func checkMagic(_ data: Data, _ kind: String) throws {
    let expected = magic(kind)
    guard data.prefix(4) == expected.prefix(4) else {
      throw kind == "B" ? VaultFileError.notABackup : VaultFileError.damaged
    }
    guard data[data.startIndex + 4] == version else { throw VaultFileError.tooNew }
  }
}

/// Reads a file, or one part of it, from front to back.
final class Reader {
  private let handle: FileHandle
  private let end: UInt64
  private var offset: UInt64

  convenience init(_ url: URL) throws {
    let handle = try FileHandle(forReadingFrom: url)
    let end = try handle.seekToEnd()
    try handle.seek(toOffset: 0)
    self.init(handle, from: 0, to: end)
  }

  private init(_ handle: FileHandle, from offset: UInt64, to end: UInt64) {
    self.handle = handle
    self.offset = offset
    self.end = end
  }

  var remaining: Int { Int(end - offset) }

  /// Fewer bytes than asked for only at the end.
  func upTo(_ count: Int) throws -> Data {
    let wanted = min(count, remaining)
    var data = Data()
    while data.count < wanted {
      guard let more = try handle.read(upToCount: wanted - data.count), !more.isEmpty else {
        throw VaultFileError.incomplete
      }
      data.append(more)
    }
    offset += UInt64(wanted)
    return data
  }

  func exactly(_ count: Int) throws -> Data {
    guard remaining >= count else { throw VaultFileError.incomplete }
    return try upTo(count)
  }

  /// The next `count` bytes as a reader of their own.
  func part(_ count: Int) -> Reader {
    Reader(handle, from: offset, to: offset + UInt64(count))
  }

  func skip(past part: Reader) throws {
    try handle.seek(toOffset: part.end)
    offset = part.end
  }
}
