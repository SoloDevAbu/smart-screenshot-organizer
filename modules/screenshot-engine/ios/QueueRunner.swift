import Foundation

/// Works through the queue. The foreground app and the background task share it, one at a time.
enum QueueRunner {
  static let dispatchQueue = DispatchQueue(label: "screenshot-engine", qos: .utility)

  /// `shouldStop` is asked before every image, so an orderly stop never interrupts one.
  static func run(limit: Int = .max, shouldStop: () -> Bool = { false }) throws -> Int {
    let queue = try WorkQueue.shared()
    var finished = 0
    while finished < limit, !shouldStop(), !isTooHot, let claim = try queue.claim() {
      guard let result = result(for: claim) else { continue }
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

  /// What to store, or nil to try this image again.
  private static func result(for claim: WorkQueue.Claim) -> [String: Any]? {
    if claim.attempt > WorkQueue.maxAttempts {
      return ["id": claim.id, "error": "Failed repeatedly"]
    }
    do {
      let image = try ImageProcessor.process(uri: claim.uri)
      return [
        "id": claim.id, "text": image.text, "hash": image.hash,
        "width": image.width, "height": image.height, "error": NSNull(),
      ]
    } catch let error as ImageError {
      return ["id": claim.id, "error": error.localizedDescription]
    } catch {
      return nil
    }
  }

  private static var isTooHot: Bool {
    let state = ProcessInfo.processInfo.thermalState
    return state == .serious || state == .critical
  }
}
