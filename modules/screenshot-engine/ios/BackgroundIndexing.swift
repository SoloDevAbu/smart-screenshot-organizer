import BackgroundTasks
import ExpoModulesCore

/// Runs the queue in the background. Unlike Expo's background task, it does not wait for a network.
enum BackgroundIndexing {
  /// Must match `BGTaskSchedulerPermittedIdentifiers` in app.json.
  private static let identifier = "com.solodevabu.screenshotorganizer.indexing"
  private static let enabledKey = "screenshot-engine.background"

  static func register() {
    BGTaskScheduler.shared.register(
      forTaskWithIdentifier: identifier, using: DispatchQueue.global(qos: .utility)
    ) { task in
      // Set at once, even if the app itself is still working: iOS kills apps that miss it.
      let stop = StopFlag()
      task.expirationHandler = { stop.set() }
      let succeeded = QueueRunner.dispatchQueue.sync {
        (try? QueueRunner.run(shouldStop: { stop.isSet })) != nil
      }
      if UserDefaults.standard.bool(forKey: enabledKey) { try? submit() }
      task.setTaskCompleted(success: succeeded && !stop.isSet)
    }
  }

  static func schedule() throws {
    UserDefaults.standard.set(true, forKey: enabledKey)
    try submit()
  }

  static func cancel() {
    UserDefaults.standard.set(false, forKey: enabledKey)
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
  }

  private static func submit() throws {
    let request = BGProcessingTaskRequest(identifier: identifier)
    request.requiresNetworkConnectivity = false
    request.requiresExternalPower = false
    request.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 60 * 60)
    do {
      try BGTaskScheduler.shared.submit(request)
    } catch BGTaskScheduler.Error.unavailable {
      // The simulator, or the person turned Background App Refresh off. The app still catches up
      // when it is opened.
    }
  }
}

private final class StopFlag {
  private let lock = NSLock()
  private var value = false

  var isSet: Bool {
    lock.lock()
    defer { lock.unlock() }
    return value
  }

  func set() {
    lock.lock()
    defer { lock.unlock() }
    value = true
  }
}

/// iOS only accepts background task handlers that are registered while the app is launching.
public class ScreenshotEngineAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    BackgroundIndexing.register()
    return true
  }
}
