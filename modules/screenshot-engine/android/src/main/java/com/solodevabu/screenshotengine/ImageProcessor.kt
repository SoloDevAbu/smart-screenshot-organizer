package com.solodevabu.screenshotengine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.Closeable
import java.io.File
import java.io.IOException
import kotlin.math.sqrt

data class ProcessedImage(val text: String, val hash: String, val width: Int, val height: Int)

/** Reads images one at a time. Close it when done, to free the text recognition model. */
class ImageProcessor(private val context: Context) : Closeable {
  private val recognizer = lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

  /** Blocks, so call it off the main thread. */
  fun process(uri: Uri): ProcessedImage {
    val image = decode(uri)
    try {
      val hash = PerceptualHash.compute(image.bitmap.width, image.bitmap.height) { y, row ->
        image.bitmap.getPixels(row, 0, row.size, 0, y, row.size, 1)
      }
      val text = Tasks.await(recognizer.value.process(InputImage.fromBitmap(image.bitmap, 0))).text
      return ProcessedImage(text, hash, image.width, image.height)
    } finally {
      image.bitmap.recycle()
    }
  }

  override fun close() {
    if (recognizer.isInitialized()) recognizer.value.close()
  }

  private class Decoded(val bitmap: Bitmap, val width: Int, val height: Int)

  private fun decode(uri: Uri): Decoded =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) decodeScaled(uri) else decodeSampled(uri)

  /** Shrinks while decoding, so the full-size image never exists in memory. */
  @RequiresApi(Build.VERSION_CODES.P)
  private fun decodeScaled(uri: Uri): Decoded {
    val source = if (uri.scheme == "file") {
      ImageDecoder.createSource(File(requireNotNull(uri.path)))
    } else {
      ImageDecoder.createSource(context.contentResolver, uri)
    }
    var width = 0
    var height = 0
    val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      width = info.size.width
      height = info.size.height
      val scale = scaleFor(width, height)
      if (scale < 1) {
        decoder.setTargetSize(maxOf(1, (width * scale).toInt()), maxOf(1, (height * scale).toInt()))
      }
      // The hash reads pixels, which a hardware bitmap does not allow.
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
    return Decoded(bitmap, width, height)
  }

  private fun decodeSampled(uri: Uri): Decoded {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, options) }
    val (width, height) = options.outWidth to options.outHeight
    if (width <= 0 || height <= 0) throw IOException("Not a readable image")
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (width.toLong() * height / (options.inSampleSize * options.inSampleSize) > MAX_PIXELS) {
      options.inSampleSize *= 2
    }
    val bitmap = open(uri).use { BitmapFactory.decodeStream(it, null, options) }
    return Decoded(bitmap ?: throw IOException("Not a readable image"), width, height)
  }

  private fun open(uri: Uri) =
    context.contentResolver.openInputStream(uri) ?: throw IOException("Image is not available")

  companion object {
    /** About one 1080 x 2400 screen: 10 MB in memory, and still sharp enough for small text. */
    private const val MAX_PIXELS = 2_600_000L

    private fun scaleFor(width: Int, height: Int): Double {
      val pixels = width.toLong() * height
      return if (pixels > MAX_PIXELS) sqrt(MAX_PIXELS.toDouble() / pixels) else 1.0
    }
  }
}
