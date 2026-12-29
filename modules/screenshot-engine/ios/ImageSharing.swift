import ExpoModulesCore
import ImageIO
import Photos
import UIKit

/// Hands images to other apps. They are copied to a temporary folder first, one at a time, because
/// other apps cannot open the photo library's own files.
final class ImageSharing: NSObject, UIDocumentPickerDelegate {
  struct Failure: LocalizedError {
    let errorDescription: String?
  }

  /// One at a time: a new one removes what an earlier one left.
  static let queue = DispatchQueue(label: "image-sharing", qos: .userInitiated)

  private struct Copies {
    let files: [URL]
    /// Images that cannot be read now, for example because they are only in iCloud.
    let skipped: Int
  }

  private static var folder: URL {
    FileManager.default.temporaryDirectory.appendingPathComponent("outgoing", isDirectory: true)
  }

  /// Keeps itself alive until the system's file list is closed.
  private static var current: ImageSharing?
  private let onPick: (Bool) -> Void

  private init(onPick: @escaping (Bool) -> Void) {
    self.onPick = onPick
  }

  /// Shows the system's share sheet. Call it on `queue`.
  static func share(_ uris: [String], from context: AppContext?, _ promise: Promise) {
    withCopies(uris, promise) { copies, finish in
      let sheet = UIActivityViewController(activityItems: copies.files, applicationActivities: nil)
      sheet.completionWithItemsHandler = { _, isCompleted, _, _ in finish(isCompleted) }
      try present(sheet, from: context)
    }
  }

  /// Lets the person choose a folder for copies. Call it on `queue`.
  static func export(_ uris: [String], from context: AppContext?, _ promise: Promise) {
    withCopies(uris, promise) { copies, finish in
      // Moves the copies there, so they never take up storage twice.
      let picker = UIDocumentPickerViewController(forExporting: copies.files, asCopy: false)
      let delegate = ImageSharing { isPicked in
        current = nil
        finish(isPicked)
      }
      picker.delegate = delegate
      try present(picker, from: context)
      current = delegate
    }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    onPick(true)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    onPick(false)
  }

  private static func withCopies(
    _ uris: [String], _ promise: Promise,
    show: @escaping (Copies, @escaping (Bool) -> Void) throws -> Void
  ) {
    let copies: Copies
    do {
      copies = try copy(uris)
    } catch {
      removeCopies()
      promise.reject(error)
      return
    }
    let count = copies.files.count
    let result = { (isDone: Bool) in ["count": isDone ? count : 0, "skipped": copies.skipped] }
    if count == 0 {
      promise.resolve(result(false))
      return
    }
    DispatchQueue.main.async {
      var isFinished = false
      do {
        try show(copies) { isDone in
          // Some apps report more than once.
          if isFinished { return }
          isFinished = true
          queue.async(execute: removeCopies)
          promise.resolve(result(isDone))
        }
      } catch {
        queue.async(execute: removeCopies)
        promise.reject(error)
      }
    }
  }

  private static func present(_ controller: UIViewController, from context: AppContext?) throws {
    guard let parent = context?.utilities?.currentViewController() else {
      throw Failure(errorDescription: "The system's list of apps cannot be shown")
    }
    // iPads show it as a bubble, which needs a place to point to.
    if let bubble = controller.popoverPresentationController {
      bubble.sourceView = parent.view
      bubble.sourceRect = CGRect(x: parent.view.bounds.midX, y: parent.view.bounds.midY, width: 0, height: 0)
      bubble.permittedArrowDirections = []
    }
    parent.present(controller, animated: true)
  }

  private static func removeCopies() {
    try? FileManager.default.removeItem(at: folder)
  }

  private static func copy(_ uris: [String]) throws -> Copies {
    removeCopies()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var files: [URL] = []
    var names = Set<String>()
    for uri in uris {
      try autoreleasepool {
        if uri.hasPrefix(ImportedImages.scheme) {
          let source = try ImportedImages.file(uri: uri)
          guard FileManager.default.fileExists(atPath: source.path) else { return }
          let short = String(source.deletingPathExtension().lastPathComponent.prefix(8))
          let target = target("Shared image \(short)", source.pathExtension, &names)
          // On the same disk, iOS shares the storage between both files.
          try FileManager.default.copyItem(at: source, to: target)
          files.append(target)
          return
        }
        // An image that cannot be read is skipped. A copy that cannot be written ends it all.
        guard let data = try? PhotoLibrary.data(uri: uri) else { return }
        let source = CGImageSourceCreateWithData(data as CFData, nil)
        let target = target(
          name(of: uri), source.flatMap(ImportedImages.imageExtension) ?? "png", &names)
        try data.write(to: target)
        files.append(target)
      }
    }
    return Copies(files: files, skipped: uris.count - files.count)
  }

  private static func name(of uri: String) -> String {
    let original = PhotoLibrary.asset(uri: uri)
      .flatMap { PHAssetResource.assetResources(for: $0).first?.originalFilename }
    let name = ((original ?? "") as NSString).deletingPathExtension
      .replacingOccurrences(of: "/", with: "-")
    return name.isEmpty || name.hasPrefix(".") ? "Screenshot" : name
  }

  /// A name that no other copy has. Edited photos all have the same original name.
  private static func target(_ name: String, _ type: String, _ names: inout Set<String>) -> URL {
    var free = "\(name).\(type)"
    var number = 1
    while !names.insert(free.lowercased()).inserted {
      number += 1
      free = "\(name) \(number).\(type)"
    }
    return folder.appendingPathComponent(free)
  }
}
