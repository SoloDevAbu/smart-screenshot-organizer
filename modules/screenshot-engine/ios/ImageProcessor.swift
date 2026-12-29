import CoreGraphics
import CryptoKit
import Foundation
import ImageIO
import Vision

struct ProcessedImage {
  let text: String
  let hash: String
  let width: Int
  let height: Int
  let byteSize: Int
}

enum ImageError: LocalizedError {
  case unsupportedAddress
  case unreadable
  case onlyInCloud

  var errorDescription: String? {
    switch self {
    case .unsupportedAddress: return "Image is not available"
    case .unreadable: return "Not a readable image"
    // JavaScript knows this text: it is the one failure that can go away by itself.
    case .onlyInCloud: return "Only in iCloud"
    }
  }
}

enum ImageProcessor {
  /// About one 1290 x 2016 screen: 10 MB in memory, and still sharp enough for small text.
  private static let maxPixels = 2_600_000.0
  /// Scrolling screenshots are decoded once and then read strip by strip.
  private static let maxTallPixels = 30_000_000.0
  /// Taller than any phone screen, so it is a scrolling screenshot.
  private static let maxRatio = 2.6
  /// More than two lines of large text, so every line is complete in at least one strip.
  private static let stripOverlap = 200
  /// Two readings of the same line differ by less than this many rows.
  private static let stripMargin = 16
  /// Too small for Vision, and so for any text.
  private static let minSide = 32

  /// Throws `ImageError` if this is not a usable image. Takes `file://` and `ph://` addresses.
  static func process(uri: String) throws -> ProcessedImage {
    // Frees each image straight away instead of when the whole queue is finished.
    try autoreleasepool {
      let decoded = try decode(uri: uri, maxPixels: maxPixels, maxTallPixels: maxTallPixels)
      return ProcessedImage(
        text: try readText(decoded.image), hash: try PerceptualHash.compute(decoded.image),
        width: decoded.width, height: decoded.height, byteSize: decoded.byteSize)
    }
  }

  /// SHA-256 of the image file. Never downloads one from iCloud.
  static func digest(uri: String) throws -> String {
    try autoreleasepool {
      SHA256.hash(data: try file(uri: uri)).map { String(format: "%02x", $0) }.joined()
    }
  }

  private static func file(uri: String) throws -> Data {
    if uri.hasPrefix(PhotoLibrary.scheme) { return try PhotoLibrary.data(uri: uri) }
    guard let url = URL(string: uri), url.isFileURL else { throw ImageError.unsupportedAddress }
    guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else {
      throw ImageError.unreadable
    }
    return data
  }

  /// Shrinks while decoding, so the full-size image never exists in memory.
  static func decode(
    uri: String, maxPixels: Double, maxTallPixels: Double
  ) throws -> (image: CGImage, width: Int, height: Int, byteSize: Int) {
    let data = try file(uri: uri)
    let uncached = [kCGImageSourceShouldCache: false] as CFDictionary
    guard
      let source = CGImageSourceCreateWithData(data as CFData, uncached),
      let info = CGImageSourceCopyPropertiesAtIndex(source, 0, uncached) as? [CFString: Any],
      var width = info[kCGImagePropertyPixelWidth] as? Int,
      var height = info[kCGImagePropertyPixelHeight] as? Int,
      width > 0, height > 0
    else { throw ImageError.unreadable }
    // Orientations 5 to 8 are turned by 90 degrees. Decoding applies that, the stored size does not.
    if let orientation = info[kCGImagePropertyOrientation] as? Int, orientation >= 5 {
      swap(&width, &height)
    }
    let limit = Double(height) > maxRatio * Double(width) ? maxTallPixels : maxPixels
    let scale = min(1, (limit / (Double(width) * Double(height))).squareRoot())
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
    return (image, width, height, data.count)
  }

  private static func readText(_ image: CGImage) throws -> String {
    if min(image.width, image.height) < minSide { return "" }
    let stripHeight = max(Int(maxPixels) / image.width, 2 * stripOverlap)
    var lines: [(text: String, middle: Int)] = []
    for strip in split(height: image.height, stripHeight: stripHeight, overlap: stripOverlap) {
      let area = CGRect(x: 0, y: strip.rows.lowerBound, width: image.width, height: strip.rows.count)
      let found = try autoreleasepool {
        guard let part = image.cropping(to: area) else { throw ImageError.unreadable }
        return try recognize(part)
      }
      // The same line can be measured a few rows apart in two strips, so near a border both may
      // offer it, and the repeat is dropped.
      let owned = (strip.owned.lowerBound - stripMargin)..<(strip.owned.upperBound + stripMargin)
      let new = found.map { line in
        (text: line.text, middle: strip.rows.lowerBound + Int(line.middle * Double(strip.rows.count)))
      }.filter { line in
        owned.contains(line.middle)
          && !lines.contains { $0.text == line.text && abs($0.middle - line.middle) <= stripMargin }
      }
      lines += new
    }
    return lines.map(\.text).joined(separator: "\n")
  }

  /// Overlapping strips of a tall image. Every row is owned by exactly one strip.
  static func split(
    height: Int, stripHeight: Int, overlap: Int
  ) -> [(rows: Range<Int>, owned: Range<Int>)] {
    var strips: [(rows: Range<Int>, owned: Range<Int>)] = []
    var top = 0
    while true {
      let bottom = min(height, top + stripHeight)
      let isLast = bottom == height
      let ownedTop = top == 0 ? 0 : top + overlap / 2
      let ownedBottom = isLast ? height : bottom - (overlap - overlap / 2)
      strips.append((top..<bottom, ownedTop..<ownedBottom))
      if isLast { return strips }
      top = bottom - overlap
    }
  }

  /// `middle` is the line's vertical centre, from 0 at the top to 1 at the bottom.
  private static func recognize(_ image: CGImage) throws -> [(text: String, middle: Double)] {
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
    return (request.results ?? []).compactMap { result in
      guard let text = result.topCandidates(1).first?.string else { return nil }
      return (text, 1 - Double(result.boundingBox.midY))
    }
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
