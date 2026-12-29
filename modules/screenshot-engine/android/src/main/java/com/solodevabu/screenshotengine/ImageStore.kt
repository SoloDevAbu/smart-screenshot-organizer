package com.solodevabu.screenshotengine

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

/** Image files that belong to the app. Each is named after its content, so none is there twice. */
class ImageStore(private val directory: File) {
  class NotAnImage : IOException("Not a readable image")
  class TooLarge : IOException("The image is too large")

  /**
   * Keeps a copy of [input]. [typeOf] tells the file type of an image, like "png", or null if the
   * file is no image. The copy gets its name last, so a crash never leaves half an image behind.
   */
  fun add(input: InputStream, typeOf: (File) -> String?) {
    if (!directory.isDirectory && !directory.mkdirs()) throw IOException("No folder for images")
    val partial = File.createTempFile("new", PARTIAL, directory)
    try {
      val digest = MessageDigest.getInstance("SHA-256")
      var size = 0L
      partial.outputStream().use { output ->
        val buffer = ByteArray(1 shl 16)
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          size += count
          if (size > MAX_BYTES) throw TooLarge()
          digest.update(buffer, 0, count)
          output.write(buffer, 0, count)
        }
        output.fd.sync()
      }
      val type = typeOf(partial) ?: throw NotAnImage()
      val name = digest.digest().take(16).joinToString("") { "%02x".format(it) }
      val target = File(directory, "$name.$type")
      if (!target.exists() && !partial.renameTo(target)) throw IOException("Could not keep the image")
    } finally {
      partial.delete()
    }
  }

  fun list(): List<File> {
    if (!directory.exists()) return emptyList()
    // An empty list would mean that every image is gone.
    val files = directory.listFiles() ?: throw IOException("The images cannot be listed")
    val (partial, complete) = files.partition { it.name.endsWith(PARTIAL) }
    // What is left when Android ends the app during a copy. Newer ones may still be in progress.
    val old = System.currentTimeMillis() - PARTIAL_AGE
    partial.filter { it.lastModified() < old }.forEach { it.delete() }
    return complete
  }

  fun delete(name: String) {
    if (name.isEmpty() || '/' in name || name.startsWith(".")) throw IOException("Not an image name")
    val file = File(directory, name)
    if (!file.delete() && file.exists()) throw IOException("Could not delete the image")
  }

  private companion object {
    const val PARTIAL = ".partial"
    const val PARTIAL_AGE = 3_600_000L
    /** Far above any screenshot. Protects the storage from an app that never stops sending. */
    const val MAX_BYTES = 100L * 1024 * 1024
  }
}
