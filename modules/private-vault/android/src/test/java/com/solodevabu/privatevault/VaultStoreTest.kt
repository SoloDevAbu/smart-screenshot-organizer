package com.solodevabu.privatevault

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.random.Random
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class VaultStoreTest {
  @get:Rule
  val folder = TemporaryFolder()

  private val key = ByteArray(32) { it.toByte() }
  private val otherKey = ByteArray(32) { 7 }
  private val code = "0123456789ABCDEFGHJKMNPQRSTV"
  private val meta = "{\"name\":\"secret-name.png\"}".toByteArray()
  private val thumbnail = "small picture".toByteArray()

  private fun store(name: String = "vault") = VaultStore(File(folder.root, name))
  private fun VaultStore.put(content: ByteArray) = add(key, meta, thumbnail) { ByteArrayInputStream(content) }
  private fun VaultStore.content(id: String, vaultKey: ByteArray = key) =
    ByteArrayOutputStream().also { copyContent(vaultKey, id, it) }.toByteArray()
  private fun item(id: String) = File(folder.root, "vault/items/$id")
  private fun backup(from: VaultStore) = ByteArrayOutputStream().also(from::writeBackup).toByteArray()
  private fun VaultStore.restore(backup: ByteArray, code: String = this@VaultStoreTest.code) =
    restoreBackup(otherKey, code, ByteArrayInputStream(backup))

  @Test
  fun `returns exactly what was put in, at every chunk border`() {
    val chunk = VaultFormat.CHUNK
    for (size in listOf(0, 1, chunk - 1, chunk, chunk + 1, 2 * chunk, 2 * chunk + 5)) {
      val content = Random(size).nextBytes(size)
      val id = store().put(content)
      assertArrayEquals(content, store().content(id))
      assertArrayEquals(thumbnail, store().readThumbnail(key, id))
      val (savedMeta, savedSize) = store().readMeta(key, id)
      assertArrayEquals(meta, savedMeta)
      assertEquals(size.toLong(), savedSize)
    }
  }

  @Test
  fun `leaves nothing readable on disk`() {
    val store = store()
    store.saveRecovery(VaultFormat.writeRecovery(key, code))
    store.put("content that must stay private".repeat(5000).toByteArray())
    val files = folder.root.walk().filter { it.isFile }.toList()
    assertEquals(2, files.size)
    for (file in files) {
      val text = file.name + String(file.readBytes(), Charsets.ISO_8859_1)
      for (secret in listOf("private", "secret-name", "small picture", code)) {
        assertFalse("$secret in ${file.name}", secret in text)
      }
    }
  }

  @Test
  fun `notices every kind of change to a file`() {
    val store = store()
    val id = store.put(Random(1).nextBytes(VaultFormat.CHUNK + 100))
    val file = item(id)
    val good = file.readBytes()
    // One byte in the header, the details, the thumbnail and each chunk.
    for (position in listOf(0, 6, 25, 38, 60, 100, 200, good.size - 200, good.size - 1)) {
      file.writeBytes(good.clone().also { it[position] = (it[position] + 1).toByte() })
      assertThrows("Byte $position", DamagedFileException::class.java) {
        store.readThumbnail(key, id)
        store.content(id)
      }
    }
    // Cut exactly between two chunks, so that every remaining chunk is still valid.
    file.writeBytes(good.copyOf(good.size - 116))
    assertThrows(DamagedFileException::class.java) { store.content(id) }
    file.writeBytes(good.copyOf(20))
    assertThrows(DamagedFileException::class.java) { store.content(id) }
  }

  @Test
  fun `another key opens nothing`() {
    val id = store().put(byteArrayOf(1, 2, 3))
    assertThrows(DamagedFileException::class.java) { store().readMeta(otherKey, id) }
  }

  @Test
  fun `a failed add leaves nothing behind`() {
    assertThrows(java.io.IOException::class.java) {
      store().add(key, meta, thumbnail) { throw java.io.IOException("gone") }
    }
    assertEquals(0, item("").list()!!.size)
  }

  @Test
  fun `clears what a crash left behind, and ignores foreign files`() {
    val id = store().put(byteArrayOf(1))
    item("$id.tmp").writeText("half")
    item("notes.txt").writeText("?")
    assertEquals(listOf(id), store().ids())
    assertFalse(item("$id.tmp").exists())
    assertThrows(IllegalArgumentException::class.java) { store().remove("../recovery.key") }
  }

  @Test
  fun `the recovery code returns the key, however it is typed`() {
    val recovery = VaultFormat.writeRecovery(key, code)
    assertEquals(VaultFormat.RECOVERY_SIZE, recovery.size)
    assertArrayEquals(key, VaultFormat.openRecovery(recovery, code))
    assertArrayEquals(key, VaultFormat.openRecovery(recovery, " oi23-4567 89ab-cdef ghjk-mnpq rstv"))
    assertEquals(code, VaultFormat.readRecoveryCode(recovery, key))
    for (wrong in listOf("", "1123456789ABCDEFGHJKMNPQRSTV", code.dropLast(1))) {
      assertThrows(WrongRecoveryCodeException::class.java) { VaultFormat.openRecovery(recovery, wrong) }
    }
    assertTrue(Regex("[0-9A-HJKMNP-TV-Z]{28}").matches(VaultFormat.newRecoveryCode()))
  }

  @Test
  fun `a backup restores into another vault, once`() {
    val from = store()
    from.saveRecovery(VaultFormat.writeRecovery(key, code))
    val big = Random(3).nextBytes(3 * VaultFormat.CHUNK)
    val ids = listOf(from.put(big), from.put(byteArrayOf(9)))
    val backup = backup(from)

    val to = store("new-phone")
    assertThrows(WrongRecoveryCodeException::class.java) { to.restore(backup, VaultFormat.newRecoveryCode()) }
    assertEquals(VaultStore.RestoreResult(2, 0, 0), to.restore(backup))
    assertArrayEquals(big, to.content(ids[0], otherKey))
    assertArrayEquals(meta, to.readMeta(otherKey, ids[1]).first)
    assertEquals(VaultStore.RestoreResult(0, 2, 0), to.restore(backup))
  }

  @Test
  fun `a damaged or cut backup keeps every item that is intact`() {
    val from = store()
    from.saveRecovery(VaultFormat.writeRecovery(key, code))
    repeat(3) { from.put(ByteArray(1000) { 5 }) }
    val backup = backup(from)

    val damaged = backup.clone().also { it[5 + VaultFormat.RECOVERY_SIZE + 8 + 300] = 0 }
    assertEquals(VaultStore.RestoreResult(2, 0, 1), store("a").restore(damaged))
    assertThrows(java.io.IOException::class.java) { store("b").restore(backup.copyOf(backup.size - 500)) }
    assertEquals(2, store("b").ids().size)
    val error = assertThrows(DamagedFileException::class.java) { store("c").restore("Not a backup".toByteArray()) }
    assertEquals("This is not a vault backup", error.message)
  }

  @Test
  fun `an empty file does not cut a backup short, and a backup repairs damaged items`() {
    val from = store()
    from.saveRecovery(VaultFormat.writeRecovery(key, code))
    val ids = List(3) { from.put(ByteArray(1000) { 5 }) }
    val good = backup(from)
    item(ids[1]).writeBytes(ByteArray(0))
    assertEquals(VaultStore.RestoreResult(2, 0, 0), store("new").restore(backup(from)))
    assertEquals(
      VaultStore.RestoreResult(1, 2, 0),
      from.restoreBackup(key, code, ByteArrayInputStream(good))
    )
    assertArrayEquals(ByteArray(1000) { 5 }, from.content(ids[1]))
  }

  /** The same file is opened by the Swift test, which proves that both systems share one format. */
  @Test
  fun `opens the shared sample backup`() {
    val sample = File("../fixtures/sample.ssovault").readBytes()
    val store = store("sample")
    assertEquals(VaultStore.RestoreResult(1, 0, 0), store.restore(sample))
    val id = store.ids().single()
    assertEquals("000102030405060708090a0b0c0d0e0f", id)
    assertEquals("{\"name\":\"sample.png\"}", String(store.readMeta(otherKey, id).first))
    assertEquals("thumbnail", String(store.readThumbnail(otherKey, id)))
    assertEquals("A".repeat(70_000), String(store.content(id, otherKey)))
  }

  @Test
  fun `derives keys as RFC 5869 describes`() {
    // Test case 1, first 32 bytes.
    val derived = VaultFormat.derive(ByteArray(22) { 0x0b }, ByteArray(13) { it.toByte() }, "")
    val expected = javax.crypto.Mac.getInstance("HmacSHA256").run {
      init(javax.crypto.spec.SecretKeySpec(ByteArray(13) { it.toByte() }, "HmacSHA256"))
      val extracted = doFinal(ByteArray(22) { 0x0b })
      assertEquals("077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5", extracted.toHex())
      init(javax.crypto.spec.SecretKeySpec(extracted, "HmacSHA256"))
      doFinal(byteArrayOf(1))
    }
    assertArrayEquals(expected, derived)
  }
}
