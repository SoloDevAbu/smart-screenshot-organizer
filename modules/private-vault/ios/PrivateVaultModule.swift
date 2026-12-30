import CryptoKit
import ExpoModulesCore
import Photos
import UniformTypeIdentifiers

public class PrivateVaultModule: Module {
  /// Runs one thing at a time. Waiting for Face ID here does not hold up the rest of the app.
  private let queue = DispatchQueue(label: "private-vault", qos: .userInitiated)
  /// For quick answers. Expo's own queue is shared by all modules, so listing a large photo library
  /// there would hold up the vault's first screen, and locking it.
  private let quickQueue = DispatchQueue(label: "private-vault-quick", qos: .userInitiated)
  private var picker: FilePicker?
  private var lockObserver: NSObjectProtocol?
  /// Copies whose originals may still be there, so taking them back loses nothing. Only for `queue`.
  private var undoable = Set<String>()

  private static let storeLock = NSLock()
  private static var sharedStore: VaultStore?

  /// Unreadable while the phone is locked, and left out of iCloud and computer backups.
  static func store() throws -> VaultStore {
    try storeLock.withLock {
      if let sharedStore { return sharedStore }
      let support = try FileManager.default.url(
        for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      var directory = support.appendingPathComponent("vault", isDirectory: true)
      try FileManager.default.createDirectory(
        at: directory, withIntermediateDirectories: true,
        attributes: [.protectionKey: FileProtectionType.complete])
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
      let store = try VaultStore(directory: directory)
      sharedStore = store
      return store
    }
  }

  public func definition() -> ModuleDefinition {
    Name("PrivateVault")
    Events("onLock")

    OnCreate {
      lockObserver = NotificationCenter.default.addObserver(
        forName: VaultSession.didLock, object: nil, queue: nil
      ) { [weak self] _ in self?.sendEvent("onLock") }
      // What is left when iOS ended the app during an export or a restore.
      queue.async(execute: Self.removeBackupCopies)
    }
    OnDestroy {
      VaultSession.lock()
      if let lockObserver { NotificationCenter.default.removeObserver(lockObserver) }
    }
    OnAppEntersBackground { VaultSession.lock() }

    AsyncFunction("getStatus") { () -> [String: Bool] in
      [
        "exists": try Self.store().exists,
        "isCodeSeen": try Self.store().isCodeSeen,
        "isOpen": VaultSession.isOpen,
        "canAuthenticate": DeviceKey.canAuthenticate,
      ]
    }.runOnQueue(quickQueue)

    AsyncFunction("create") { (reason: String) -> String in
      let store = try Self.store()
      if store.exists { throw vaultError("ERR_VAULT_EXISTS", "There is already a vault") }
      let key = SymmetricKey(size: .bits256)
      let ticket = try DeviceKey.save(key, reason: reason)
      let code = VaultFormat.newRecoveryCode()
      try store.saveRecovery(try VaultFormat.writeRecovery(key, code: code))
      try VaultSession.open(key, ticket)
      return code
    }.runOnQueue(queue)

    AsyncFunction("unlock") { (reason: String) in
      let (key, ticket) = try DeviceKey.load(reason: reason)
      try VaultSession.open(key, ticket)
    }.runOnQueue(queue)

    AsyncFunction("recover") { (code: String, reason: String) in
      let recovery = try Self.store().readRecovery()
      let key = try withCode { try VaultFormat.openRecovery(recovery, code: code) }
      let ticket = try DeviceKey.save(key, reason: reason)
      try VaultSession.open(key, ticket)
    }.runOnQueue(queue)

    AsyncFunction("lock") { VaultSession.lock() }.runOnQueue(quickQueue)

    AsyncFunction("getRecoveryCode") { () -> String in
      try VaultFormat.readRecoveryCode(
        try Self.store().readRecovery(), try VaultSession.currentKey())
    }.runOnQueue(queue)

    AsyncFunction("setCodeSeen") {
      try Self.store().setCodeSeen()
    }.runOnQueue(queue)

    AsyncFunction("list") { () -> [[String: Any]] in
      let store = try Self.store()
      let key = try VaultSession.currentKey()
      return try store.ids().map { id in autoreleasepool { Self.describe(id, store, key) } }
    }.runOnQueue(queue)

    AsyncFunction("add") { (uri: String, name: String, takenAt: Double) -> String in
      guard let url = URL(string: uri), url.isFileURL else {
        throw vaultError("ERR_VAULT_IMAGE", "Image is not available")
      }
      let id = try autoreleasepool { () -> String in
        let key = try VaultSession.currentKey()
        let preview = try VaultImages.preview(url)
        let meta = try JSONSerialization.data(withJSONObject: [
          "name": name, "type": preview.type, "takenAt": takenAt,
          "width": preview.width, "height": preview.height,
        ])
        return try Self.store().add(key, meta: meta, thumbnail: preview.thumbnail, from: url)
      }
      self.undoable.insert(id)
      return id
    }.runOnQueue(queue)

    AsyncFunction("undoAdd") { (ids: [String]) in
      let store = try Self.store()
      for id in ids where self.undoable.remove(id) != nil { try store.remove(id) }
    }.runOnQueue(queue)

    AsyncFunction("remove") { (ids: [String]) in
      guard VaultSession.isOpen else { throw lockedError() }
      let store = try Self.store()
      try ids.forEach(store.remove)
    }.runOnQueue(queue)

    AsyncFunction("moveOut") { (ids: [String]) -> [String: Any] in
      let store = try Self.store()
      let key = try VaultSession.currentKey()
      try Self.askForPhotos()
      var moved: [String] = []
      do {
        // One by one, so that a failure in between leaves each picture in exactly one place.
        for id in ids {
          try autoreleasepool { try Self.saveToPhotos(id, store, key) }
          try store.remove(id)
          moved.append(id)
        }
      } catch {
        return ["moved": moved, "problem": error.localizedDescription]
      }
      return ["moved": moved]
    }.runOnQueue(queue)

    AsyncFunction("exportBackup") { (name: String, promise: Promise) in
      let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
      do {
        try Self.store().writeBackup(to: file)
      } catch {
        try? FileManager.default.removeItem(at: file)
        throw error
      }
      DispatchQueue.main.async {
        self.present(UIDocumentPickerViewController(forExporting: [file], asCopy: false)) { result in
          // Only still there if the person cancelled.
          try? FileManager.default.removeItem(at: file)
          self.finish(promise, result.map { _ in nil })
        }
      }
    }.runOnQueue(queue)

    AsyncFunction("pickBackup") { (promise: Promise) in
      self.present(UIDocumentPickerViewController(forOpeningContentTypes: [.data], asCopy: true)) {
        self.finish(promise, $0.map(\.absoluteString))
      }
    }.runOnQueue(.main)

    AsyncFunction("discardBackup") { Self.removeBackupCopies() }.runOnQueue(queue)

    AsyncFunction("restoreBackup") { (uri: String, code: String) -> [String: Int] in
      guard let url = URL(string: uri), url.isFileURL else {
        throw vaultError("ERR_VAULT_STORAGE", "The file is not available")
      }
      let key = try VaultSession.currentKey()
      let result = try withCode { try Self.store().restoreBackup(key, code: code, from: url) }
      // This is a copy that iOS made for the app.
      try? FileManager.default.removeItem(at: url)
      return ["added": result.added, "skipped": result.skipped, "damaged": result.damaged]
    }.runOnQueue(queue)

    AsyncFunction("setScreenProtected") { (isProtected: Bool) in
      MainActor.assumeIsolated { PrivacyCover.shared.isEnabled = isProtected }
    }.runOnQueue(.main)

    AsyncFunction("copySecret") { (text: String) in
      UIPasteboard.general.setItems(
        [[UTType.utf8PlainText.identifier: text]],
        options: [.localOnly: true, .expirationDate: Date(timeIntervalSinceNow: 120)])
    }.runOnQueue(.main)

    View(VaultImageView.self) {
      Events("onFail")
      Prop("itemId") { (view: VaultImageView, id: String) in view.itemId = id }
      Prop("isFull") { (view: VaultImageView, isFull: Bool) in view.isFull = isFull }
      OnViewDidUpdateProps { (view: VaultImageView) in view.update() }
    }
  }

  /// Backups on their way out, and the copies that iOS makes of chosen files in a folder of its own.
  /// They are encrypted, but can be as large as the whole vault.
  private static func removeBackupCopies() {
    let files = FileManager.default
    let folder = files.temporaryDirectory
    for name in (try? files.contentsOfDirectory(atPath: folder.path)) ?? []
    where name.hasSuffix(".ssovault") || name.hasSuffix("-Inbox") {
      try? files.removeItem(at: folder.appendingPathComponent(name))
    }
  }

  private static func describe(
    _ id: String, _ store: VaultStore, _ key: SymmetricKey
  ) -> [String: Any] {
    guard
      let (meta, size) = try? store.readMeta(key, id),
      var item = try? JSONSerialization.jsonObject(with: meta) as? [String: Any]
    else {
      // Still listed, so that it can be seen and deleted.
      return [
        "id": id, "name": "", "takenAt": 0, "width": 0, "height": 0, "byteSize": 0,
        "isDamaged": true,
      ]
    }
    item["type"] = nil
    item["id"] = id
    item["byteSize"] = size
    item["isDamaged"] = false
    return item
  }

  private static func askForPhotos() throws {
    let answered = DispatchSemaphore(value: 0)
    var status = PHAuthorizationStatus.notDetermined
    PHPhotoLibrary.requestAuthorization(for: .addOnly) {
      status = $0
      answered.signal()
    }
    answered.wait()
    guard status == .authorized || status == .limited else {
      throw vaultError("ERR_VAULT_PHOTOS", "The app may not add pictures to Photos")
    }
  }

  /// Hands the decrypted picture to Photos from memory, so it never becomes a temporary file.
  private static func saveToPhotos(_ id: String, _ store: VaultStore, _ key: SymmetricKey) throws {
    let meta = try JSONSerialization.jsonObject(with: store.readMeta(key, id).meta) as? [String: Any]
    let content = try store.readContent(key, id)
    let options = PHAssetResourceCreationOptions()
    options.originalFilename = meta?["name"] as? String
    if let type = meta?["type"] as? String {
      options.uniformTypeIdentifier = UTType(mimeType: type)?.identifier
    }
    try PHPhotoLibrary.shared().performChangesAndWait {
      let request = PHAssetCreationRequest.forAsset()
      if let takenAt = meta?["takenAt"] as? Double {
        request.creationDate = Date(timeIntervalSince1970: takenAt / 1000)
      }
      request.addResource(with: .photo, data: content, options: options)
    }
  }

  private func present(
    _ controller: UIDocumentPickerViewController, _ done: @escaping (Result<URL, Error>) -> Void
  ) {
    guard let parent = appContext?.utilities?.currentViewController() else {
      done(.failure(vaultError("ERR_VAULT_STORAGE", "The file list cannot be shown")))
      return
    }
    let picker = FilePicker { [weak self] url in
      self?.picker = nil
      done(url.map(Result.success) ?? .failure(cancelledError()))
    }
    self.picker = picker
    controller.delegate = picker
    parent.present(controller, animated: true)
  }

  private func finish(_ promise: Promise, _ result: Result<String?, Error>) {
    switch result {
    case .success(let value): promise.resolve(value)
    case .failure(let error): promise.reject(error)
    }
  }
}

private func withCode<T>(_ body: () throws -> T) throws -> T {
  do {
    return try body()
  } catch VaultFileError.wrongRecoveryCode {
    throw vaultError("ERR_VAULT_WRONG_CODE", "This recovery code does not match")
  }
}

/// Reports what the person did in the system's file list. Nil means cancelled.
private final class FilePicker: NSObject, UIDocumentPickerDelegate {
  private let done: (URL?) -> Void

  init(done: @escaping (URL?) -> Void) {
    self.done = done
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    done(urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    done(nil)
  }
}
