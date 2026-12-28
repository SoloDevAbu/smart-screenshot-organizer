package com.solodevabu.screenshotengine

import android.content.Context
import android.os.Build
import android.provider.MediaStore
import android.provider.MediaStore.Images.Media
import org.json.JSONArray

/** Finds screenshots in the phone's media index. Never opens the images themselves. */
object ScreenshotLibrary {
  /** Screenshot folders have this name on every brand, also when the phone is not in English. */
  private const val PATTERN = "%screenshot%"
  private const val IDS_PER_QUERY = 500

  /**
   * Changes whenever any photo is added, changed or deleted, or a memory card comes or goes. Null
   * when the system cannot tell, so the library has to be read again.
   */
  fun state(context: Context): String? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
    return try {
      val generation = MediaStore.getGeneration(context, MediaStore.VOLUME_EXTERNAL_PRIMARY)
      val volumes = MediaStore.getExternalVolumeNames(context).sorted()
      "${MediaStore.getVersion(context)} $generation $volumes"
    } catch (error: IllegalArgumentException) {
      null // The storage is not available at the moment.
    }
  }

  /**
   * Every screenshot as a JSON list of [id, taken, modified, width, height, bytes], times in
   * milliseconds. SQLite reads it as it is, so large libraries cost JavaScript almost no memory.
   */
  fun list(context: Context): String {
    val columns = arrayOf(
      Media._ID, Media.DATE_TAKEN, Media.DATE_ADDED, Media.DATE_MODIFIED, Media.WIDTH, Media.HEIGHT,
      Media.SIZE
    )
    @Suppress("DEPRECATION") // The replacement needs Android 10.
    val path = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Media.RELATIVE_PATH else Media.DATA
    val where = "$path LIKE ? OR ${Media.DISPLAY_NAME} LIKE ?"
    val rows = JSONArray()
    context.contentResolver
      .query(Media.EXTERNAL_CONTENT_URI, columns, where, arrayOf(PATTERN, PATTERN), null)
      ?.use { cursor ->
        while (cursor.moveToNext()) {
          val modified = cursor.getLong(3) * 1000
          // Without a stored date: a copy to a new phone keeps "modified", an edit keeps "added".
          val taken = cursor.getLong(1).takeIf { it > 0 } ?: minOf(cursor.getLong(2) * 1000, modified)
          rows.put(
            JSONArray()
              .put(cursor.getString(0))
              .put(taken)
              .put(modified)
              .put(cursor.getInt(4))
              .put(cursor.getInt(5))
              .put(cursor.getLong(6))
          )
        }
      } ?: throw IllegalStateException("The photo library is not available")
    return rows.toString()
  }

  /** Those of [assetIds] that are still in the library. */
  fun existing(context: Context, assetIds: List<String>): List<String> =
    assetIds.mapNotNull { it.toLongOrNull() }.chunked(IDS_PER_QUERY).flatMap { ids ->
      val where = "${Media._ID} IN (${ids.joinToString(",")})"
      val found = ArrayList<String>()
      context.contentResolver
        .query(Media.EXTERNAL_CONTENT_URI, arrayOf(Media._ID), where, null, null)
        ?.use { cursor -> while (cursor.moveToNext()) found.add(cursor.getString(0)) }
        ?: throw IllegalStateException("The photo library is not available")
      found
    }
}
