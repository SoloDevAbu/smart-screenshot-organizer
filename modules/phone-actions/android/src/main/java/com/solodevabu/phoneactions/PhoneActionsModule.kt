package com.solodevabu.phoneactions

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.CalendarContract
import android.provider.CalendarContract.Events
import android.provider.Settings
import expo.modules.interfaces.permissions.PermissionsResponse
import expo.modules.interfaces.permissions.PermissionsResponseListener
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

class ReminderItem : Record {
  @Field
  val id: Int = 0

  @Field
  val screenshotId: Long = 0

  @Field
  val fireAt: Double = 0.0

  @Field
  val text: String = ""
}

class CalendarEvent : Record {
  @Field
  val title: String = ""

  @Field
  val start: Double = 0.0

  @Field
  val end: Double = 0.0

  @Field
  val isAllDay: Boolean = false
}

class PhoneActionsModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  /** The screenshot of the notification that was tapped last, until JavaScript asks for it. */
  @Volatile private var opened: Long? = null

  override fun definition() = ModuleDefinition {
    Name("PhoneActions")
    Events("onOpenReminder")

    OnNewIntent { intent ->
      takeScreenshot(intent)?.let {
        opened = it
        sendEvent("onOpenReminder")
      }
    }

    AsyncFunction("takeOpenedReminder") {
      val started = appContext.currentActivity?.intent?.let(::takeScreenshot)
      (opened ?: started).also { opened = null }
    }

    AsyncFunction("getReminderAccess") Coroutine { -> access() }

    AsyncFunction("requestNotifications") Coroutine { ->
      if (access()["notifications"] == "ask") ask()
      return@Coroutine access()
    }

    AsyncFunction("setReminders") { items: List<ReminderItem> ->
      Reminders.replace(context, items.map { Reminder(it.id, it.screenshotId, it.fireAt.toLong(), it.text) })
    }

    AsyncFunction("openExactAlarmSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        start(
          Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.fromParts("package", context.packageName, null))
        )
      }
    }

    /** Opens the calendar app's own form, so this app needs no access to the calendar. */
    AsyncFunction("addCalendarEvent") { event: CalendarEvent ->
      start(
        Intent(Intent.ACTION_INSERT, Events.CONTENT_URI)
          .putExtra(Events.TITLE, event.title)
          .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, event.start.toLong())
          .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, event.end.toLong())
          .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, event.isAllDay)
      )
    }
  }

  private fun start(intent: Intent) {
    try {
      appContext.throwingActivity.startActivity(intent)
    } catch (error: ActivityNotFoundException) {
      throw CodedException("ERR_NO_APP", "No app on this phone can do this", error)
    }
  }

  /**
   * Returns each tap only once. Android repeats the old intent whenever it has to start the app again,
   * also in a new process, so the last tap is remembered on disk.
   */
  private fun takeScreenshot(intent: Intent): Long? {
    val tap = intent.getStringExtra(Reminders.EXTRA_TAP) ?: return null
    val handled = context.getSharedPreferences("reminders", Context.MODE_PRIVATE)
    if (handled.getString("tap", null) == tap) return null
    handled.edit().putString("tap", tap).apply()
    return intent.getLongExtra(Reminders.EXTRA_SCREENSHOT, 0).takeIf { it > 0 }
  }

  private suspend fun access(): Map<String, Any> = mapOf(
    "notifications" to when {
      Reminders.areNotificationsOn(context) -> "on"
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && canAsk() -> "ask"
      else -> "off"
    },
    "isExact" to Reminders.canBeExact(context)
  )

  private suspend fun canAsk(): Boolean {
    val response = permission { listener, name -> getPermissions(listener, name) }
    return response?.status != PermissionsStatus.GRANTED && response?.canAskAgain == true
  }

  private suspend fun ask() {
    permission { listener, name -> askForPermissions(listener, name) }
  }

  private suspend fun permission(
    run: expo.modules.interfaces.permissions.Permissions.(PermissionsResponseListener, String) -> Unit
  ): PermissionsResponse? {
    val manager = appContext.permissions ?: return null
    return suspendCancellableCoroutine { continuation ->
      manager.run({ continuation.resume(it.values.firstOrNull()) }, Manifest.permission.POST_NOTIFICATIONS)
    }
  }
}
