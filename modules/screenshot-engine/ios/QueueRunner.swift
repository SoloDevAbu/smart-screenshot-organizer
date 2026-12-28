import Foundation

/// Works through the queue. The foreground app and the background task share it, one at a time.
enum QueueRunner {
  static let dispatchQueue = DispatchQueue(label: "screenshot-engine", qos: .utility)

  /// `shouldStop` is asked before every image, so an orderly stop never interrupts one.
  static func run(shouldStop: () -> Bool = { false }) throws -> Int {
    let queue = try WorkQueue.shared()
    var finished = 0
    while !shouldStop(), !isTooHot, let claim = try queue.claim() {
      var result: [String: Any] = ["id": claim.id]
      do {
        if claim.attempt > WorkQueue.maxAttempts {
          result["error"] = "Skipped after repeated crashes"
        } else {
          let image = try ImageProcessor.process(uri: claim.uri)
          result["text"] = image.text
          result["hash"] = image.hash
          result["width"] = image.width
          result["height"] = image.height
          result["error"] = NSNull()
        }
      } catch {
        result = ["id": claim.id, "error": error.localizedDescription]
      }
      let line = try JSONSerialization.data(withJSONObject: result)
      try queue.complete(claim, resultLine: String(decoding: line, as: UTF8.self))
      finished += 1
    }
    return finished
  }

  private static var isTooHot: Bool {
    let state = ProcessInfo.processInfo.thermalState
    return state == .serious || state == .critical
  }
}
