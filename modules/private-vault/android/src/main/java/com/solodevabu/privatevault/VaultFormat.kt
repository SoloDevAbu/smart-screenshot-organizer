package com.solodevabu.privatevault

import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class DamagedFileException(message: String, cause: Throwable? = null) : IOException(message, cause)
class WrongRecoveryCodeException : Exception("This recovery code does not match")

/**
 * The encrypted file formats. `ios/VaultFormat.swift` implements the same ones, so a backup made on
 * one system opens on the other: change both together, and raise [VERSION].
 *
 * Everything uses AES-256-GCM, which also detects any change to a file. The vault has one random
 * 32-byte vault key. Each file is encrypted with its own key, derived from the vault key and a
 * random salt, so counting nonces from zero never repeats one.
 *
 * Item:     "SSOV" version id[16] salt[16] metaSize:u32 thumbnailSize:u32 meta thumbnail content
 * Recovery: "SSOK" version salt[16] vault key, sealed by the recovery code; the code, sealed by the vault key
 * Backup:   "SSOB" version recovery (size:u64 item)* 0:u64
 */
object VaultFormat {
  const val VERSION: Byte = 1
  const val KEY_SIZE = 32
  const val ID_SIZE = 16
  const val CHUNK = 64 * 1024
  private const val SALT_SIZE = 16
  private const val NONCE_SIZE = 12
  private const val TAG_SIZE = 16
  private const val HEADER_SIZE = 4 + 1 + ID_SIZE + SALT_SIZE + 4 + 4
  private const val MAX_META = 64 * 1024
  private const val MAX_THUMBNAIL = 1024 * 1024
  private const val META: Byte = 1
  private const val THUMBNAIL: Byte = 2
  private const val CONTENT: Byte = 3

  /** Without the letters I, L, O and U, which are easy to misread. 28 characters hold 140 random bits. */
  private const val CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
  private const val CODE_SIZE = 28
  const val RECOVERY_SIZE = 4 + 1 + SALT_SIZE + KEY_SIZE + TAG_SIZE + CODE_SIZE + TAG_SIZE

  private val random = SecureRandom()

  fun randomBytes(size: Int) = ByteArray(size).also(random::nextBytes)

  // Items

  /** The opened start of an item. Its pictures are read separately, so lists stay fast. */
  class Item internal constructor(
    val id: ByteArray,
    val meta: ByteArray,
    private val header: ByteArray,
    private val thumbnailSize: Int,
    private val cipher: SectionCipher
  ) {
    /** Reads on from where [openItem] stopped. */
    fun readThumbnail(input: InputStream): ByteArray =
      cipher.open(THUMBNAIL, 0, true, header, readExactly(input, thumbnailSize + TAG_SIZE))

    fun skipThumbnail(input: InputStream) {
      readExactly(input, thumbnailSize + TAG_SIZE)
    }

    /**
     * Decrypts the picture piece by piece. A failure can come after some output was written, so
     * callers must throw that output away.
     */
    fun readContent(input: InputStream, output: OutputStream) {
      var current = ByteArray(CHUNK + TAG_SIZE)
      var next = ByteArray(CHUNK + TAG_SIZE)
      var size = fill(input, current)
      var index = 0
      while (true) {
        val following = if (size == current.size) fill(input, next) else 0
        output.write(cipher.open(CONTENT, index++, following == 0, header, current, size))
        if (following == 0) return
        current = next.also { next = current }
        size = following
      }
    }

    /** Size of the decrypted picture in a file of [fileSize] bytes. */
    fun contentSize(fileSize: Long): Long {
      val sealed = fileSize - HEADER_SIZE - meta.size - thumbnailSize - 2 * TAG_SIZE
      val chunks = (sealed + CHUNK + TAG_SIZE - 1) / (CHUNK + TAG_SIZE)
      return maxOf(0, sealed - chunks * TAG_SIZE)
    }
  }

