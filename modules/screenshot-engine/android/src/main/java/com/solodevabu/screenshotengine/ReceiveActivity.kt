package com.solodevabu.screenshotengine

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Parcelable
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * What people see after choosing this app in another app's share menu. It only stores the images and
 * goes away again, without starting the rest of the app, which reads their text the next time it
 * opens.
 */
class ReceiveActivity : Activity() {
  private val scope = MainScope()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val uris = sharedImages()
    showProgress()
    scope.launch {
      val added = withContext(Dispatchers.IO) {
        uris.count { uri ->
          ensureActive()
          isAdded(uri)
        }
      }
      Toast.makeText(applicationContext, message(added, uris.size - added), Toast.LENGTH_LONG).show()
      finish()
    }
  }

  override fun onDestroy() {
    scope.cancel()
    super.onDestroy()
  }

  /** The other app decides what these addresses do, so any of them can fail in any way. */
  private fun isAdded(uri: Uri): Boolean = try {
    ImportedImages.add(applicationContext, uri)
    true
  } catch (error: CancellationException) {
    throw error
  } catch (error: IOException) {
    false
  } catch (error: RuntimeException) {
    false
  }

  private fun message(added: Int, failed: Int): String = when {
    added == 0 -> getString(R.string.receive_nothing)
    failed > 0 -> getString(R.string.receive_partly, added, failed)
    else -> resources.getQuantityString(R.plurals.receive_done, added, added)
  }

  private fun sharedImages(): List<Uri> = try {
    when (intent.action) {
      Intent.ACTION_SEND -> listOfNotNull(single())
      Intent.ACTION_SEND_MULTIPLE -> several()
      else -> emptyList()
    }.distinct().take(MAX_IMAGES)
  } catch (error: RuntimeException) {
    emptyList() // Another app can put anything into the message.
  }

  private fun single(): Uri? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      @Suppress("DEPRECATION") (intent.getParcelableExtra<Parcelable>(Intent.EXTRA_STREAM) as? Uri)
    }

  private fun several(): List<Uri> =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableArrayListExtra<Parcelable>(Intent.EXTRA_STREAM).orEmpty()
        .filterIsInstance<Uri>()
    }

  private fun showProgress() {
    val space = (24 * resources.displayMetrics.density).toInt()
    val content = LinearLayout(this).apply {
      gravity = Gravity.CENTER_VERTICAL
      setPadding(space, space, space, space)
      addView(ProgressBar(context))
      addView(
        TextView(context).apply {
          setText(R.string.receive_working)
          textSize = 16f
          setPadding(space, 0, 0, 0)
        }
      )
    }
    setContentView(content)
    setFinishOnTouchOutside(false)
  }

  private companion object {
    const val MAX_IMAGES = 500
  }
}
