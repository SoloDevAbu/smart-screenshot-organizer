package com.solodevabu.screenshotengine

import android.content.ContentResolver
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import org.json.JSONArray

/** Gives received images an address that works like the one of a photo. */
class ImportedImagesProvider : FileProvider(R.xml.imported_images)

/** Images that other apps shared with this one. The app keeps the only copy. */
object ImportedImages {
  private fun store(context: Context) = ImageStore(File(context.filesDir, "imported"))

  private fun authority(context: Context) = "${context.packageName}.imported"

  /** Every image as a JSON list of [address, received, bytes], the time in milliseconds. */
  fun list(context: Context): String {
    val rows = JSONArray()
    for (file in store(context).list()) {
      val uri = Uri.Builder().scheme(ContentResolver.SCHEME_CONTENT).authority(authority(context))
        .appendPath("images").appendPath(file.name).build()
      rows.put(JSONArray().put(uri.toString()).put(file.lastModified()).put(file.length()))
    }
    return rows.toString()
  }

  fun delete(context: Context, uris: List<String>) {
    val store = store(context)
    for (uri in uris.map(Uri::parse)) {
      if (uri.authority != authority(context)) throw IOException("Not a shared image")
      store.delete(uri.lastPathSegment.orEmpty())
    }
  }

  /** Keeps a copy of an image from another app, whose permission to read it ends soon. */
  fun add(context: Context, uri: Uri) {
    // Another app could name one of this app's own files here.
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) throw IOException("Not a shared image")
    if (uri.authority == authority(context)) return // It is here already.
    ImageFiles.open(context, uri).use { store(context).add(it, ::typeOf) }
  }

  private fun typeOf(file: File): String? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    return when (val type = bounds.outMimeType) {
      "image/jpeg" -> "jpg"
      "image/heif" -> "heic"
      "image/png", "image/webp", "image/gif", "image/heic", "image/avif", "image/bmp" ->
        type.substringAfter('/')
      else -> null
    }
  }
}
