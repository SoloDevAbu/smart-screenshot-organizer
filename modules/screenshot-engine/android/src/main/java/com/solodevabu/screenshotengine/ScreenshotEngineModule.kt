package com.solodevabu.screenshotengine

import android.content.Context
import android.net.Uri
import android.os.Debug
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible

class QueueItem : Record {
  @Field
  val id: Long = 0

  @Field
  val uri: String = ""
}

class ScreenshotEngineModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ScreenshotEngine")

    AsyncFunction("processImage") Coroutine { uri: String ->
      val image = runInterruptible(Dispatchers.Default) {
        ImageProcessor(context).use { it.process(Uri.parse(uri)) }
      }
      return@Coroutine mapOf(
        "text" to image.text,
        "hash" to image.hash,
        "width" to image.width,
        "height" to image.height
      )
    }

    AsyncFunction("enqueue") { items: List<QueueItem> ->
      QueueRunner.queue(context).enqueue(items.map { it.id to it.uri })
    }

    AsyncFunction("processPending") Coroutine { ->
      return@Coroutine QueueRunner.run(context)
    }

    AsyncFunction("readResults") { limit: Int ->
      val page = QueueRunner.queue(context).readResults(limit)
      mapOf("lines" to page.lines, "from" to page.from.toDouble(), "to" to page.to.toDouble())
    }

    AsyncFunction("acknowledgeResults") { from: Double, to: Double ->
      QueueRunner.queue(context).acknowledge(from.toLong(), to.toLong())
    }

    AsyncFunction("scheduleBackgroundWork") {
      IndexWorker.schedule(context)
    }

    AsyncFunction("cancelBackgroundWork") {
      IndexWorker.cancel(context)
    }

    AsyncFunction("getMemoryUsage") {
      Debug.getPss() * 1024.0
    }
  }
}
