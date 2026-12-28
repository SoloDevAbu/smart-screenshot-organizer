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
   * `items` is every screenshot as a JSON list of [id, taken, modified, width, height, bytes,
   * volume], times in milliseconds. SQLite reads it as it is, so large libraries cost JavaScript
   * almost no memory.
   *
   * `volumes` are the storages that can be read now. Images on a memory card that was taken out are
   * not in the list, but they still exist. `index` changes when Android rebuilt its media index: ids
   * can belong to other images then, and the list can be incomplete for a while.
   */
  fun list(context: Context): Map<String, Any> {
    // Read first: a change while the list is read then shows up at the next sync.
    val index = MediaStore.getVersion(context)
    val volumes = volumes(context)
    val columns = arrayOf(
      Media._ID, Media.DATE_TAKEN, Media.DATE_ADDED, Media.DATE_MODIFIED, Media.WIDTH, Media.HEIGHT,
      Media.SIZE,
      if (hasVolumeNames) Media.VOLUME_NAME else @Suppress("DEPRECATION") Media.DATA
    )
    val path = if (hasVolumeNames) Media.RELATIVE_PATH else @Suppress("DEPRECATION") Media.DATA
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
              .put(cursor.getString(7).let { if (hasVolumeNames) it else volumeOf(it) })
          )
        }
      } ?: throw IllegalStateException("The photo library is not available")
    return mapOf("items" to rows.toString(), "index" to index, "volumes" to volumes)
  }

  private val hasVolumeNames = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

  private fun volumes(context: Context): List<String> =
    if (hasVolumeNames) {
      MediaStore.getExternalVolumeNames(context).toList()
    } else {
      // Null stands for a storage that is not available at the moment.
      context.getExternalFilesDirs(null).filterNotNull().map { volumeOf(it.path) }
    }

  /** "1A2B-3C4D" for "/storage/1A2B-3C4D/Pictures/a.png". */
  private fun volumeOf(path: String?) = path?.split('/')?.getOrNull(2).orEmpty()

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
