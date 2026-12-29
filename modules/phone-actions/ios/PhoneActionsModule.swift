import ExpoModulesCore
import UserNotifications

public class PhoneActionsModule: Module {
  private var tapObserver: NSObjectProtocol?
  private var calendarForm: CalendarForm?

  public func definition() -> ModuleDefinition {
    Name("PhoneActions")
    Events("onOpenReminder")

    OnCreate {
      tapObserver = NotificationCenter.default.addObserver(
        forName: ReminderTaps.didOpen, object: nil, queue: nil
      ) { [weak self] _ in self?.sendEvent("onOpenReminder") }
    }
    OnDestroy {
      if let tapObserver { NotificationCenter.default.removeObserver(tapObserver) }
    }

    AsyncFunction("takeOpenedReminder") { () -> Int? in ReminderTaps.shared.take() }

    AsyncFunction("getReminderAccess") { () async -> [String: Any] in await Reminders.access() }

    AsyncFunction("requestNotifications") { () async throws -> [String: Any] in
      _ = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
      return await Reminders.access()
    }

    AsyncFunction("setReminders") { (items: [ReminderItem]) async throws in
      try await Reminders.replace(items)
    }

    // Only Android can deliver reminders late.
    AsyncFunction("openExactAlarmSettings") {}

    AsyncFunction("addCalendarEvent") { (event: CalendarEvent, promise: Promise) in
      guard self.calendarForm == nil, let parent = self.appContext?.utilities?.currentViewController()
      else {
        throw Exception(name: "CalendarError", description: "The form cannot be shown", code: "ERR_NO_APP")
      }
      let form = CalendarForm { [weak self] in
        self?.calendarForm = nil
        promise.resolve(nil)
      }
      self.calendarForm = form
      form.prepare { [weak self] isAllowed in
        if isAllowed {
          MainActor.assumeIsolated { form.show(event, from: parent) }
          return
        }
        self?.calendarForm = nil
        promise.reject(
          Exception(
            name: "CalendarError", description: "The app may not add events", code: "ERR_CALENDAR_OFF"))
      }
    }.runOnQueue(.main)
  }
}
