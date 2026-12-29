package com.solodevabu.phoneactions

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Runs when an alarm goes off, after a restart, after an update, and when exact alarms are allowed. */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Reminders.update(context.applicationContext)
}
