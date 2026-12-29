package com.solodevabu.phoneactions

/** [fireAt] is a moment in time, in milliseconds since 1970, so no change of time zone moves it. */
internal data class Reminder(
  val id: Int,
  val screenshotId: Long,
  val fireAt: Long,
  val text: String,
  val isShown: Boolean = false
)

/** What has to happen with the reminders. Knows nothing about Android, so that it is easy to test. */
internal object ReminderPlan {
  /** The new list. A reminder that was already shown is not shown again, unless its time changed. */
  fun merge(old: List<Reminder>, new: List<Reminder>): List<Reminder> {
    val before = old.associateBy { it.id }
    return new.map { it.copy(isShown = before[it.id]?.run { isShown && fireAt == it.fireAt } ?: false) }
  }

  /** Reminders whose notification has to go, because they were deleted or moved to another time. */
  fun outdated(old: List<Reminder>, new: List<Reminder>): List<Reminder> {
    val after = new.associateBy { it.id }
    return old.filter { it.isShown && after[it.id]?.fireAt != it.fireAt }
  }

  /** Also reminders that were missed, for example while the phone was off. */
  fun due(reminders: List<Reminder>, now: Long) = reminders.filter { !it.isShown && it.fireAt <= now }

  fun nextTime(reminders: List<Reminder>, now: Long): Long? =
    reminders.filter { !it.isShown && it.fireAt > now }.minOfOrNull { it.fireAt }
}

/** Adds a tap to the list of handled ones, or returns null if it is on it. Keeps the last 50. */
internal fun withTap(handled: String?, tap: String): String? {
  val taps = handled?.split(',').orEmpty()
  return if (tap in taps) null else (taps + tap).takeLast(50).joinToString(",")
}
