package com.solodevabu.screenshotengine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.util.Size
import androidx.annotation.RequiresApi
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import kotlin.math.sqrt

/** Opens and decodes images. Everything here blocks and throws [IOException] for unusable images. */
object ImageFiles {
  fun open(context: Context, uri: Uri): InputStream =
    context.contentResolver.openInputStream(uri) ?: throw IOException("Image is not available")

  /** SHA-256 of the file. Reads it in small pieces, so its size does not matter for memory. */
  fun digest(context: Context, uri: Uri): String {
    val digest = MessageDigest.getInstance("SHA-256")
    open(context, uri).use { stream ->
      val piece = ByteArray(64 * 1024)
      while (true) {
        val count = stream.read(piece)
        if (count < 0) break
        digest.update(piece, 0, count)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  /** The size stored in the file, read without decoding the image. */
  fun size(context: Context, uri: Uri): Size {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(context, uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IOException("Not a readable image")
    return Size(bounds.outWidth, bounds.outHeight)
  }

  /** At most [maxPixels] large. Shrinks while decoding, so the full size never exists in memory. */
  fun decode(context: Context, uri: Uri, maxPixels: Long): Bitmap =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      decodeScaled(context, uri, maxPixels)
    } else {
      decodeSampled(context, uri, size(context, uri), maxPixels)
    }

  /** Faster and less exact: only halves the size until it fits. */
  fun decodeSampled(context: Context, uri: Uri, size: Size, maxPixels: Long): Bitmap {
    val options = BitmapFactory.Options().apply { inSampleSize = 1 }
    while (size.width.toLong() * size.height / options.inSampleSize / options.inSampleSize > maxPixels) {
      options.inSampleSize *= 2
    }
    return open(context, uri).use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw IOException("Not a readable image")
  }

  @RequiresApi(Build.VERSION_CODES.P)
  private fun decodeScaled(context: Context, uri: Uri, maxPixels: Long): Bitmap {
    val source = if (uri.scheme == "file") {
      ImageDecoder.createSource(File(requireNotNull(uri.path)))
    } else {
      ImageDecoder.createSource(context.contentResolver, uri)
    }
    return ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      val pixels = info.size.width.toLong() * info.size.height
      if (pixels > maxPixels) {
        val scale = sqrt(maxPixels.toDouble() / pixels)
        decoder.setTargetSize(
          maxOf(1, (info.size.width * scale).toInt()),
          maxOf(1, (info.size.height * scale).toInt())
        )
      }
      // The hash reads pixels, which a hardware bitmap does not allow, and tall images can be larger
      // than the graphics chip accepts in one piece.
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
  }
}
