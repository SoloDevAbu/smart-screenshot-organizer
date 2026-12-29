import ExpoModulesCore
import UserNotifications

struct ReminderItem: Record {
  @Field var id: Int = 0
  @Field var screenshotId: Int = 0
  /// A moment in time, in milliseconds since 1970, so no change of time zone moves it.
  @Field var fireAt: Double = 0
  @Field var text: String = ""
}

/// Hands reminders to iOS, which keeps them through a restart.
enum Reminders {
  /// iOS keeps the next 64 and silently drops the others. They follow when the app is opened.
  private static let limit = 60
  private static let screenshotKey = "screenshotId"
  private static let timeKey = "fireAt"

  /// Replaces all reminders.
  static func replace(_ items: [ReminderItem]) async throws {
    let center = UNUserNotificationCenter.current()
    let now = Date().timeIntervalSince1970 * 1000
    let times = Dictionary(
      items.map { (identifier($0.id), $0.fireAt) }, uniquingKeysWith: { first, _ in first })
    let outdated = await center.deliveredNotifications().map(\.request).filter {
      times[$0.identifier] != $0.content.userInfo[timeKey] as? Double
    }
    center.removeDeliveredNotifications(withIdentifiers: outdated.map(\.identifier))

    let upcoming = items.filter { $0.fireAt > now }.sorted { $0.fireAt < $1.fireAt }.prefix(limit)
    let kept = Set(upcoming.map { identifier($0.id) })
    let gone = await center.pendingNotificationRequests().map(\.identifier)
      .filter { !kept.contains($0) }
    center.removePendingNotificationRequests(withIdentifiers: gone)
    // iOS refuses requests without permission. JavaScript sends them again once it is given.
    let status = await center.notificationSettings().authorizationStatus
    guard status != .denied, status != .notDetermined else { return }
    // The same identifier replaces the earlier request.
    for item in upcoming { try await center.add(request(for: item)) }
  }

  /// The screenshot that a notification is about.
  static func screenshot(of notification: UNNotification) -> Int? {
    notification.request.content.userInfo[screenshotKey] as? Int
  }

  /// "on", "off", or "ask" when the person has not been asked yet.
  static func access() async -> [String: Any] {
    let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    let notifications =
      switch status {
      case .notDetermined: "ask"
      case .denied: "off"
      default: "on"
      }
    return ["notifications": notifications, "isExact": true]
  }

  private static func identifier(_ id: Int) -> String { "reminder-\(id)" }

  private static func request(for item: ReminderItem) -> UNNotificationRequest {
    let content = UNMutableNotificationContent()
    content.title = "Reminder"
    content.body = item.text
    content.sound = .default
    content.userInfo = [screenshotKey: item.screenshotId, timeKey: item.fireAt]
    let seconds = max(1, item.fireAt / 1000 - Date().timeIntervalSince1970)
    return UNNotificationRequest(
      identifier: identifier(item.id), content: content,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false))
  }
}

/// Remembers which notification was tapped until JavaScript asks for it, because a tap can also
/// start the app.
final class ReminderTaps: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ReminderTaps()
  static let didOpen = Notification.Name("PhoneActionsDidOpenReminder")
  private let lock = NSLock()
  private var opened: Int?

  func take() -> Int? {
    lock.withLock {
      defer { opened = nil }
      return opened
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    if let id = Reminders.screenshot(of: response.notification) {
      lock.withLock { opened = id }
      NotificationCenter.default.post(name: Self.didOpen, object: nil)
    }
    done()
  }

  /// Without this, iOS hides reminders while the app is open.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    done([.banner, .list, .sound])
  }
}

/// iOS only reports the tap that started the app to a delegate that is set while it is launching.
public class PhoneActionsAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = ReminderTaps.shared
    return true
  }
}
