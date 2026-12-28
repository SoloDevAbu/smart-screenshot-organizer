package com.solodevabu.screenshotengine

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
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
    queue.enqueue(listOf(1L to "file:///a b.png", 2L to "content://media/é"))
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
    queue.enqueue(listOf(1L to "file:///a", 2L to "file:///b"))
    queue.complete(queue.claim()!!, "one")
    assertEquals(1, queue.claim()!!.attempt)
    val again = restart().claim()!!
    assertEquals(2L to 2, again.id to again.attempt)
    restart().release(again)
    assertEquals(2, restart().claim()!!.attempt)
  }

  @Test
  fun `pages results and ignores a repeated acknowledgement`() {
    queue.enqueue((1L..3L).map { it to "file:///$it" })
    repeat(3) { queue.complete(queue.claim()!!, "r$it") }
    val first = queue.readResults(2)
    assertEquals(listOf("r0", "r1"), first.lines)
    queue.acknowledge(first.from, first.to)
    queue.acknowledge(first.from, first.to)
    assertEquals(listOf("r2"), restart().readResults(2).lines)
  }

  @Test
  fun `drops a half-written line`() {
    queue.enqueue(listOf(1L to "file:///a"))
    File(dir, "pending").appendText("2\tfile:///hal")
    queue.enqueue(listOf(3L to "file:///c"))
    queue.complete(queue.claim()!!, "one")
    assertEquals(3L, queue.claim()!!.id)
  }

  @Test
  fun `keeps work added while an image is in progress`() {
    queue.enqueue(listOf(1L to "file:///a"))
    val claim = queue.claim()!!
    queue.enqueue(listOf(2L to "file:///b"))
    queue.complete(claim, "one")
    assertNotNull(queue.claim())
  }

  @Test(expected = IllegalArgumentException::class)
  fun `rejects an address that would break the file format`() {
    queue.enqueue(listOf(1L to "file:///a\n2\tfile:///b"))
  }
}
