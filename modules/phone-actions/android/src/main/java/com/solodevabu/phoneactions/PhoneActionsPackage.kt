package com.solodevabu.phoneactions

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/**
 * Sees every tap on a notification. The module alone would miss some: when Android has ended the app
 * in the background, a tap brings back the old screen with its old intent, and hands over the new
 * intent before JavaScript and the modules exist.
 */
class PhoneActionsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> =
    listOf(TapListener())
}

private class TapListener : ReactActivityLifecycleListener {
  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = OpenedReminder.keep(activity.intent)

  override fun onNewIntent(intent: Intent?): Boolean {
    OpenedReminder.keep(intent)
    return false
  }
}

/** The notification that was tapped last, until JavaScript asks for it. */
internal object OpenedReminder {
  private var latest: Intent? = null

  @Synchronized
  fun keep(intent: Intent?) {
    if (isTap(intent)) latest = intent
  }

  fun isTap(intent: Intent?) = intent?.hasExtra(Reminders.EXTRA_TAP) == true

  /**
   * Returns the screenshot, and each tap only once. Android repeats the old intent whenever it has to
   * start the app again, also in a new process, so the last taps are remembered on disk.
   */
  @Synchronized
  fun take(context: Context): Long? {
    val intent = latest ?: return null
    latest = null
    val tap = intent.getStringExtra(Reminders.EXTRA_TAP) ?: return null
    val stored = context.getSharedPreferences("reminders", Context.MODE_PRIVATE)
    val handled = withTap(stored.getString("taps", null), tap) ?: return null
    stored.edit().putString("taps", handled).apply()
    return intent.getLongExtra(Reminders.EXTRA_SCREENSHOT, 0).takeIf { it > 0 }
  }
}
