package com.solodevabu.phoneactions

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/** Runs when an alarm goes off, after a restart, after an update, and when exact alarms are allowed. */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action !in ACTIONS) return
    try {
      Reminders.update(context.applicationContext)
    } catch (error: Exception) {
      // For example a full storage. The next alarm is set, and a crash would help nobody.
      Log.w("Reminders", "Could not save which reminders were shown", error)
    }
  }

  private companion object {
    val ACTIONS = setOf(
      Reminders.ROUGH,
      Reminders.EXACT,
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      // AlarmManager's constant for it only exists since Android 12.
      "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED"
    )
  }
}