  /**
   * Encrypts a picture as it is written, one chunk in memory at a time. The item is only complete
   * after [finish]. Closing without it leaves a file that cannot be opened.
   */
  class ItemWriter(
    vaultKey: ByteArray,
    id: ByteArray,
    meta: ByteArray,
    thumbnail: ByteArray,
    private val output: OutputStream
  ) : OutputStream() {
    private val header: ByteArray
    private val cipher: SectionCipher
    private val chunk = ByteArray(CHUNK)
    private var filled = 0
    private var index = 0

    init {
      require(id.size == ID_SIZE && meta.size <= MAX_META && thumbnail.size <= MAX_THUMBNAIL)
      val salt = randomBytes(SALT_SIZE)
      header = ByteBuffer.allocate(HEADER_SIZE)
        .put(magic('V')).put(id).put(salt).putInt(meta.size).putInt(thumbnail.size).array()
      cipher = SectionCipher(derive(vaultKey, salt, "sso-vault item"))
      output.write(header)
      output.write(cipher.seal(META, 0, true, header, meta))
      output.write(cipher.seal(THUMBNAIL, 0, true, header, thumbnail))
    }

    override fun write(byte: Int) = write(byteArrayOf(byte.toByte()), 0, 1)

    override fun write(data: ByteArray, offset: Int, length: Int) {
      var from = offset
      while (from < offset + length) {
        // Only when more follows, because the last chunk is marked as the last.
        if (filled == CHUNK) flushChunk(isLast = false)
        val count = minOf(CHUNK - filled, offset + length - from)
        data.copyInto(chunk, filled, from, from + count)
        filled += count
        from += count
      }
    }

    fun finish() = flushChunk(isLast = true)

    private fun flushChunk(isLast: Boolean) {
      output.write(cipher.seal(CONTENT, index++, isLast, header, chunk, filled))
      filled = 0
    }
  }

  fun openItem(vaultKey: ByteArray, input: InputStream): Item {
    val header = readExactly(input, HEADER_SIZE)
    val fields = ByteBuffer.wrap(header)
    checkMagic(fields, 'V')
    val id = ByteArray(ID_SIZE).also(fields::get)
    val salt = ByteArray(SALT_SIZE).also(fields::get)
    val metaSize = fields.getInt()
    val thumbnailSize = fields.getInt()
    if (metaSize !in 0..MAX_META || thumbnailSize !in 0..MAX_THUMBNAIL) {
      throw DamagedFileException("Damaged vault item")
    }
    val cipher = SectionCipher(derive(vaultKey, salt, "sso-vault item"))
    val meta = cipher.open(META, 0, true, header, readExactly(input, metaSize + TAG_SIZE))
    return Item(id, meta, header, thumbnailSize, cipher)
  }

  // Recovery

  fun newRecoveryCode(): String =
    randomBytes(CODE_SIZE).joinToString("") { CODE_LETTERS[it.toInt() and 31].toString() }

  /** Accepts spaces, dashes, small letters, and the letters people confuse with digits. */
  private fun normalize(code: String): ByteArray = code.uppercase()
    .replace('O', '0').replace('I', '1').replace('L', '1')
    .filter { it in CODE_LETTERS }.toByteArray(Charsets.US_ASCII)

  fun writeRecovery(vaultKey: ByteArray, code: String): ByteArray {
    val salt = randomBytes(SALT_SIZE)
    val header = magic('K') + salt
    val codeBytes = normalize(code)
    require(codeBytes.size == CODE_SIZE)
    return header +
      SectionCipher(derive(codeBytes, salt, "sso-vault recovery")).seal(META, 0, true, header, vaultKey) +
      SectionCipher(derive(vaultKey, salt, "sso-vault code")).seal(META, 0, true, header, codeBytes)
  }

  /** The vault key, or [WrongRecoveryCodeException]. */
  fun openRecovery(recovery: ByteArray, code: String): ByteArray {
    val (header, salt) = recoveryHeader(recovery)
    val sealed = recovery.copyOfRange(header.size, header.size + KEY_SIZE + TAG_SIZE)
    val codeBytes = normalize(code)
    if (codeBytes.size != CODE_SIZE) throw WrongRecoveryCodeException()
    try {
      return SectionCipher(derive(codeBytes, salt, "sso-vault recovery")).open(META, 0, true, header, sealed)
    } catch (error: DamagedFileException) {
      throw WrongRecoveryCodeException()
    }
  }

  /** Lets an unlocked vault show its recovery code again. */
  fun readRecoveryCode(recovery: ByteArray, vaultKey: ByteArray): String {
    val (header, salt) = recoveryHeader(recovery)
    val sealed = recovery.copyOfRange(header.size + KEY_SIZE + TAG_SIZE, recovery.size)
    return SectionCipher(derive(vaultKey, salt, "sso-vault code"))
      .open(META, 0, true, header, sealed).toString(Charsets.US_ASCII)
  }

  private fun recoveryHeader(recovery: ByteArray): Pair<ByteArray, ByteArray> {
    if (recovery.size != RECOVERY_SIZE) throw DamagedFileException("Damaged recovery file")
    val fields = ByteBuffer.wrap(recovery)
    checkMagic(fields, 'K')
    val salt = ByteArray(SALT_SIZE).also(fields::get)
    return recovery.copyOf(fields.position()) to salt
  }

  // Backups

