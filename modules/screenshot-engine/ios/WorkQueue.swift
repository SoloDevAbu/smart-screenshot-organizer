import Foundation

/// A folder for private data that must never leave the phone, so iCloud and computer backups skip
/// it. Files stay readable while the phone is locked, or background work would fail.
func localOnlyDirectory(_ name: String) throws -> URL {
  let support = try FileManager.default.url(
    for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
  var directory = support.appendingPathComponent(name, isDirectory: true)
  try FileManager.default.createDirectory(
    at: directory, withIntermediateDirectories: true,
    attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
  var values = URLResourceValues()
  values.isExcludedFromBackup = true
  try directory.setResourceValues(values)
  return directory
}

/// A crash-safe queue kept in plain files, so background work never opens the app's database.
///
/// Work is claimed by moving a cursor through `pending`, and results are appended to `results`,
/// which JavaScript reads page by page. Only one line is held in memory at a time. After a crash
/// the same image may be done twice, but none is lost.
final class WorkQueue {
  /// `stamp` goes back with the result, so that a result for an older version can be recognized.
  struct Item: Equatable {
    let id: Int
    let stamp: String
    let uri: String

    init(id: Int, stamp: String, uri: String) {
      self.id = id
      self.stamp = stamp
      self.uri = uri
    }

    init?(line: String) {
      let parts = line.split(separator: "\t", omittingEmptySubsequences: false)
      guard parts.count == 3, let id = Int(parts[0]) else { return nil }
      self.init(id: id, stamp: String(parts[1]), uri: String(parts[2]))
    }

    var line: String { "\(id)\t\(stamp)\t\(uri)" }
  }

  struct Claim {
    let item: Item
    let attempt: Int
    fileprivate let from: UInt64
    fileprivate let to: UInt64
  }

  struct Page {
    let lines: [String]
    let from: UInt64
    let to: UInt64
  }

  struct InvalidAddress: LocalizedError {
    var errorDescription: String? { "Invalid image address" }
  }

  /// An image that has crashed the app this many times is skipped.
  static let maxAttempts = 3
  private static let lock = NSLock()

  private let directory: URL
  private var pending: URL { directory.appendingPathComponent("pending") }
  private var pendingCursor: URL { directory.appendingPathComponent("pending.cursor") }
  private var results: URL { directory.appendingPathComponent("results") }
  private var resultsCursor: URL { directory.appendingPathComponent("results.cursor") }

  init(directory: URL) {
    self.directory = directory
  }

  /// The app's own queue.
  static func shared() throws -> WorkQueue {
    WorkQueue(directory: try localOnlyDirectory("screenshot-engine"))
  }

  /// Replaces the waiting work. Call it only while no image is claimed. A crash in between leaves the
  /// old work, which then starts from the beginning.
  ///
  /// An image that was in progress when the app crashed stays first and keeps its count. Otherwise a
  /// harmful image could crash the app forever, because new screenshots would reset the count.
  func replace(_ items: [Item]) throws {
    if items.contains(where: { item in (item.stamp + item.uri).contains { $0 == "\n" || $0 == "\t" } }) {
      throw InvalidAddress()
    }
    try locked {
      let cursor = readCursor(pendingCursor)
      var ordered = items
      var attempts = 0
      if cursor.attempts > 0, let (line, _) = try readLine(pending, at: cursor.offset),
        let crashed = Item(line: line), let index = ordered.firstIndex(of: crashed)
      {
        ordered.insert(ordered.remove(at: index), at: 0)
        attempts = cursor.attempts
      }
      try remove(pendingCursor)
      let lines = ordered.map { $0.line + "\n" }.joined()
      try Data(lines.utf8).write(to: pending, options: .atomic)
      if attempts > 0 { try writeCursor(pendingCursor, offset: 0, attempts: attempts) }
    }
  }

  func hasWork() -> Bool {
    locked { readCursor(pendingCursor).offset < size(of: pending) }
  }

  /// The next image, or nil when the queue is empty. `attempt` grows when earlier tries crashed.
  func claim() throws -> Claim? {
    try locked {
      while true {
        let cursor = readCursor(pendingCursor)
        guard let (line, end) = try readLine(pending, at: cursor.offset) else {
          // The cursor goes first: a crash in between then repeats work instead of losing it.
          try remove(pendingCursor)
          try remove(pending)
          return nil
        }
        guard let item = Item(line: line) else {
          try writeCursor(pendingCursor, offset: end, attempts: 0)
          continue
        }
        let attempt = cursor.attempts + 1
        try writeCursor(pendingCursor, offset: cursor.offset, attempts: attempt)
        return Claim(item: item, attempt: attempt, from: cursor.offset, to: end)
      }
    }
  }

  func complete(_ claim: Claim, resultLine: String) throws {
    try locked {
      try append(resultLine + "\n", to: results)
      try writeCursor(pendingCursor, offset: claim.to, attempts: 0)
    }
  }

  /// Gives the image back after an orderly stop, which must not count as a crash.
  func release(_ claim: Claim) throws {
    try locked {
      try writeCursor(pendingCursor, offset: claim.from, attempts: claim.attempt - 1)
    }
  }

  func readResults(limit: Int) throws -> Page {
    try locked {
      let from = readCursor(resultsCursor).offset
      var lines: [String] = []
      var to = from
      while lines.count < limit, let (line, end) = try readLine(results, at: to) {
        lines.append(line)
        to = end
      }
      return Page(lines: lines, from: from, to: to)
    }
  }

  func acknowledge(from: UInt64, to: UInt64) throws {
    try locked {
      guard readCursor(resultsCursor).offset == from else { return }
      if to >= size(of: results) {
        try remove(resultsCursor)
        try remove(results)
      } else {
        try writeCursor(resultsCursor, offset: to, attempts: 0)
      }
    }
  }

  // MARK: - Files

  private func locked<T>(_ body: () throws -> T) rethrows -> T {
    Self.lock.lock()
    defer { Self.lock.unlock() }
    return try body()
  }

  private func size(of file: URL) -> UInt64 {
    let attributes = try? FileManager.default.attributesOfItem(atPath: file.path)
    return (attributes?[.size] as? NSNumber)?.uint64Value ?? 0
  }

  private func remove(_ file: URL) throws {
    if FileManager.default.fileExists(atPath: file.path) {
      try FileManager.default.removeItem(at: file)
    }
  }

  private func append(_ text: String, to file: URL) throws {
    if !FileManager.default.fileExists(atPath: file.path) {
      try Data().write(to: file)
    }
    let handle = try FileHandle(forUpdating: file)
    defer { try? handle.close() }
    // A crash can leave half a line behind. Drop it, or it would merge with the next one.
    var end = try handle.seekToEnd()
    while end > 0 {
      try handle.seek(toOffset: end - 1)
      if try handle.read(upToCount: 1)?.first == Self.newline { break }
      end -= 1
    }
    try handle.truncate(atOffset: end)
    try handle.seek(toOffset: end)
    try handle.write(contentsOf: Data(text.utf8))
  }

  /// The line starting at `offset` and where the next one starts. Nil if no complete line is left.
  private func readLine(_ file: URL, at offset: UInt64) throws -> (String, UInt64)? {
    guard offset < size(of: file) else { return nil }
    let handle = try FileHandle(forReadingFrom: file)
    defer { try? handle.close() }
    try handle.seek(toOffset: offset)
    var line = Data()
    while let chunk = try handle.read(upToCount: 4096), !chunk.isEmpty {
      if let end = chunk.firstIndex(of: Self.newline) {
        line.append(chunk[chunk.startIndex..<end])
        return (String(decoding: line, as: UTF8.self), offset + UInt64(line.count) + 1)
      }
      line.append(chunk)
    }
    return nil
  }

  private static let newline = UInt8(ascii: "\n")

  private func readCursor(_ file: URL) -> (offset: UInt64, attempts: Int) {
    let parts = ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: " ")
    guard parts.count == 2, let offset = UInt64(parts[0]), let attempts = Int(parts[1]) else {
      return (0, 0)
    }
    return (offset, attempts)
  }

  private func writeCursor(_ file: URL, offset: UInt64, attempts: Int) throws {
    try Data("\(offset) \(attempts)".utf8).write(to: file, options: .atomic)
  }
}
