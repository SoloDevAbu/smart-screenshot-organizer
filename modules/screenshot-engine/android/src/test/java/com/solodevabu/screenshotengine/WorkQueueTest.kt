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

  /** What a restarted app sees. */
  private fun restart() = WorkQueue(dir)

  @Test
  fun `hands out work in order and cleans up`() {
    queue.replace(listOf(1L to "file:///a b.png", 2L to "content://media/é"))
    val first = queue.claim()!!
    assertEquals(1L to "file:///a b.png", first.id to first.uri)
    queue.complete(first, "one")
    val second = queue.claim()!!
    assertEquals(2L to "content://media/é", second.id to second.uri)
    queue.complete(second, "two")
    assertNull(queue.claim())

    val page = queue.readResults(10)
    assertEquals(listOf("one", "two"), page.lines)
    queue.acknowledge(page.from, page.to)
    assertEquals(emptyList<File>(), dir.listFiles()!!.toList())
  }

  @Test
  fun `resumes at the unfinished image and counts crashes`() {
    queue.replace(listOf(1L to "file:///a", 2L to "file:///b"))
    queue.complete(queue.claim()!!, "one")
    assertEquals(1, queue.claim()!!.attempt)
    val again = restart().claim()!!
    assertEquals(2L to 2, again.id to again.attempt)
    restart().release(again)
    assertEquals(2, restart().claim()!!.attempt)
  }

  @Test
  fun `pages results and ignores a repeated acknowledgement`() {
    queue.replace((1L..3L).map { it to "file:///$it" })
    repeat(3) { queue.complete(queue.claim()!!, "r$it") }
    val first = queue.readResults(2)
    assertEquals(listOf("r0", "r1"), first.lines)
    queue.acknowledge(first.from, first.to)
    queue.acknowledge(first.from, first.to)
    assertEquals(listOf("r2"), restart().readResults(2).lines)
  }

  @Test
  fun `drops a half-written line`() {
    queue.replace(listOf(1L to "file:///a", 2L to "file:///b"))
    queue.complete(queue.claim()!!, "one")
    File(dir, "results").appendText("tw")
    queue.complete(queue.claim()!!, "two")
    assertEquals(listOf("one", "two"), queue.readResults(10).lines)
  }

  @Test
  fun `new work replaces the rest and keeps the results`() {
    queue.replace((1L..3L).map { it to "file:///$it" })
    queue.complete(queue.claim()!!, "one")
    queue.replace(listOf(9L to "file:///9", 2L to "file:///2"))
    assertEquals(9L to 1, queue.claim()!!.let { it.id to it.attempt })
    assertEquals(listOf("one"), queue.readResults(10).lines)
  }

  @Test
  fun `knows whether work is left`() {
    assertFalse(queue.hasWork())
    queue.replace(listOf(1L to "file:///a"))
    assertTrue(queue.hasWork())
    queue.complete(queue.claim()!!, "one")
    assertFalse(queue.hasWork())
    queue.replace(emptyList())
    assertFalse(queue.hasWork())
  }

  @Test(expected = IllegalArgumentException::class)
  fun `rejects an address that would break the file format`() {
    queue.replace(listOf(1L to "file:///a\n2\tfile:///b"))
  }
}
