package com.solodevabu.screenshotengine

import org.junit.Assert.assertEquals
import org.junit.Test

class StripsTest {
  @Test
  fun `every row belongs to exactly one strip`() {
    for (height in listOf(1, 999, 1000, 1001, 1900, 20_000)) {
      val owned = Strips.split(height, 1000, 101).flatMap { it.owned }
      assertEquals((0 until height).toList(), owned)
    }
  }

  @Test
  fun `strips overlap and stay within the image`() {
    val strips = Strips.split(2500, 1000, 200)
    assertEquals(listOf(0..999, 800..1799, 1600..2499), strips.map { it.rows })
  }
}
