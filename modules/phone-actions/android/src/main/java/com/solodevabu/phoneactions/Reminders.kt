package com.solodevabu.phoneactions

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import org.json.JSONArray
import org.json.JSONObject

/**
 * Keeps a copy of the open reminders, because the app's database is out of reach while the app is
 * closed. Only one alarm is set at a time: the one for the next reminder.
 */
internal object Reminders {
  const val EXTRA_SCREENSHOT = "com.solodevabu.phoneactions.SCREENSHOT"
  /** Different for each notification, to recognize a tap that was handled before. */
  const val EXTRA_TAP = "com.solodevabu.phoneactions.TAP"
  /** Actions of the two alarms. */
  const val ROUGH = "rough"
  const val EXACT = "exact"
  private const val CHANNEL = "reminders"

  /** Replaces all reminders. */
  @Synchronized
  fun replace(context: Context, new: List<Reminder>) {
    val old = read(context)
    val merged = ReminderPlan.merge(old, new)
    ReminderPlan.outdated(old, new).forEach { notifications(context).cancel(it.id) }
    if (merged != old) write(context, merged)
    update(context)
  }

  /** Shows what is due, then sets the alarm for the next reminder. Safe to call at any time. */
  @Synchronized
  fun update(context: Context) {
    val now = System.currentTimeMillis()
    val reminders = read(context)
    val due = ReminderPlan.due(reminders, now)
    try {
      // Without permission they stay due, and appear once the person allows notifications.
      if (due.isNotEmpty() && areNotificationsOn(context)) {
        due.forEach { show(context, it) }
        write(context, reminders.map { if (it in due) it.copy(isShown = true) else it })
      }
    } finally {
      // Also when the storage is full, or no later reminder would arrive.
      setAlarm(context, ReminderPlan.nextTime(reminders, now))
    }
  }

  fun areNotificationsOn(context: Context): Boolean {
    createChannel(context)
    val manager = notifications(context)
    return manager.areNotificationsEnabled() &&
      (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
        manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE)
  }

  fun canBeExact(context: Context) =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms(context).canScheduleExactAlarms()

  private fun setAlarm(context: Context, time: Long?) {
    val alarms = alarms(context)
    val (rough, exact) = listOf(ROUGH, EXACT).map { name ->
      PendingIntent.getBroadcast(
        context, 0, Intent(context, ReminderReceiver::class.java).setAction(name),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }
    alarms.cancel(rough)
    alarms.cancel(exact)
    if (time == null) return
    // Always set, because Android deletes exact alarms without a word when the person stops
    // allowing them. After an exact alarm this one is replaced before it goes off.
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, rough)
    if (!canBeExact(context)) return
    try {
      alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, exact)
    } catch (_: SecurityException) {
      // Switched off a moment ago.
    }
  }

  private fun show(context: Context, reminder: Reminder) {
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?.putExtra(EXTRA_SCREENSHOT, reminder.screenshotId)
      ?.putExtra(EXTRA_TAP, "${reminder.id}@${reminder.fireAt}")
      ?: return
    val notification = builder(context)
      .setContentText(reminder.text)
      .setStyle(Notification.BigTextStyle().bigText(reminder.text))
      .setContentIntent(
        PendingIntent.getActivity(
          context, reminder.id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      )
      .setAutoCancel(true)
      .setWhen(reminder.fireAt)
      .setShowWhen(true)
      // Phones that hide private content on the lock screen show only that there is a reminder.
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .setPublicVersion(builder(context).build())
      .build()
    notifications(context).notify(reminder.id, notification)
  }

  private fun builder(context: Context): Notification.Builder {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, CHANNEL)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
        .setPriority(Notification.PRIORITY_HIGH)
        .setDefaults(Notification.DEFAULT_SOUND)
    }
    return builder
      .setSmallIcon(R.drawable.ic_reminder)
      .setContentTitle("Reminder")
      .setCategory(Notification.CATEGORY_REMINDER)
  }

  private fun createChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    notifications(context).createNotificationChannel(
      NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH)
    )
  }

  private fun file(context: Context) = AtomicFile(File(context.filesDir, "reminders.json"))

  private fun read(context: Context): List<Reminder> {
    val text = try {
      String(file(context).readFully())
    } catch (_: FileNotFoundException) {
      return emptyList()
    }
    // A damaged file is replaced the next time the app opens.
    return runCatching {
      val list = JSONArray(text)
      List(list.length()) {
        val item = list.getJSONObject(it)
        Reminder(
          item.getInt("id"), item.getLong("screenshotId"), item.getLong("fireAt"),
          item.getString("text"), item.getBoolean("isShown")
        )
      }
    }.getOrDefault(emptyList())
  }

  private fun write(context: Context, reminders: List<Reminder>) {
    val list = JSONArray()
    for (reminder in reminders) {
      list.put(
        JSONObject()
          .put("id", reminder.id)
          .put("screenshotId", reminder.screenshotId)
          .put("fireAt", reminder.fireAt)
          .put("text", reminder.text)
          .put("isShown", reminder.isShown)
      )
    }
    val file = file(context)
    val stream = file.startWrite()
    try {
      stream.write(list.toString().toByteArray())
      file.finishWrite(stream)
    } catch (error: Exception) {
      file.failWrite(stream)
      throw error
    }
  }

  private fun alarms(context: Context) =
    context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

  private fun notifications(context: Context) =
    context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
}
