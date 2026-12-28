package com.solodevabu.screenshotengine

import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Works through the queue. The foreground app and the background worker share it, one at a time. */
object QueueRunner {
  private val running = Mutex()

  fun queue(context: Context) = WorkQueue(File(context.filesDir, "screenshot-engine"))

  suspend fun run(context: Context): Int = running.withLock {
    withContext(Dispatchers.Default) {
      val queue = queue(context)
      var finished = 0
      ImageProcessor(context).use { processor ->
        while (!isTooHot(context)) {
          ensureActive()
          val claim = queue.claim() ?: break
          val line = try {
            if (claim.attempt > WorkQueue.MAX_ATTEMPTS) {
              failure(claim.id, "Skipped after repeated crashes")
            } else {
              val image = runInterruptible { processor.process(Uri.parse(claim.uri)) }
              success(claim.id, image)
            }
          } catch (error: CancellationException) {
            queue.release(claim)
            throw error
          } catch (error: Exception) {
            failure(claim.id, error.message ?: error.javaClass.simpleName)
          }
          queue.complete(claim, line)
          finished++
        }
      }
      finished
    }
  }

  private fun success(id: Long, image: ProcessedImage) = JSONObject()
    .put("id", id)
    .put("text", image.text)
    .put("hash", image.hash)
    .put("width", image.width)
    .put("height", image.height)
    .put("error", JSONObject.NULL)
    .toString()

  private fun failure(id: Long, message: String) =
    JSONObject().put("id", id).put("error", message).toString()

  private fun isTooHot(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
    val power = context.getSystemService(PowerManager::class.java)
    return power.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE
  }
}
