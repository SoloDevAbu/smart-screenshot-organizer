import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Images that other apps shared with this one. They are not in the photo library, so the app keeps
/// the only copy. The address has no folder in it, because iOS moves the app's folder with updates.
enum ImportedImages {
  static let scheme = "imported://"
  private static let lock = NSLock()
  private static let partialAge: TimeInterval = 3600

  static func directory() throws -> URL { try localOnlyDirectory("imported") }

  /// Every image as a JSON list of [address, received, bytes], the time in milliseconds.
  static func list() throws -> String {
    try lock.withLock {
      let directory = try directory()
      // Without the extension's folder nothing can have been shared.
      if let inbox = try? SharedInbox.directory() { try collect(from: inbox, into: directory) }
      let rows = try files(in: directory).map { file in
        [
          scheme + file.lastPathComponent, Int(modified(file).timeIntervalSince1970 * 1000),
          size(of: file),
        ] as [Any]
      }
      return String(decoding: try JSONSerialization.data(withJSONObject: rows), as: UTF8.self)
    }
  }

  static func file(uri: String) throws -> URL {
    let name = String(uri.dropFirst(scheme.count))
    guard uri.hasPrefix(scheme), !name.isEmpty, !name.contains("/"), !name.hasPrefix(".") else {
      throw ImageError.unsupportedAddress
    }
    return try directory().appendingPathComponent(name)
  }

  static func delete(uris: [String]) throws {
    try lock.withLock {
      for file in try uris.map(file(uri:)) where FileManager.default.fileExists(atPath: file.path) {
        try FileManager.default.removeItem(at: file)
      }
    }
  }

  /// Takes over what the extension received. The name comes from the content, so the same image is
  /// kept once. Moving costs no storage, and after a crash the rest is still in the inbox.
  static func collect(from inbox: URL, into directory: URL) throws {
    try removePartials(in: inbox)
    for file in try files(in: inbox) {
      try autoreleasepool {
        guard let type = imageExtension(file) else {
          try FileManager.default.removeItem(at: file)
          return
        }
        let target = directory.appendingPathComponent("\(try digest(file)).\(type)")
        if FileManager.default.fileExists(atPath: target.path) {
          try FileManager.default.removeItem(at: file)
        } else {
          try FileManager.default.moveItem(at: file, to: target)
        }
      }
    }
  }

  /// "png" for a PNG image, whatever its name says. Nil if it is no image.
  static func imageExtension(_ file: URL) -> String? {
    CGImageSourceCreateWithURL(file as CFURL, nil).flatMap(imageExtension)
  }

  static func imageExtension(_ source: CGImageSource) -> String? {
    guard CGImageSourceGetCount(source) > 0, let type = CGImageSourceGetType(source) as String?
    else { return nil }
    return UTType(type)?.preferredFilenameExtension
  }

  private static func digest(_ file: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: file)
    defer { try? handle.close() }
    var hash = SHA256()
    while try autoreleasepool(invoking: {
      guard let part = try handle.read(upToCount: 1 << 16), !part.isEmpty else { return false }
      hash.update(data: part)
      return true
    }) {}
    return hash.finalize().prefix(16).map { String(format: "%02x", $0) }.joined()
  }

  private static func files(in directory: URL) throws -> [URL] {
    try FileManager.default.contentsOfDirectory(
      at: directory, includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey],
      options: .skipsHiddenFiles)
  }

  /// What is left when iOS ends the extension during a copy.
  private static func removePartials(in inbox: URL) throws {
    for name in try FileManager.default.contentsOfDirectory(atPath: inbox.path)
    where name.hasPrefix(".") {
      let file = inbox.appendingPathComponent(name)
      if modified(file) < Date().addingTimeInterval(-partialAge) {
        try? FileManager.default.removeItem(at: file)
      }
    }
  }

  private static func modified(_ file: URL) -> Date {
    (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
      ?? Date()
  }

  private static func size(of file: URL) -> Int {
    (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
  }
}
