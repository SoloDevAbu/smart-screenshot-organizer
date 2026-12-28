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
      if UserDefaults.standard.bool(forKey: enabledKey) { try? submit() }
      let completion = Completion(task)
      // Answers at once, even if the open app is still working: iOS kills apps that are late.
      task.expirationHandler = { completion.finish(success: false) }
      do {
        // One image per turn, so the open app never waits long.
        while !completion.isFinished,
          try QueueRunner.dispatchQueue.sync(execute: { try QueueRunner.run(limit: 1) }) > 0
        {}
        completion.finish(success: true)
      } catch {
        completion.finish(success: false)
      }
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

/// Reports the end of a task exactly once.
private final class Completion {
  private let task: BGTask
  private let lock = NSLock()
  private var finished = false

  init(_ task: BGTask) {
    self.task = task
  }

  var isFinished: Bool {
    lock.lock()
    defer { lock.unlock() }
    return finished
  }

  func finish(success: Bool) {
    lock.lock()
    defer { lock.unlock() }
    if finished { return }
    finished = true
    task.setTaskCompleted(success: success)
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
