package com.solodevabu.screenshotengine

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.util.LruCache
import android.util.Size
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Shows one image. As a thumbnail it uses the small copy that Android itself keeps, fills the view
 * and starts at the top of the image. With [maxPixels] it shows the whole image, up to that size.
 */
@SuppressLint("ViewConstructor")
class ScreenshotImageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** [size] is null for the whole image. */
  private data class Request(val uri: String, val version: Double, val maxPixels: Long, val size: Size?)

  var uri = ""

  /** Changes when the image itself was edited. */
  var version = 0.0

  /** 0 shows a thumbnail. */
  var maxPixels = 0L

  private val onShow by EventDispatcher<Map<String, Any>>()
  private val onFail by EventDispatcher<Map<String, Any>>()
  private val scope = MainScope()
  private var job: Job? = null
  private var requested: Request? = null
  private var bitmap: Bitmap? = null
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val target = RectF()

  init {
    setWillNotDraw(false)
  }

  fun update() {
    if (!isAttachedToWindow || width == 0 || height == 0 || uri.isEmpty()) return
    val request = Request(uri, version, maxPixels, if (maxPixels > 0) null else thumbnailSize())
    val previous = requested
    if (request == previous) return
    job?.cancel()
    requested = request
    val cached = thumbnails.get(request)
    if (cached != null) return show(cached)
    // List rows are reused. Do not show the previous image under the new one's name.
    if (previous?.uri != uri) show(null)
    job = scope.launch {
      try {
        show(load(request))
      } catch (error: CancellationException) {
        throw error
      } catch (error: Exception) {
        show(null)
        onFail(emptyMap())
      }
    }
  }

  /**
   * Android fits the whole image into the size it is asked for. In a view that is wider than tall, a
   * tall screenshot would come back far too narrow and look blurred.
   */
  private fun thumbnailSize() = Size(width, if (width > height) width * 2 else height)

  private suspend fun load(request: Request): Bitmap = withContext(decoding) {
    val address = Uri.parse(request.uri)
    if (request.size == null) {
      return@withContext ImageFiles.decode(context, address, request.maxPixels)
    }
    val thumbnail =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && address.scheme == "content") {
        context.contentResolver.loadThumbnail(address, request.size, null)
      } else {
        val pixels = 2L * request.size.width * request.size.height
        ImageFiles.decodeSampled(context, address, ImageFiles.size(context, address), pixels)
      }
    thumbnails.put(request, thumbnail)
    thumbnail
  }

  private fun show(image: Bitmap?) {
    bitmap = image
    invalidate()
    if (image != null && maxPixels > 0) onShow(emptyMap())
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val image = bitmap ?: return
    val fitWidth = width.toFloat() / image.width
    val fitHeight = height.toFloat() / image.height
    val isWhole = maxPixels > 0
    val scale = if (isWhole) minOf(fitWidth, fitHeight) else maxOf(fitWidth, fitHeight)
    val left = (width - image.width * scale) / 2
    val top = if (isWhole) (height - image.height * scale) / 2 else 0f
    target.set(left, top, left + image.width * scale, top + image.height * scale)
    canvas.save()
    canvas.clipRect(0, 0, width, height)
    canvas.drawBitmap(image, null, target, paint)
    canvas.restore()
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    update()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    update()
  }

  /** Frees the image as soon as the view is off screen. */
  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    job?.cancel()
    requested = null
    bitmap = null
  }

  companion object {
    /** Gives back the memory while nobody looks. What is on the screen stays. */
    fun forgetThumbnails() = thumbnails.evictAll()

    /** About two screens of thumbnails, so that scrolling back does not flicker. */
    private const val CACHE_BYTES = 16 * 1024 * 1024

    private val thumbnails = object : LruCache<Any, Bitmap>(CACHE_BYTES) {
      override fun sizeOf(key: Any, value: Bitmap) = value.allocationByteCount
    }

    /** Few at a time, which keeps memory low and leaves the processor to scrolling. */
    private val decoding = Dispatchers.IO.limitedParallelism(3)
  }
}
