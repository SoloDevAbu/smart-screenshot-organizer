import Foundation
import Photos

/// Finds screenshots in the photo library. Never opens the images themselves, except in `data`.
enum PhotoLibrary {
  static let scheme = "ph://"

  /// The app may not read photos at the moment. This says nothing about a single image.
  struct NoAccess: LocalizedError {
    var errorDescription: String? { "No access to photos" }
  }

  static var canRead: Bool {
    let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    return status == .authorized || status == .limited
  }

  /// Changes whenever any photo is added, changed or deleted. Nil when the library cannot tell.
  static func state() throws -> String? {
    guard canRead else { throw NoAccess() }
    let token = PHPhotoLibrary.shared().currentChangeToken
    let data = try? NSKeyedArchiver.archivedData(withRootObject: token, requiringSecureCoding: true)
    return data?.base64EncodedString()
  }

  /// `items` is every screenshot as a JSON list of [id, taken, modified, width, height, bytes,
  /// volume], times in milliseconds. SQLite reads it as it is, so large libraries cost JavaScript
  /// almost no memory. The size in bytes is null: iOS only tells it when the image is read. Memory
  /// cards and a changing index exist only on Android, so there is one nameless volume.
  static func list() throws -> [String: Any] {
    guard canRead else { throw NoAccess() }
    let options = PHFetchOptions()
    options.predicate = NSPredicate(
      format: "(mediaSubtypes & %d) != 0", PHAssetMediaSubtype.photoScreenshot.rawValue)
    var rows: [String] = []
    PHAsset.fetchAssets(with: .image, options: options).enumerateObjects { asset, _, _ in
      let taken = milliseconds(asset.creationDate ?? asset.modificationDate)
      let modified = milliseconds(asset.modificationDate ?? asset.creationDate)
      // Ids are letters, digits, dashes and slashes, so they need no escaping.
      rows.append(
        "[\"\(asset.localIdentifier)\",\(taken),\(modified),\(asset.pixelWidth),\(asset.pixelHeight),null,\"\"]")
    }
    return ["items": "[\(rows.joined(separator: ","))]", "index": "", "volumes": [""]]
  }

  /// Those of `ids` that are still in the library.
  static func existing(_ ids: [String]) throws -> [String] {
    guard canRead else { throw NoAccess() }
    var found: [String] = []
    PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in
      found.append(asset.localIdentifier)
    }
    return found
  }

  static func asset(uri: String) -> PHAsset? {
    let id = String(uri.dropFirst(scheme.count))
    return PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject
  }

  /// The photo library sometimes never answers a request, and then nothing else could be read.
  struct NoAnswer: LocalizedError {
    var errorDescription: String? { "The photo library did not answer" }
  }

  /// Far longer than reading a file from the phone's own storage takes.
  private static let patience = 30.0

  private final class Answer {
    var data: Data?
    var isInCloud = false
    var problem: Error?
  }

  /// The image file as it looks in the Photos app. Blocks, and never downloads from iCloud. Photos
  /// answers on the main thread, so never call this there.
  static func data(uri: String) throws -> Data {
    dispatchPrecondition(condition: .notOnQueue(.main))
    guard canRead else { throw NoAccess() }
    guard let asset = asset(uri: uri) else { throw ImageError.unsupportedAddress }
    let options = PHImageRequestOptions()
    // A synchronous request cannot be given up.
    options.isSynchronous = false
    options.isNetworkAccessAllowed = false
    options.deliveryMode = .highQualityFormat
    options.version = .current
    let answer = Answer()
    let isAnswered = DispatchSemaphore(value: 0)
    let request = PHImageManager.default().requestImageDataAndOrientation(
      for: asset, options: options
    ) { data, _, _, info in
      answer.data = data
      answer.isInCloud = info?[PHImageResultIsInCloudKey] as? Bool ?? false
      answer.problem = info?[PHImageErrorKey] as? Error
      isAnswered.signal()
    }
    guard isAnswered.wait(timeout: .now() + patience) == .success else {
      PHImageManager.default().cancelImageRequest(request)
      throw NoAnswer()
    }
    if let data = answer.data { return data }
    if answer.isInCloud { throw ImageError.onlyInCloud }
    // The library had a problem, which says nothing about the image. The queue tries again.
    throw answer.problem ?? ImageError.unreadable
  }

  private static func milliseconds(_ date: Date?) -> Int {
    Int(((date?.timeIntervalSince1970 ?? 0) * 1000).rounded())
  }
}
