import ExpoModulesCore

/// Shows one vault picture. It is decrypted in memory only, and dropped as soon as the vault locks.
final class VaultImageView: ExpoView {
  let onFail = EventDispatcher()
  var itemId = ""
  var isFull = false

  /// Clips the picture. React Native masks an image view that is directly inside its own view to the
  /// size it has at first, which is nothing, so the picture would stay invisible.
  private let frameView = UIView()
  private let image = UIImageView()
  private var work: Operation?
  private var loaded: (id: String, isFull: Bool)?

  /// One full picture at a time, and two small ones.
  private static let fullQueue = queue(1)
  private static let thumbnailQueue = queue(2)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    frameView.clipsToBounds = true
    frameView.addSubview(image)
    addSubview(frameView)
    NotificationCenter.default.addObserver(
      self, selector: #selector(vaultDidLock), name: VaultSession.didLock, object: nil)
  }

  deinit {
    work?.cancel()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    frameView.frame = bounds
    image.frame = frameView.bounds
  }

  func update() {
    if let loaded, loaded.id == itemId, loaded.isFull == isFull { return }
    clear()
    let (id, isFull) = (itemId, isFull)
    loaded = (id, isFull)
    image.contentMode = isFull ? .scaleAspectFit : .scaleAspectFill
    let operation = BlockOperation()
    operation.addExecutionBlock { [weak self, weak operation] in
      guard operation?.isCancelled == false else { return }
      let result = Result { try Self.decrypt(id, isFull: isFull) }
      DispatchQueue.main.async {
        guard let self, let operation, self.work === operation else { return }
        self.work = nil
        switch result {
        case .success(let picture):
          if VaultSession.isOpen { self.image.image = picture }
        case .failure:
          self.onFail()
        }
      }
    }
    work = operation
    (isFull ? Self.fullQueue : Self.thumbnailQueue).addOperation(operation)
  }

  private func clear() {
    work?.cancel()
    work = nil
    loaded = nil
    image.image = nil
  }

  private static func decrypt(_ id: String, isFull: Bool) throws -> UIImage {
    try autoreleasepool {
      let key = try VaultSession.currentKey()
      let store = try PrivateVaultModule.store()
      return try VaultImages.decode(
        isFull ? store.readContent(key, id) : store.readThumbnail(key, id))
    }
  }

  private static func queue(_ limit: Int) -> OperationQueue {
    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = limit
    queue.qualityOfService = .userInitiated
    return queue
  }

  @objc private func vaultDidLock() {
    if Thread.isMainThread {
      clear()
    } else {
      DispatchQueue.main.async { self.clear() }
    }
  }
}
