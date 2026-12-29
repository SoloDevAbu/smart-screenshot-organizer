import ExpoModulesCore
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

/// Hands images to other apps, or copies them into a folder that the person chose. Only one image is
/// in memory at a time.
enum ImageSharing {
  struct Failure: LocalizedError {
    let errorDescription: String?
  }

  static let queue = DispatchQueue(label: "image-sharing", qos: .userInitiated)

  private struct Image {
    let data: Data
    /// Without the file extension.
    let name: String
    let type: String
  }

  /// Other apps cannot open the photo library's own files, so they get copies from here.
  private static var folder: URL {
    FileManager.default.temporaryDirectory.appendingPathComponent("outgoing", isDirectory: true)
  }

  /// Copies can only be left when iOS ended the app while they were being shared.
  static func removeCopies() {
    try? FileManager.default.removeItem(at: folder)
  }

  /// Shows the system's share sheet. Call it on `queue`.
  static func share(_ uris: [String], from context: AppContext?, _ promise: Promise) {
    let files: [URL]
    do {
      removeCopies()
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      files = try copy(uris, into: folder)
    } catch {
      removeCopies()
      promise.reject(error)
      return
    }
    let skipped = uris.count - files.count
    if files.isEmpty {
      promise.resolve(["count": 0, "skipped": skipped])
      return
    }
    DispatchQueue.main.async {
      let sheet = UIActivityViewController(activityItems: files, applicationActivities: nil)
      var isFinished = false
      sheet.completionWithItemsHandler = { activity, isCompleted, _, _ in
        // Leaving a chosen app again leads back to the sheet, where another one can be chosen.
        if isFinished || (activity != nil && !isCompleted) { return }
        isFinished = true
        queue.async(execute: removeCopies)
        promise.resolve(["count": isCompleted ? files.count : 0, "skipped": skipped])
      }
      do {
        try present(sheet, from: context)
      } catch {
        queue.async(execute: removeCopies)
        promise.reject(error)
      }
    }
  }

  /// Lets the person choose a folder, and copies the images straight into it. Those that are there
  /// already are left alone, so after an interruption the same export only does the rest.
  static func export(_ uris: [String], from context: AppContext?, _ promise: Promise) {
    DispatchQueue.main.async {
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
      let choice = FolderChoice { chosen in
        guard let chosen else {
          promise.resolve(["count": 0, "skipped": 0])
          return
        }
        queue.async {
          let isOpen = chosen.startAccessingSecurityScopedResource()
          defer { if isOpen { chosen.stopAccessingSecurityScopedResource() } }
          do {
            let count = try copy(uris, into: chosen).count
            promise.resolve(["count": count, "skipped": uris.count - count])
          } catch {
            promise.reject(error)
          }
        }
      }
      picker.delegate = choice
      do {
        try present(picker, from: context)
        FolderChoice.current = choice
      } catch {
        promise.reject(error)
      }
    }
  }

  private static func present(_ controller: UIViewController, from context: AppContext?) throws {
    guard let parent = context?.utilities?.currentViewController() else {
      throw Failure(errorDescription: "The system's window cannot be shown")
    }
    // iPads show it as a bubble, which needs a place to point to.
    if let bubble = controller.popoverPresentationController {
      let bounds = parent.view.bounds
      bubble.sourceView = parent.view
      bubble.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 0, height: 0)
      bubble.permittedArrowDirections = []
    }
    parent.present(controller, animated: true)
  }

  /// Resolves with one file for each image that could be read. A copy that cannot be written ends it.
  private static func copy(_ uris: [String], into folder: URL) throws -> [URL] {
    var files: [URL] = []
    for uri in uris {
      try autoreleasepool {
        guard let image = read(uri) else { return }
        files.append(try write(image, into: folder))
      }
    }
    return files
  }

  /// Nil if the image cannot be read now, for example because it is only in iCloud.
  private static func read(_ uri: String) -> Image? {
    if uri.hasPrefix(ImportedImages.scheme) {
      guard let file = try? ImportedImages.file(uri: uri),
        let data = try? Data(contentsOf: file, options: .mappedIfSafe)
      else { return nil }
      let short = file.deletingPathExtension().lastPathComponent.prefix(8)
      return Image(data: data, name: "Shared image \(short)", type: file.pathExtension)
    }
    guard let data = try? PhotoLibrary.data(uri: uri) else { return nil }
    let source = CGImageSourceCreateWithData(data as CFData, nil)
    let original = PhotoLibrary.asset(uri: uri)
      .flatMap { PHAssetResource.assetResources(for: $0).first?.originalFilename }
    let name = ((original ?? "") as NSString).deletingPathExtension
      .replacingOccurrences(of: "/", with: "-")
    return Image(
      data: data, name: name.isEmpty || name.hasPrefix(".") ? "Screenshot" : name,
      type: source.flatMap(SharedInbox.imageExtension) ?? "png")
  }

  /// Never replaces a file. The same image under the same name is not written again.
  private static func write(_ image: Image, into folder: URL) throws -> URL {
    var number = 1
    while true {
      let name = number == 1 ? image.name : "\(image.name) \(number)"
      let target = folder.appendingPathComponent("\(name).\(image.type)")
      if !FileManager.default.fileExists(atPath: target.path) {
        // Appears under its name only when it is complete.
        try image.data.write(to: target, options: .atomic)
        return target
      }
      if (try? Data(contentsOf: target, options: .mappedIfSafe)) == image.data { return target }
      number += 1
    }
  }
}

/// Reports the folder that the person chose. Nil means cancelled.
private final class FolderChoice: NSObject, UIDocumentPickerDelegate {
  /// The system's window does not keep it alive.
  static var current: FolderChoice?
  private let done: (URL?) -> Void

  init(done: @escaping (URL?) -> Void) {
    self.done = done
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    Self.current = nil
    done(urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    Self.current = nil
    done(nil)
  }
}
