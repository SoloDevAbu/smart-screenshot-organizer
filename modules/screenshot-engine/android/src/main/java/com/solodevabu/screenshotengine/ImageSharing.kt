package com.solodevabu.screenshotengine

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.OpenableColumns
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.IOException
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.ensureActive

/** Hands images to other apps, or copies them into a folder that the person chose. */
object ImageSharing {
  private const val PARTIAL = "unfinished copy - "

  /** The system's list of apps. The chosen app may read these images, and nothing else. */
  fun intent(context: Context, uris: List<Uri>): Intent {
    val send = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE)
      .setType(if (uris.size == 1) context.contentResolver.getType(uris[0]) ?: "image/*" else "image/*")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    if (uris.size == 1) {
      send.putExtra(Intent.EXTRA_STREAM, uris[0])
    } else {
      send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
    }
    // The permission to read covers what is in here.
    send.clipData = ClipData.newRawUri(null, uris[0]).apply {
      uris.drop(1).forEach { addItem(ClipData.Item(it)) }
    }
    return Intent.createChooser(send, null)
  }

  class Result(val count: Int, val skipped: Int)

  /**
   * Copies images into [folder]. Those that are there already are left alone, so after an
   * interruption the same export only does the rest. Files of other apps are never replaced.
   */
  suspend fun export(context: Context, uris: List<Uri>, folder: Uri): Result {
    val resolver = context.contentResolver
    val parent = DocumentsContract.buildDocumentUriUsingTree(folder, DocumentsContract.getTreeDocumentId(folder))
    val existing = HashMap<String, MutableSet<Long>>()
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(
      folder, DocumentsContract.getTreeDocumentId(folder)
    )
    val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE)
    val unfinished = ArrayList<Uri>()
    resolver.query(children, columns, null, null, null)?.use { cursor ->
      while (cursor.moveToNext()) {
        val name = cursor.getString(1) ?: continue
        if (name.startsWith(PARTIAL)) {
          unfinished.add(DocumentsContract.buildDocumentUriUsingTree(folder, cursor.getString(0)))
        } else {
          existing.getOrPut(name) { HashSet() }.add(cursor.getLong(2))
        }
      }
    }
    unfinished.forEach { runCatching { DocumentsContract.deleteDocument(resolver, it) } }

    var count = 0
    for (uri in uris) {
      coroutineContext.ensureActive()
      val (name, size) = describe(context, uri) ?: continue
      if (size > 0 && existing[name]?.contains(size) == true) {
        count++
        continue
      }
      // An image that cannot be read is skipped. A copy that cannot be written ends it all.
      val input = try {
        ImageFiles.open(context, uri)
      } catch (error: IOException) {
        continue
      } catch (error: SecurityException) {
        continue
      }
      input.use {
        val type = resolver.getType(uri) ?: "image/png"
        fun create(name: String) = DocumentsContract.createDocument(resolver, parent, type, name)
          ?: throw IOException("Could not save into this folder")
        var copy = create(PARTIAL + name)
        val canRename = canRename(context, copy)
        if (!canRename) {
          DocumentsContract.deleteDocument(resolver, copy)
          copy = create(name)
        }
        try {
          val output = resolver.openOutputStream(copy) ?: throw IOException("Could not save into this folder")
          output.use { input.copyTo(it, 1 shl 16) }
          if (canRename) DocumentsContract.renameDocument(resolver, copy, name)
        } catch (error: Exception) {
          runCatching { DocumentsContract.deleteDocument(resolver, copy) }
          throw error
        }
      }
      existing.getOrPut(name) { HashSet() }.add(size)
      count++
    }
    return Result(count, uris.size - count)
  }

  /** Some online storages cannot. */
  private fun canRename(context: Context, document: Uri): Boolean =
    context.contentResolver.query(document, arrayOf(Document.COLUMN_FLAGS), null, null, null)?.use {
      it.moveToFirst() && it.getInt(0) and Document.FLAG_SUPPORTS_RENAME != 0
    } ?: false

  /** Name and size. Null if the image is gone. */
  private fun describe(context: Context, uri: Uri): Pair<String, Long>? = try {
    val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    context.contentResolver.query(uri, columns, null, null, null)?.use { cursor ->
      if (!cursor.moveToFirst()) return null
      Pair(cursor.getString(0) ?: "Screenshot", if (cursor.isNull(1)) 0L else cursor.getLong(1))
    }
  } catch (error: SecurityException) {
    null
  }

  object ChooseFolder : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String) = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)

    override fun parseResult(input: String, resultCode: Int, intent: Intent?) =
      intent?.data.takeIf { resultCode == Activity.RESULT_OK }
  }
}
