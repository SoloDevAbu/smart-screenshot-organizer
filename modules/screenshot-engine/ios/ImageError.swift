import Foundation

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
