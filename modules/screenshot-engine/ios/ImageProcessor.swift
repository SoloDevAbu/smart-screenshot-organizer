import CoreGraphics
import Foundation
import ImageIO
import Vision

struct ProcessedImage {
  let text: String
  let hash: String
  let width: Int
  let height: Int
}

enum ImageError: LocalizedError {
  case unsupportedAddress
  case unreadable

  var errorDescription: String? {
    switch self {
    case .unsupportedAddress: return "Image is not available"
    case .unreadable: return "Not a readable image"
    }
  }
}

enum ImageProcessor {
  /// About one 1290 x 2016 screen: 10 MB in memory, and still sharp enough for small text.
  private static let maxPixels = 2_600_000.0

  static func process(uri: String) throws -> ProcessedImage {
    // Frees each image straight away instead of when the whole queue is finished.
    try autoreleasepool {
      guard let url = URL(string: uri), url.isFileURL else { throw ImageError.unsupportedAddress }
      let (image, width, height) = try decode(url)
      return ProcessedImage(
        text: try recognizeText(image), hash: try PerceptualHash.compute(image),
        width: width, height: height)
    }
  }

  /// Shrinks while decoding, so the full-size image never exists in memory.
  private static func decode(_ url: URL) throws -> (CGImage, Int, Int) {
    let uncached = [kCGImageSourceShouldCache: false] as CFDictionary
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, uncached),
      let info = CGImageSourceCopyPropertiesAtIndex(source, 0, uncached) as? [CFString: Any],
      let width = info[kCGImagePropertyPixelWidth] as? Int,
      let height = info[kCGImagePropertyPixelHeight] as? Int,
      width > 0, height > 0
    else { throw ImageError.unreadable }
    let scale = min(1, (maxPixels / (Double(width) * Double(height))).squareRoot())
    let options =
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: max(1, Int(Double(max(width, height)) * scale)),
        kCGImageSourceShouldCacheImmediately: true,
      ] as CFDictionary
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else {
      throw ImageError.unreadable
    }
    return (image, width, height)
  }

  private static func recognizeText(_ image: CGImage) throws -> String {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    // Correction would change order numbers, codes and names.
    request.usesLanguageCorrection = false
    #if targetEnvironment(simulator)
      // The simulator has no Neural Engine and can fail without this.
      request.usesCPUOnly = true
    #endif
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    return (request.results ?? [])
      .compactMap { $0.topCandidates(1).first?.string }
      .joined(separator: "\n")
  }
}

/// Difference hash: the image is averaged down to 9 x 8 grey cells, and each bit says whether a
/// cell is brighter than its right-hand neighbour. Resizing and recompression barely change it.
enum PerceptualHash {
  private static let columns = 9
  private static let rows = 8
  private static let samplesPerCell = 12

  static func compute(_ image: CGImage) throws -> String {
    let width = columns * samplesPerCell
    let height = rows * samplesPerCell
    var pixels = [UInt8](repeating: 0, count: width * height)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
      guard
        let context = CGContext(
          data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8,
          bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(),
          bitmapInfo: CGImageAlphaInfo.none.rawValue)
      else { return false }
      context.interpolationQuality = .medium
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    guard drawn else { throw ImageError.unreadable }

    var cells = [Int](repeating: 0, count: columns * rows)
    for y in 0..<height {
      for x in 0..<width {
        cells[y / samplesPerCell * columns + x / samplesPerCell] += Int(pixels[y * width + x])
      }
    }
    var hash: UInt64 = 0
    for y in 0..<rows {
      for x in 0..<(columns - 1) {
        let brighter = cells[y * columns + x] > cells[y * columns + x + 1]
        hash = hash << 1 | (brighter ? 1 : 0)
      }
    }
    let digits = String(hash, radix: 16)
    return String(repeating: "0", count: 16 - digits.count) + digits
  }
}
