package com.solodevabu.screenshotengine

import java.io.File
import java.io.IOException
import java.io.InputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ImageStoreTest {
  @get:Rule
  val folder = TemporaryFolder()

  private lateinit var dir: File
  private lateinit var store: ImageStore

  @Before
  fun setUp() {
    dir = File(folder.root, "imported")
    store = ImageStore(dir)
  }

  private fun add(content: String, type: String? = "png") =
    store.add(content.byteInputStream()) { type }

  private fun names() = dir.list().orEmpty().sorted()

  @Test
  fun `keeps the same image once`() {
    assertTrue(store.list().isEmpty())
    add("one")
    add("one")
    add("two", "jpg")
    // The first half of the SHA-256 of "one".
    assertTrue("7692c3ad3540bb803c020b3aee66cd88.png" in names())
    assertEquals(2, store.list().size)
  }

  @Test
  fun `leaves nothing behind when it fails`() {
    assertThrows(ImageStore.NotAnImage::class.java) { add("text", null) }
    val broken = object : InputStream() {
      override fun read() = throw IOException("The other app was closed")
    }
    assertThrows(IOException::class.java) { store.add(broken) { "png" } }
    val endless = object : InputStream() {
      override fun read() = 0
      override fun read(target: ByteArray, offset: Int, length: Int) = length
    }
    assertThrows(ImageStore.TooLarge::class.java) { store.add(endless) { "png" } }
    assertEquals(emptyList<String>(), names())
  }

  @Test
  fun `clears up old unfinished copies only`() {
    add("one")
    val old = File(dir, "new1.partial").apply { writeText("o") }
    old.setLastModified(System.currentTimeMillis() - 7_200_000)
    File(dir, "new2.partial").writeText("n")
    assertEquals(1, store.list().size)
    assertEquals(listOf("7692c3ad3540bb803c020b3aee66cd88.png", "new2.partial"), names())
  }

  @Test
  fun `does not report an empty list when it cannot read the folder`() {
    dir.writeText("not a folder")
    assertThrows(IOException::class.java) { store.list() }
  }

  @Test
  fun `deletes only inside its folder`() {
    add("one")
    val outside = folder.newFile("outside")
    for (name in listOf("", "../outside", ".hidden")) {
      assertThrows(IOException::class.java) { store.delete(name) }
    }
    store.delete(names().single())
    store.delete("gone.png")
    assertEquals(emptyList<String>(), names())
    assertTrue(outside.exists())
  }
}