  /** [items] are already encrypted, so this only copies them. */
  fun writeBackup(recovery: ByteArray, items: Sequence<Pair<Long, () -> InputStream>>, output: OutputStream) {
    output.write(magic('B'))
    output.write(recovery)
    for ((size, open) in items) {
      output.write(ByteBuffer.allocate(8).putLong(size).array())
      open().use { it.copyTo(output, CHUNK) }
    }
    output.write(ByteArray(8))
  }

  /** The recovery part of a backup. [input] then continues with [readBackupItems]. */
  fun readBackupRecovery(input: InputStream): ByteArray {
    val start = try {
      readExactly(input, 5)
    } catch (error: DamagedFileException) {
      throw DamagedFileException("This is not a vault backup")
    }
    checkMagic(ByteBuffer.wrap(start), 'B')
    return readExactly(input, RECOVERY_SIZE)
  }

  /** Calls [body] with a stream of exactly one item, which it may leave half read. */
  fun readBackupItems(input: InputStream, body: (InputStream) -> Unit) {
    while (true) {
      val size = ByteBuffer.wrap(readExactly(input, 8)).getLong()
      if (size == 0L) return
      if (size < 0) throw DamagedFileException("Damaged backup")
      val item = LimitedInput(input, size)
      body(item)
      item.skipRest()
    }
  }

  private class LimitedInput(private val input: InputStream, private var left: Long) : InputStream() {
    override fun read(): Int {
      val one = ByteArray(1)
      return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 0xff
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
      if (left == 0L) return -1
      val count = input.read(buffer, offset, minOf(length.toLong(), left).toInt())
      if (count < 0) throw IncompleteBackupException()
      left -= count
      return count
    }

    fun skipRest() {
      val buffer = ByteArray(CHUNK)
      while (read(buffer, 0, buffer.size) >= 0) { /* Only moves on. */ }
    }
  }

  // Building blocks

  /** Encrypts the parts of one file. The nonce says which part it is and whether it is the last. */
  internal class SectionCipher(key: ByteArray) {
    private val key = SecretKeySpec(key, "AES")
    private val cipher = Cipher.getInstance("AES/GCM/NoPadding")

    fun seal(section: Byte, index: Int, isLast: Boolean, header: ByteArray, data: ByteArray, size: Int = data.size): ByteArray {
      start(Cipher.ENCRYPT_MODE, section, index, isLast, header)
      return cipher.doFinal(data, 0, size)
    }

    fun open(section: Byte, index: Int, isLast: Boolean, header: ByteArray, data: ByteArray, size: Int = data.size): ByteArray {
      start(Cipher.DECRYPT_MODE, section, index, isLast, header)
      try {
        return cipher.doFinal(data, 0, size)
      } catch (error: AEADBadTagException) {
        throw DamagedFileException("Damaged vault file", error)
      }
    }

    private fun start(mode: Int, section: Byte, index: Int, isLast: Boolean, header: ByteArray) {
      val nonce = ByteBuffer.allocate(NONCE_SIZE)
        .put(section).putInt(7, index).put(11, if (isLast) 1 else 0).array()
      cipher.init(mode, key, GCMParameterSpec(TAG_SIZE * 8, nonce))
      cipher.updateAAD(header)
    }
  }

  /** HKDF with SHA-256 (RFC 5869) for one 32-byte key. */
  internal fun derive(secret: ByteArray, salt: ByteArray, purpose: String): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(salt, "HmacSHA256"))
    val extracted = mac.doFinal(secret)
    mac.init(SecretKeySpec(extracted, "HmacSHA256"))
    mac.update(purpose.toByteArray(Charsets.US_ASCII))
    return mac.doFinal(byteArrayOf(1))
  }

  private fun fill(input: InputStream, buffer: ByteArray): Int {
    var count = 0
    while (count < buffer.size) {
      val read = input.read(buffer, count, buffer.size - count)
      if (read < 0) break
      count += read
    }
    return count
  }

  private fun readExactly(input: InputStream, size: Int): ByteArray = try {
    ByteArray(size).also { DataInputStream(input).readFully(it) }
  } catch (error: EOFException) {
    throw DamagedFileException("The file is incomplete", error)
  }

  private fun magic(kind: Char) = "SSO$kind".toByteArray(Charsets.US_ASCII) + VERSION

  private fun checkMagic(fields: ByteBuffer, kind: Char) {
    val found = ByteArray(5).also(fields::get)
    val expected = magic(kind)
    if (!found.copyOf(4).contentEquals(expected.copyOf(4))) {
      throw DamagedFileException(if (kind == 'B') "This is not a vault backup" else "Damaged vault file")
    }
    if (found[4] != VERSION) throw DamagedFileException("Made by a newer version of the app")
  }
}

class IncompleteBackupException : IOException("The backup is incomplete")
