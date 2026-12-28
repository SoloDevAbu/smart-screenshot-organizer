package com.solodevabu.screenshotengine

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class WorkQueueTest {
  @get:Rule
  val folder = TemporaryFolder()

  private lateinit var dir: File
  private lateinit var queue: WorkQueue

  @Before
  fun setUp() {
    dir = File(folder.root, "engine")
    queue = WorkQueue(dir)
  }

  private fun item(id: Long, uri: String) = WorkQueue.Item(id, "v$id", uri)

  /** What a restarted app sees. */
  private fun restart() = WorkQueue(dir)

  @Test
  fun `hands out work in order and cleans up`() {
    queue.replace(listOf(item(1L, "file:///a b.png"), item(2L, "content://media/é")))
    val first = queue.claim()!!
    assertEquals(item(1L, "file:///a b.png"), first.item)
    queue.complete(first, "one")
    val second = queue.claim()!!
    assertEquals(item(2L, "content://media/é"), second.item)
    queue.complete(second, "two")
    assertNull(queue.claim())

    val page = queue.readResults(10)
    assertEquals(listOf("one", "two"), page.lines)
    queue.acknowledge(page.from, page.to)
    assertEquals(emptyList<File>(), dir.listFiles()!!.toList())
  }

  @Test
  fun `resumes at the unfinished image and counts crashes`() {
    queue.replace(listOf(item(1L, "file:///a"), item(2L, "file:///b")))
    queue.complete(queue.claim()!!, "one")
    assertEquals(1, queue.claim()!!.attempt)
    val again = restart().claim()!!
    assertEquals(2L to 2, again.item.id to again.attempt)
    restart().release(again)
    assertEquals(2, restart().claim()!!.attempt)
  }

  @Test
  fun `pages results and ignores a repeated acknowledgement`() {
    queue.replace((1L..3L).map { item(it, "file:///$it") })
    repeat(3) { queue.complete(queue.claim()!!, "r$it") }
    val first = queue.readResults(2)
    assertEquals(listOf("r0", "r1"), first.lines)
    queue.acknowledge(first.from, first.to)
    queue.acknowledge(first.from, first.to)
    assertEquals(listOf("r2"), restart().readResults(2).lines)
  }

  @Test
  fun `drops a half-written line`() {
    queue.replace(listOf(item(1L, "file:///a"), item(2L, "file:///b")))
    queue.complete(queue.claim()!!, "one")
    File(dir, "results").appendText("tw")
    queue.complete(queue.claim()!!, "two")
    assertEquals(listOf("one", "two"), queue.readResults(10).lines)
  }

  @Test
  fun `new work replaces the rest and keeps the results`() {
    queue.replace((1L..3L).map { item(it, "file:///$it") })
    queue.complete(queue.claim()!!, "one")
    queue.replace(listOf(item(9L, "file:///9"), item(2L, "file:///2")))
    assertEquals(9L to 1, queue.claim()!!.let { it.item.id to it.attempt })
    assertEquals(listOf("one"), queue.readResults(10).lines)
  }

  @Test
  fun `new work does not reset the count of an image that crashes the app`() {
    queue.replace(listOf(item(1L, "file:///a"), item(2L, "file:///bad")))
    queue.complete(queue.claim()!!, "one")
    queue.claim()
    restart().replace(listOf(item(3L, "file:///new"), item(2L, "file:///bad")))
    val again = restart().claim()!!
    assertEquals(2L to 2, again.item.id to again.attempt)
    queue.complete(again, "two")
    assertEquals(3L to 1, queue.claim()!!.let { it.item.id to it.attempt })
  }

  @Test
  fun `knows whether work is left`() {
    assertFalse(queue.hasWork())
    queue.replace(listOf(item(1L, "file:///a")))
    assertTrue(queue.hasWork())
    queue.complete(queue.claim()!!, "one")
    assertFalse(queue.hasWork())
    queue.replace(emptyList())
    assertFalse(queue.hasWork())
  }

  @Test(expected = IllegalArgumentException::class)
  fun `rejects an address that would break the file format`() {
    queue.replace(listOf(item(1L, "file:///a\n2\tfile:///b")))
  }
}
