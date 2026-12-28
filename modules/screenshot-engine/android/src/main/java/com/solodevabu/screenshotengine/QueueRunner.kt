package com.solodevabu.screenshotengine

import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Works through the queue. The foreground app and the background worker share it, one at a time. */
object QueueRunner {
  private val running = Mutex()

  fun queue(context: Context) = WorkQueue(File(context.filesDir, "screenshot-engine"))

  /** Stops between images when cancelled, never in the middle of one. */
  suspend fun run(context: Context, limit: Int = Int.MAX_VALUE): Int = running.withLock {
    withContext(Dispatchers.Default) {
      val queue = queue(context)
      var finished = 0
      ImageProcessor(context).use { processor ->
        while (finished < limit && !isTooHot(context)) {
          ensureActive()
          val claim = queue.claim() ?: break
          val line = resultFor(processor, queue, claim) ?: continue
          try {
            queue.complete(claim, line)
          } catch (error: IOException) {
            // Most likely full storage. That is not the image's fault.
            queue.release(claim)
            throw error
          }
          finished++
        }
      }
      finished
    }
  }

  /** The line to store, or null to try this image again. */
  private fun resultFor(processor: ImageProcessor, queue: WorkQueue, claim: WorkQueue.Claim): String? {
    if (claim.attempt > WorkQueue.MAX_ATTEMPTS) return failure(claim.id, "Failed repeatedly")
    return try {
      success(claim.id, processor.process(Uri.parse(claim.uri)))
    } catch (error: SecurityException) {
      // Photo access was withdrawn. Keep the queue for when it is granted again.
      queue.release(claim)
      throw error
    } catch (error: IOException) {
      failure(claim.id, error.message ?: "Not a readable image")
    } catch (error: Exception) {
      null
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
