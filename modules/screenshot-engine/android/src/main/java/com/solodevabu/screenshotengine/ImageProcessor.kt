package com.solodevabu.screenshotengine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.ImageDecoder
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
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

  /** Blocks, so call it off the main thread. Throws [IOException] if this is not a usable image. */
  fun process(uri: Uri): ProcessedImage {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    val (width, height) = bounds.outWidth to bounds.outHeight
    if (width <= 0 || height <= 0) throw IOException("Not a readable image")

    val isTall = height > MAX_RATIO * width && width.toLong() * height > MAX_PIXELS
    if (!isTall || isTurned(uri)) return processWhole(uri, width, height)
    val decoder = regionDecoder(uri) ?: return processWhole(uri, width, height)
    try {
      return processTall(uri, decoder)
    } finally {
      decoder.recycle()
    }
  }

  override fun close() {
    if (recognizer.isInitialized()) recognizer.value.close()
  }

  private fun processWhole(uri: Uri, width: Int, height: Int): ProcessedImage {
    val bitmap = decode(uri, width, height)
    try {
      val text = recognize(bitmap)?.text.orEmpty()
      // Decoding applies the rotation stored in photos, which the size in the file ignores.
      val isRotated = width != height && (width > height) != (bitmap.width > bitmap.height)
      val (shownWidth, shownHeight) = if (isRotated) height to width else width to height
      return ProcessedImage(text, hash(bitmap), shownWidth, shownHeight)
    } finally {
      bitmap.recycle()
    }
  }

  private fun processTall(uri: Uri, decoder: BitmapRegionDecoder): ProcessedImage {
    val (width, height) = decoder.width to decoder.height
    var sample = 1
    while (width / sample > MAX_STRIP_WIDTH) sample *= 2
    val stripHeight = (MAX_PIXELS / (width / sample)).toInt() * sample
    val lines = Strips.Lines(STRIP_MARGIN * sample)
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    for (strip in Strips.split(height, stripHeight, STRIP_OVERLAP * sample)) {
      val area = Rect(0, strip.rows.first, width, strip.rows.last + 1)
      val bitmap = decoder.decodeRegion(area, options) ?: throw IOException("Not a readable image")
      try {
        val found = recognize(bitmap)?.textBlocks.orEmpty().flatMap { it.lines }.mapNotNull { line ->
          line.boundingBox?.let { Strips.Line(line.text, strip.rows.first + it.centerY() * sample) }
        }
        lines.add(strip, found)
      } finally {
        bitmap.recycle()
      }
    }
    val small = decodeSampled(uri, width, height, HASH_PIXELS)
    try {
      return ProcessedImage(lines.text, hash(small), width, height)
    } finally {
      small.recycle()
    }
  }

  /** Whether the file asks to be shown rotated, which reading it in strips would ignore. */
  private fun isTurned(uri: Uri): Boolean = try {
    val normal = listOf(ExifInterface.ORIENTATION_UNDEFINED, ExifInterface.ORIENTATION_NORMAL)
    open(uri).use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, normal.first()) !in normal
    }
  } catch (error: IOException) {
    false // A format without this information.
  }

  /** Null for formats that cannot be read in strips, such as GIF. */
  private fun regionDecoder(uri: Uri): BitmapRegionDecoder? = try {
    open(uri).use {
      @Suppress("DEPRECATION") // The replacement needs Android 12.
      BitmapRegionDecoder.newInstance(it, false)
    }
  } catch (error: IOException) {
    null
  }

  /** Null if the image is too small for the recognizer, and so for any text. */
  private fun recognize(bitmap: Bitmap): Text? {
    if (minOf(bitmap.width, bitmap.height) < MIN_SIDE) return null
    return Tasks.await(recognizer.value.process(InputImage.fromBitmap(bitmap, 0)))
  }

  private fun hash(bitmap: Bitmap) = PerceptualHash.compute(bitmap.width, bitmap.height) { y, row ->
    bitmap.getPixels(row, 0, row.size, 0, y, row.size, 1)
  }

  private fun decode(uri: Uri, width: Int, height: Int): Bitmap =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      decodeScaled(uri)
    } else {
      decodeSampled(uri, width, height, MAX_PIXELS)
    }

  /** Shrinks while decoding, so the full-size image never exists in memory. */
  @RequiresApi(Build.VERSION_CODES.P)
  private fun decodeScaled(uri: Uri): Bitmap {
    val source = if (uri.scheme == "file") {
      ImageDecoder.createSource(File(requireNotNull(uri.path)))
    } else {
      ImageDecoder.createSource(context.contentResolver, uri)
    }
    return ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      val pixels = info.size.width.toLong() * info.size.height
      if (pixels > MAX_PIXELS) {
        val scale = sqrt(MAX_PIXELS.toDouble() / pixels)
        decoder.setTargetSize(
          maxOf(1, (info.size.width * scale).toInt()),
          maxOf(1, (info.size.height * scale).toInt())
        )
      }
      // The hash reads pixels, which a hardware bitmap does not allow.
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
  }

  private fun decodeSampled(uri: Uri, width: Int, height: Int, maxPixels: Long): Bitmap {
    val options = BitmapFactory.Options().apply { inSampleSize = 1 }
    while (width.toLong() * height / options.inSampleSize / options.inSampleSize > maxPixels) {
      options.inSampleSize *= 2
    }
    return open(uri).use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw IOException("Not a readable image")
  }

  private fun open(uri: Uri) =
    context.contentResolver.openInputStream(uri) ?: throw IOException("Image is not available")

  private companion object {
    /** About one 1080 x 2400 screen: 10 MB in memory, and still sharp enough for small text. */
    const val MAX_PIXELS = 2_600_000L
    const val HASH_PIXELS = 500_000L

    /** Taller than any phone screen, so it is a scrolling screenshot. */
    const val MAX_RATIO = 2.6
    const val MAX_STRIP_WIDTH = 1600

    /** More than two lines of large text, so every line is complete in at least one strip. */
    const val STRIP_OVERLAP = 200

    /** Two readings of the same line differ by less than this. */
    const val STRIP_MARGIN = 16

    /** ML Kit rejects anything smaller. */
    const val MIN_SIDE = 32
  }
}
