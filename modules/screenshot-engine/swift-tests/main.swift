// Run with scripts/ci/test-swift.sh. Checks how shared images get from the extension to the app.
import CoreGraphics
import Foundation
import ImageIO

func check(_ condition: Bool, _ message: String, line: Int = #line) {
  if condition { return }
  print("FAILED (line \(line)): \(message)")
  exit(1)
}

let files = FileManager.default
let folder = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
let inbox = folder.appendingPathComponent("inbox")
let images = folder.appendingPathComponent("images")
for directory in [inbox, images] {
  try files.createDirectory(at: directory, withIntermediateDirectories: true)
}
defer { try? files.removeItem(at: folder) }

func names(_ directory: URL) throws -> [String] {
  try files.contentsOfDirectory(atPath: directory.path).sorted()
}

func png(gray: CGFloat) -> Data {
  let context = CGContext(
    data: nil, width: 4, height: 4, bitsPerComponent: 8, bytesPerRow: 4,
    space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  context.setFillColor(gray: gray, alpha: 1)
  context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
  let data = NSMutableData()
  let output = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
  CGImageDestinationAddImage(output, context.makeImage()!, nil)
  CGImageDestinationFinalize(output)
  return data as Data
}

func receive(_ data: Data) throws {
  try SharedInbox.add(to: inbox) { try data.write(to: $0) }
}

// The same image is kept once, and something else than an image is not kept.
try receive(png(gray: 0))
try receive(png(gray: 0))
try receive(png(gray: 1))
try Data("no image".utf8).write(to: inbox.appendingPathComponent("text"))
try ImportedImages.collect(from: inbox, into: images)
let kept = try names(images)
check(kept.count == 2 && kept.allSatisfy { $0.count == 36 && $0.hasSuffix(".png") }, "\(kept)")
check(try names(inbox).isEmpty, "The inbox is not empty")

// Receiving a kept image again changes nothing.
try receive(png(gray: 1))
try ImportedImages.collect(from: inbox, into: images)
check(try names(images) == kept, "An image is there twice")

check((try? receive(Data("no image".utf8))) == nil, "Something else than an image was accepted")

// A copy that failed leaves nothing. One that is still being written is left alone, until it is old.
struct Stop: Error {}
try? SharedInbox.add(to: inbox) { try Data([1]).write(to: $0); throw Stop() }
check(try names(inbox).isEmpty, "A failed copy is still there")
let partial = inbox.appendingPathComponent(".partial")
try png(gray: 0).write(to: partial)
try ImportedImages.collect(from: inbox, into: images)
check(try names(inbox) == [".partial"], "A copy in progress was touched")
try files.setAttributes([.modificationDate: Date().addingTimeInterval(-7200)], ofItemAtPath: partial.path)
try ImportedImages.collect(from: inbox, into: images)
check(try names(inbox).isEmpty, "An old partial copy is still there")

// Addresses cannot leave the folder.
for address in ["imported://../a.png", "imported://", "imported://.a", "file:///a.png"] {
  check((try? ImportedImages.file(uri: address)) == nil, "\(address) was accepted")
}
print("Shared images: all checks passed")
