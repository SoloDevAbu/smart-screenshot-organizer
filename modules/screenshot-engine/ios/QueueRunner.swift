import Foundation

/// Works through the queue. The open app and the background task take turns on `dispatchQueue`, so
/// both should use small limits.
enum QueueRunner {
  static let dispatchQueue = DispatchQueue(label: "screenshot-engine", qos: .utility)

  static func run(limit: Int) throws -> Int {
    let queue = try WorkQueue.shared()
    var finished = 0
    while finished < limit, !isTooHot, let claim = try queue.claim() {
      let result: [String: Any]
      do {
        result = try self.result(for: claim)
      } catch let error as PhotoLibrary.NoAccess {
        // All photo access was withdrawn. Keep the queue for when it is granted again.
        try? queue.release(claim)
        throw error
      }
      do {
        let line = try JSONSerialization.data(withJSONObject: result)
        try queue.complete(claim, resultLine: String(decoding: line, as: UTF8.self))
      } catch {
        // Most likely full storage. That is not the image's fault.
        try? queue.release(claim)
        throw error
      }
      finished += 1
    }
    return finished
  }

  /// What to store. Errors other than `ImageError` say nothing about the image, for example when
  /// Vision cannot start. They end the run, and the next run tries again.
  private static func result(for claim: WorkQueue.Claim) throws -> [String: Any] {
    if claim.attempt > WorkQueue.maxAttempts {
      return failure(claim.item, "Failed repeatedly")
    }
    do {
      let image = try ImageProcessor.process(uri: claim.item.uri)
      return [
        "id": claim.item.id, "stamp": claim.item.stamp, "text": image.text, "hash": image.hash,
        "width": image.width, "height": image.height, "byteSize": image.byteSize,
        "error": NSNull(),
      ]
    } catch let error as ImageError {
      return failure(claim.item, error.localizedDescription)
    } catch is PhotoLibrary.NoAnswer where claim.attempt == WorkQueue.maxAttempts {
      // Makes way for the other images. JavaScript tries this one again when the app starts next.
      return failure(claim.item, ImageError.onlyInCloud.localizedDescription)
    }
  }

  private static func failure(_ item: WorkQueue.Item, _ message: String) -> [String: Any] {
    ["id": item.id, "stamp": item.stamp, "error": message]
  }

  private static var isTooHot: Bool {
    let state = ProcessInfo.processInfo.thermalState
    return state == .serious || state == .critical
  }
}
