import ExpoModulesCore

struct QueueItem: Record {
  @Field var id: Int = 0
  @Field var stamp: String = ""
  @Field var uri: String = ""
}

public class ScreenshotEngineModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ScreenshotEngine")

    OnCreate {
      ImageSharing.queue.async(execute: ImageSharing.removeCopies)
    }

    AsyncFunction("processImage") { (uri: String) -> [String: Any] in
      let image = try ImageProcessor.process(uri: uri)
      return [
        "text": image.text, "hash": image.hash, "width": image.width, "height": image.height,
      ]
    }.runOnQueue(QueueRunner.dispatchQueue)

    AsyncFunction("getLibraryState") { () -> String? in
      try PhotoLibrary.state()
    }

    AsyncFunction("listScreenshots") { () -> [String: Any] in
      try PhotoLibrary.list()
    }

    AsyncFunction("findExisting") { (assetIds: [String]) -> [String] in
      try PhotoLibrary.existing(assetIds)
    }

    // Not on the queue that all modules share, because a large file takes a moment.
    AsyncFunction("digestFile") { (uri: String) -> String in
      try ImageProcessor.digest(uri: uri)
    }.runOnQueue(DispatchQueue.global(qos: .utility))

    AsyncFunction("listImported") { () -> String in
      try ImportedImages.list()
    }

    AsyncFunction("deleteImported") { (uris: [String]) in
      try ImportedImages.delete(uris: uris)
    }

    AsyncFunction("getImportedFile") { (uri: String) -> String in
      try ImportedImages.file(uri: uri).absoluteString
    }

    AsyncFunction("shareImages") { [weak self] (uris: [String], promise: Promise) in
      ImageSharing.share(uris, from: self?.appContext, promise)
    }.runOnQueue(ImageSharing.queue)

    AsyncFunction("exportImages") { [weak self] (uris: [String], promise: Promise) in
      ImageSharing.export(uris, from: self?.appContext, promise)
    }.runOnQueue(ImageSharing.queue)

    // On this queue no image is in progress.
    AsyncFunction("setQueue") { (items: [QueueItem]) in
      try WorkQueue.shared().replace(items.map { .init(id: $0.id, stamp: $0.stamp, uri: $0.uri) })
    }.runOnQueue(QueueRunner.dispatchQueue)

    AsyncFunction("hasQueuedWork") { () -> Bool in
      try WorkQueue.shared().hasWork()
    }

    AsyncFunction("processPending") { (limit: Int) -> Int in
      try QueueRunner.run(limit: limit)
    }.runOnQueue(QueueRunner.dispatchQueue)

    AsyncFunction("readResults") { (limit: Int) -> [String: Any] in
      let page = try WorkQueue.shared().readResults(limit: limit)
      return ["lines": page.lines, "from": Double(page.from), "to": Double(page.to)]
    }

    AsyncFunction("acknowledgeResults") { (from: Double, to: Double) in
      try WorkQueue.shared().acknowledge(from: UInt64(from), to: UInt64(to))
    }

    AsyncFunction("scheduleBackgroundWork") {
      try BackgroundIndexing.schedule()
    }

    AsyncFunction("cancelBackgroundWork") {
      BackgroundIndexing.cancel()
    }

    AsyncFunction("getDatabaseDirectory") { () -> String in
      try localOnlyDirectory("database").path
    }

    AsyncFunction("getMemoryUsage") { () -> Double in
      memoryFootprint()
    }

    View(ScreenshotImageView.self) {
      Events("onShow", "onFail")
      Prop("uri") { (view: ScreenshotImageView, uri: String) in view.uri = uri }
      Prop("version") { (view: ScreenshotImageView, version: Double) in view.version = version }
      Prop("maxPixels") { (view: ScreenshotImageView, pixels: Double) in view.maxPixels = pixels }
      OnViewDidUpdateProps { (view: ScreenshotImageView) in view.update() }
    }
  }
}

/// The number iOS itself uses when deciding whether an app takes too much memory.
private func memoryFootprint() -> Double {
  var info = task_vm_info_data_t()
  var count = mach_msg_type_number_t(
    MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
  let status = withUnsafeMutablePointer(to: &info) {
    $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
      task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
    }
  }
  return status == KERN_SUCCESS ? Double(info.phys_footprint) : 0
}
