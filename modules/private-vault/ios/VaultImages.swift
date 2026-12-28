import CoreGraphics
import ExpoModulesCore
import ImageIO
import UniformTypeIdentifiers

/// Decodes pictures no larger than they are shown, so the full size never exists in memory.
enum VaultImages {
  struct Preview {
    let thumbnail: Data
    let width: Int
    let height: Int
    let type: String
  }

  private static let thumbnailWidth = 360
  private static let thumbnailHeight = 640
  private static let maxWidth = 1600
  private static let maxPixels = 8_000_000.0
  private static let uncached = [kCGImageSourceShouldCache: false] as CFDictionary

  /// A small JPEG for the grid. Tall pictures keep only their top.
  static func preview(_ url: URL) throws -> Preview {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, uncached) else {
      throw unreadable()
    }
    let (image, width, height) = try decode(source, maxWidth: thumbnailWidth)
    let top = CGRect(x: 0, y: 0, width: image.width, height: min(image.height, thumbnailHeight))
    let output = NSMutableData()
    guard
      let part = image.cropping(to: top),
      let target = CGImageDestinationCreateWithData(
        output, UTType.jpeg.identifier as CFString, 1, nil)
    else { throw unreadable() }
    CGImageDestinationAddImage(
      target, part, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
    guard CGImageDestinationFinalize(target) else { throw unreadable() }
    let type = CGImageSourceGetType(source).flatMap { UTType($0 as String) }
    return Preview(
      thumbnail: output as Data, width: width, height: height,
      type: type?.preferredMIMEType ?? "image/png")
  }

  static func decode(_ data: Data) throws -> UIImage {
    guard let source = CGImageSourceCreateWithData(data as CFData, uncached) else {
      throw unreadable()
    }
    return UIImage(cgImage: try decode(source, maxWidth: maxWidth).image)
  }

  private static func decode(
    _ source: CGImageSource, maxWidth: Int
  ) throws -> (image: CGImage, width: Int, height: Int) {
    guard
      let info = CGImageSourceCopyPropertiesAtIndex(source, 0, uncached) as? [CFString: Any],
      var width = info[kCGImagePropertyPixelWidth] as? Int,
      var height = info[kCGImagePropertyPixelHeight] as? Int,
      width > 0, height > 0
    else { throw unreadable() }
    // Orientations 5 to 8 are turned by 90 degrees. Decoding applies that, the stored size does not.
    if let orientation = info[kCGImagePropertyOrientation] as? Int, orientation >= 5 {
      swap(&width, &height)
    }
    let pixels = Double(width) * Double(height)
    let scale = min(1, Double(maxWidth) / Double(width), (maxPixels / pixels).squareRoot())
    let options =
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: max(1, Int(Double(max(width, height)) * scale)),
        kCGImageSourceShouldCacheImmediately: true,
      ] as CFDictionary
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else {
      throw unreadable()
    }
    return (image, width, height)
  }

  private static func unreadable() -> Exception {
    vaultError("ERR_VAULT_IMAGE", "Not a readable image")
  }
}
