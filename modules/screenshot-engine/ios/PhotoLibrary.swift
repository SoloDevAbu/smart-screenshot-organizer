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

  /// The image file as it looks in the Photos app. Blocks, and never downloads from iCloud.
  static func data(uri: String) throws -> Data {
    guard canRead else { throw NoAccess() }
    guard let asset = asset(uri: uri) else { throw ImageError.unsupportedAddress }
    let options = PHImageRequestOptions()
    options.isSynchronous = true
    options.isNetworkAccessAllowed = false
    options.version = .current
    var result: Data?
    var isInCloud = false
    var problem: Error?
    PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) {
      data, _, _, info in
      result = data
      isInCloud = info?[PHImageResultIsInCloudKey] as? Bool ?? false
      problem = info?[PHImageErrorKey] as? Error
    }
    if let result { return result }
    if isInCloud { throw ImageError.onlyInCloud }
    // The library had a problem, which says nothing about the image. The queue tries again.
    throw problem ?? ImageError.unreadable
  }

  private static func milliseconds(_ date: Date?) -> Int {
    Int(((date?.timeIntervalSince1970 ?? 0) * 1000).rounded())
  }
}
