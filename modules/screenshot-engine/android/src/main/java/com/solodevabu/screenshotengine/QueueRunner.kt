package com.solodevabu.screenshotengine

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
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

/**
 * Works through the queue. The open app and the background worker take turns, one [run] at a time,
 * so both should use small limits. Only one text recognition model is ever in memory.
 */
object QueueRunner {
  private val running = Mutex()

  fun queue(context: Context) = WorkQueue(File(context.filesDir, "screenshot-engine"))

  /** Waits until no image is in progress. */
  suspend fun replace(context: Context, items: List<WorkQueue.Item>) = running.withLock {
    withContext(Dispatchers.IO) { queue(context).replace(items) }
  }

  /** Stops between images when cancelled, never in the middle of one. */
  suspend fun run(context: Context, limit: Int): Int = running.withLock {
    withContext(Dispatchers.Default) {
      val queue = queue(context)
      var finished = 0
      ImageProcessor(context).use { processor ->
        while (finished < limit && !isTooHot(context)) {
          ensureActive()
          val claim = queue.claim() ?: break
          val line = resultFor(context, processor, queue, claim)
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

  /**
   * The line to store. Other errors than the ones handled here say nothing about the image, for
   * example when the recognizer cannot start. They end the run, and the next run tries again.
   */
  private fun resultFor(
    context: Context,
    processor: ImageProcessor,
    queue: WorkQueue,
    claim: WorkQueue.Claim
  ): String {
    if (claim.attempt > WorkQueue.MAX_ATTEMPTS) return failure(claim.item, "Failed repeatedly")
    return try {
      success(claim.item, processor.process(Uri.parse(claim.item.uri)))
    } catch (error: SecurityException) {
      if (canReadPhotos(context)) return failure(claim.item, "No access to this image")
      // All photo access was withdrawn. Keep the queue for when it is granted again.
      queue.release(claim)
      throw error
    } catch (error: IOException) {
      failure(claim.item, error.message ?: "Not a readable image")
    }
  }

  /** True as well when the person shares only some photos. */
  private fun canReadPhotos(context: Context): Boolean {
    val permissions = when {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> listOf(
        Manifest.permission.READ_MEDIA_IMAGES,
        Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
      )
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ->
        listOf(Manifest.permission.READ_MEDIA_IMAGES)
      else -> listOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    return permissions.any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
  }

  private fun success(item: WorkQueue.Item, image: ProcessedImage) = JSONObject()
    .put("id", item.id)
    .put("stamp", item.stamp)
    .put("text", image.text)
    .put("hash", image.hash)
    .put("width", image.width)
    .put("height", image.height)
    .put("error", JSONObject.NULL)
    .toString()

  private fun failure(item: WorkQueue.Item, message: String) =
    JSONObject().put("id", item.id).put("stamp", item.stamp).put("error", message).toString()

  private fun isTooHot(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
    val power = context.getSystemService(PowerManager::class.java)
    return power.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE
  }
}
