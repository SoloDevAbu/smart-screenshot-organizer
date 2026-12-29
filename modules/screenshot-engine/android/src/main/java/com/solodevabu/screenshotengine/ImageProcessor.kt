package com.solodevabu.screenshotengine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import android.util.Size
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.Closeable
import java.io.IOException

data class ProcessedImage(val text: String, val hash: String, val width: Int, val height: Int)

/** Reads images one at a time. Close it when done, to free the text recognition model. */
class ImageProcessor(private val context: Context) : Closeable {
  private val recognizer = lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

  /** Blocks, so call it off the main thread. Throws [IOException] if this is not a usable image. */
  fun process(uri: Uri): ProcessedImage {
    val size = ImageFiles.size(context, uri)
    val (width, height) = size.width to size.height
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
    val bitmap = ImageFiles.decode(context, uri, MAX_PIXELS)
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
    val small = ImageFiles.decodeSampled(context, uri, Size(width, height), HASH_PIXELS)
    try {
      return ProcessedImage(lines.text, hash(small), width, height)
    } finally {
      small.recycle()
    }
  }

  /** Whether the file asks to be shown rotated, which reading it in strips would ignore. */
  private fun isTurned(uri: Uri): Boolean = try {
    val normal = listOf(ExifInterface.ORIENTATION_UNDEFINED, ExifInterface.ORIENTATION_NORMAL)
    ImageFiles.open(context, uri).use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, normal.first()) !in normal
    }
  } catch (error: IOException) {
    false // A format without this information.
  }

  /** Null for formats that cannot be read in strips, such as GIF. */
  private fun regionDecoder(uri: Uri): BitmapRegionDecoder? = try {
    ImageFiles.open(context, uri).use {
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
