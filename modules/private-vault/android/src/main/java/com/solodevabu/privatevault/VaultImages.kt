package com.solodevabu.privatevault

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import kotlin.math.min
import kotlin.math.sqrt

/** Decodes pictures no larger than they are shown, so the full size never exists in memory. */
internal object VaultImages {
  class Preview(val thumbnail: ByteArray, val width: Int, val height: Int, val type: String)

  /** A small JPEG for the grid. Tall pictures keep only their top. */
  fun preview(context: Context, uri: Uri): Preview {
    var width = 0
    var height = 0
    var type: String? = null
    val bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      decode(ImageDecoder.createSource(context.contentResolver, uri), THUMBNAIL_WIDTH, true) {
        width = it.size.width
        height = it.size.height
        type = it.mimeType
      }
    } else {
      val open = { context.contentResolver.openInputStream(uri) ?: throw IOException("Image is not available") }
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      open().use { BitmapFactory.decodeStream(it, null, bounds) }
      width = bounds.outWidth
      height = bounds.outHeight
      type = bounds.outMimeType
      open().use { BitmapFactory.decodeStream(it, null, sampled(width, height, THUMBNAIL_WIDTH)) }
    } ?: throw IOException("Not a readable image")

    val scale = min(1f, THUMBNAIL_WIDTH.toFloat() / bitmap.width)
    val top = Bitmap.createBitmap(
      bitmap, 0, 0, bitmap.width, min(bitmap.height, (THUMBNAIL_HEIGHT / scale).toInt()),
      android.graphics.Matrix().apply { setScale(scale, scale) }, true
    )
    val output = ByteArrayOutputStream()
    top.compress(Bitmap.CompressFormat.JPEG, 80, output)
    if (top !== bitmap) top.recycle()
    bitmap.recycle()
    return Preview(output.toByteArray(), width, height, type ?: "image/png")
  }

  fun decodeThumbnail(data: ByteArray): Bitmap =
    BitmapFactory.decodeByteArray(data, 0, data.size) ?: throw IOException("Not a readable image")

  fun decodeFull(data: ByteArray): Bitmap {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      return decode(ImageDecoder.createSource(ByteBuffer.wrap(data)), MAX_WIDTH, false) {}
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
    val options = sampled(bounds.outWidth, bounds.outHeight, MAX_WIDTH)
    // Older versions cannot draw anything longer than one graphics texture.
    while (bounds.outHeight / options.inSampleSize > OLD_MAX_HEIGHT) options.inSampleSize *= 2
    return BitmapFactory.decodeByteArray(data, 0, data.size, options)
      ?: throw IOException("Not a readable image")
  }

  @RequiresApi(Build.VERSION_CODES.P)
  private fun decode(
    source: ImageDecoder.Source,
    maxWidth: Int,
    editable: Boolean,
    onInfo: (ImageDecoder.ImageInfo) -> Unit
  ): Bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
    onInfo(info)
    val (width, height) = info.size.width to info.size.height
    val scale = minOf(1.0, maxWidth.toDouble() / width, sqrt(MAX_PIXELS / (width.toDouble() * height)))
    if (scale < 1) {
      decoder.setTargetSize(maxOf(1, (width * scale).toInt()), maxOf(1, (height * scale).toInt()))
    }
    // Pictures that are only shown live in graphics memory alone.
    if (editable) decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
  }

  private fun sampled(width: Int, height: Int, maxWidth: Int) = BitmapFactory.Options().apply {
    if (width <= 0 || height <= 0) throw IOException("Not a readable image")
    inSampleSize = 1
    while (
      width / inSampleSize > 2 * maxWidth ||
      width.toDouble() * height / inSampleSize / inSampleSize > MAX_PIXELS
    ) {
      inSampleSize *= 2
    }
  }

  private const val THUMBNAIL_WIDTH = 360
  private const val THUMBNAIL_HEIGHT = 640
  private const val MAX_WIDTH = 1600
  private const val MAX_PIXELS = 8_000_000.0
  private const val OLD_MAX_HEIGHT = 4096
}
