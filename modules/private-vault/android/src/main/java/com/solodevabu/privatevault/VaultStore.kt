package com.solodevabu.privatevault

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.DigestInputStream
import java.security.DigestOutputStream
import java.security.MessageDigest

/**
 * The vault's files: one per screenshot, plus the recovery file. Everything is written encrypted,
 * to a temporary name first, so a crash never leaves half a file under a real name.
 */
class VaultStore(private val dir: File) {
  data class RestoreResult(val added: Int, val skipped: Int, val damaged: Int)

  private val items = File(dir, "items")
  private val recovery = File(dir, "recovery.key")

  init {
    items.listFiles()?.filter { it.name.endsWith(TEMPORARY) }?.forEach { it.delete() }
  }

  /** The recovery file is written last during setup, so without it there is no vault. */
  val exists: Boolean get() = recovery.isFile

  fun saveRecovery(bytes: ByteArray) = save(recovery) { it.write(bytes) }
  fun readRecovery(): ByteArray = recovery.readBytes()

  fun ids(): List<String> = items.list()?.filter(ID::matches).orEmpty()

  /**
   * Encrypts a picture and reads it back. The original may be deleted once this returns, because
   * the copy is on disk and known to be complete.
   */
  fun add(vaultKey: ByteArray, meta: ByteArray, thumbnail: ByteArray, open: () -> InputStream): String {
    val id = VaultFormat.randomBytes(VaultFormat.ID_SIZE)
    val name = id.toHex()
    val digest = sha256()
    save(file(name)) { output ->
      val writer = VaultFormat.ItemWriter(vaultKey, id, meta, thumbnail, output)
      DigestInputStream(open(), digest).use { it.copyTo(writer, VaultFormat.CHUNK) }
      writer.finish()
    }
    try {
      if (!digest.digest().contentEquals(copyContent(vaultKey, name, Nowhere))) {
        throw IOException("The encrypted copy is not complete")
      }
    } catch (error: Exception) {
      remove(name)
      throw error
    }
    return name
  }

  fun readMeta(vaultKey: ByteArray, id: String): Pair<ByteArray, Long> = open(id) { input ->
    val item = VaultFormat.openItem(vaultKey, input)
    item.meta to item.contentSize(file(id).length())
  }

  fun readThumbnail(vaultKey: ByteArray, id: String): ByteArray = open(id) { input ->
    VaultFormat.openItem(vaultKey, input).readThumbnail(input)
  }

  fun readContent(vaultKey: ByteArray, id: String): ByteArray {
    val size = readMeta(vaultKey, id).second.toInt()
    // Hands out its own buffer, because a copy would double the memory.
    val output = object : ByteArrayOutputStream(size) {
      fun bytes(): ByteArray = if (count == buf.size) buf else toByteArray()
    }
    copyContent(vaultKey, id, output)
    return output.bytes()
  }

  /** Decrypts into [output] and returns the SHA-256 of what was written. */
  fun copyContent(vaultKey: ByteArray, id: String, output: OutputStream): ByteArray = open(id) { input ->
    val digest = sha256()
    val item = VaultFormat.openItem(vaultKey, input)
    item.skipThumbnail(input)
    item.readContent(input, DigestOutputStream(output, digest))
    digest.digest()
  }

  fun remove(id: String) {
    val file = file(id)
    if (!file.delete() && file.exists()) throw IOException("Could not delete the vault item")
  }

  /** Copies the encrypted files as they are. The recovery code opens them on any phone. */
  fun writeBackup(output: OutputStream) {
    // An empty file holds nothing, and its size would read as the end of the backup.
    val files = ids().asSequence().map(::file).filter { it.length() > 0 }
    VaultFormat.writeBackup(readRecovery(), files.map { it.length() to it::inputStream }, output)
  }

  private fun isIntact(vaultKey: ByteArray, id: String): Boolean = try {
    copyContent(vaultKey, id, Nowhere)
    true
  } catch (error: IOException) {
    false // Missing or damaged.
  }

  /**
   * Adds the items of a backup, encrypted for this vault. Items that are already here are skipped,
   * unless they are damaged: then the backup's copy replaces them.
   */
  fun restoreBackup(vaultKey: ByteArray, code: String, input: InputStream): RestoreResult {
    val backupKey = VaultFormat.openRecovery(VaultFormat.readBackupRecovery(input), code)
    var added = 0
    var skipped = 0
    var damaged = 0
    VaultFormat.readBackupItems(input) { stream ->
      try {
        val item = VaultFormat.openItem(backupKey, stream)
        val id = item.id.toHex()
        if (isIntact(vaultKey, id)) {
          skipped++
        } else {
          val thumbnail = item.readThumbnail(stream)
          save(file(id)) { output ->
            val writer = VaultFormat.ItemWriter(vaultKey, item.id, item.meta, thumbnail, output)
            item.readContent(stream, writer)
            writer.finish()
          }
          added++
        }
      } catch (error: DamagedFileException) {
        damaged++
      }
    }
    return RestoreResult(added, skipped, damaged)
  }

  private fun file(id: String): File {
    require(ID.matches(id)) { "Invalid vault item" }
    return File(items, id)
  }

  private inline fun <T> open(id: String, body: (InputStream) -> T): T =
    BufferedInputStream(file(id).inputStream(), VaultFormat.CHUNK).use(body)

  private fun save(target: File, body: (OutputStream) -> Unit) {
    items.mkdirs()
    val temporary = File(items, target.name + TEMPORARY)
    try {
      FileOutputStream(temporary).use {
        body(it)
        it.fd.sync()
      }
      if (!temporary.renameTo(target)) throw IOException("Could not save to the vault")
    } finally {
      temporary.delete()
    }
  }

  private companion object {
    const val TEMPORARY = ".tmp"
    val ID = Regex("[0-9a-f]{32}")
  }
}

/** For reading something only to check it. */
private object Nowhere : OutputStream() {
  override fun write(byte: Int) = Unit
  override fun write(data: ByteArray, offset: Int, length: Int) = Unit
}

internal fun sha256(): MessageDigest = MessageDigest.getInstance("SHA-256")

internal fun ByteArray.toHex() = joinToString("") { "%02x".format(it) }
