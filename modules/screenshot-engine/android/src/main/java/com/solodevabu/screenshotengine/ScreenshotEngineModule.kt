package com.solodevabu.screenshotengine

import android.content.Context
import android.net.Uri
import android.os.Debug
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class QueueItem : Record {
  @Field
  val id: Long = 0

  @Field
  val stamp: String = ""

  @Field
  val uri: String = ""
}

class ScreenshotEngineModule : Module() {
  private lateinit var chooseFolder: AppContextActivityResultLauncher<String, Uri?>

  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  /** Images bundled with the app have only a resource name as their address in release builds. */
  private fun address(uri: String): Uri =
    Uri.parse(if (':' in uri) uri else "android.resource://${context.packageName}/drawable/$uri")

  override fun definition() = ModuleDefinition {
    Name("ScreenshotEngine")

    RegisterActivityContracts {
      chooseFolder = registerForActivityResult(ImageSharing.ChooseFolder)
    }

    OnActivityEntersBackground { ScreenshotImageView.forgetThumbnails() }

    AsyncFunction("processImage") Coroutine { uri: String ->
      val image = withContext(Dispatchers.Default) {
        ImageProcessor(context).use { it.process(address(uri)) }
      }
      return@Coroutine mapOf(
        "text" to image.text,
        "hash" to image.hash,
        "width" to image.width,
        "height" to image.height
      )
    }

    AsyncFunction("getLibraryState") Coroutine { ->
      return@Coroutine withContext(Dispatchers.IO) { ScreenshotLibrary.state(context) }
    }

    AsyncFunction("listScreenshots") Coroutine { ->
      return@Coroutine withContext(Dispatchers.IO) { ScreenshotLibrary.list(context) }
    }

    AsyncFunction("findExisting") Coroutine { assetIds: List<String> ->
      return@Coroutine withContext(Dispatchers.IO) { ScreenshotLibrary.existing(context, assetIds) }
    }

    AsyncFunction("digestFile") Coroutine { uri: String ->
      return@Coroutine withContext(Dispatchers.IO) { ImageFiles.digest(context, address(uri)) }
    }

    AsyncFunction("listImported") Coroutine { ->
      return@Coroutine withContext(Dispatchers.IO) { ImportedImages.list(context) }
    }

    AsyncFunction("deleteImported") Coroutine { uris: List<String> ->
      withContext(Dispatchers.IO) { ImportedImages.delete(context, uris) }
    }

    // Every address on Android can be opened as it is.
    AsyncFunction("getImportedFile") { uri: String -> uri }

    AsyncFunction("shareImages") { uris: List<String> ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      activity.startActivity(ImageSharing.intent(context, uris.map(Uri::parse)))
      mapOf("count" to uris.size, "skipped" to 0)
    }

    AsyncFunction("exportImages") Coroutine { uris: List<String> ->
      val folder = chooseFolder.launch("")
        ?: return@Coroutine mapOf("count" to 0, "skipped" to 0)
      val result = withContext(Dispatchers.IO) {
        ImageSharing.export(context, uris.map(Uri::parse), folder)
      }
      return@Coroutine mapOf("count" to result.count, "skipped" to result.skipped)
    }

    AsyncFunction("setQueue") Coroutine { items: List<QueueItem> ->
      QueueRunner.replace(context, items.map { WorkQueue.Item(it.id, it.stamp, it.uri) })
    }

    AsyncFunction("hasQueuedWork") {
      QueueRunner.queue(context).hasWork()
    }

    AsyncFunction("processPending") Coroutine { limit: Int ->
      return@Coroutine QueueRunner.run(context, limit)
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

    // Expo's default place. Backups are switched off for the whole app on Android.
    AsyncFunction("getDatabaseDirectory") {
      File(context.filesDir, "SQLite").apply { mkdirs() }.path
    }

    AsyncFunction("getMemoryUsage") {
      Debug.getPss() * 1024.0
    }

    View(ScreenshotImageView::class) {
      Events("onShow", "onFail")
      Prop("uri") { view: ScreenshotImageView, uri: String -> view.uri = uri }
      Prop("version") { view: ScreenshotImageView, version: Double -> view.version = version }
      Prop("maxPixels") { view: ScreenshotImageView, pixels: Double -> view.maxPixels = pixels.toLong() }
      OnViewDidUpdateProps { view: ScreenshotImageView -> view.update() }
    }
  }
}
