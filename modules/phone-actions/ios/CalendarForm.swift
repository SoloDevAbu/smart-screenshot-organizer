import EventKit
import EventKitUI
import ExpoModulesCore

struct CalendarEvent: Record {
  @Field var title: String = ""
  @Field var start: Double = 0
  @Field var end: Double = 0
  @Field var isAllDay: Bool = false
}

/// The system's own form for a new event. The app never sees the calendar.
final class CalendarForm: NSObject, EKEventEditViewDelegate {
  private let store = EKEventStore()
  private let done: () -> Void

  init(done: @escaping () -> Void) {
    self.done = done
  }

  /// Since iOS 17 the form works without any permission. Before, it stays empty without one.
  func prepare(_ completion: @escaping (Bool) -> Void) {
    if #available(iOS 17, *) {
      completion(true)
    } else {
      store.requestAccess(to: .event) { isAllowed, _ in
        DispatchQueue.main.async { completion(isAllowed) }
      }
    }
  }

  @MainActor
  func show(_ item: CalendarEvent, from parent: UIViewController) {
    let event = EKEvent(eventStore: store)
    event.title = item.title
    event.startDate = Date(timeIntervalSince1970: item.start / 1000)
    event.endDate = Date(timeIntervalSince1970: item.end / 1000)
    event.isAllDay = item.isAllDay
    let form = EKEventEditViewController()
    form.eventStore = store
    form.event = event
    form.editViewDelegate = self
    parent.present(form, animated: true)
  }

  func eventEditViewController(
    _ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction
  ) {
    controller.dismiss(animated: true)
    done()
  }
}
