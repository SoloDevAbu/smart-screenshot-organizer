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

  @Test
  fun `a line at a border is kept once, whichever strip measures it lower`() {
    val (upper, lower) = Strips.split(1800, 1000, 200)
    for ((first, second) in listOf(901 to 898, 898 to 901)) {
      val lines = Strips.Lines(16)
      lines.add(upper, listOf(Strips.Line("a", 100), Strips.Line("a", 200), Strips.Line("b", first)))
      lines.add(lower, listOf(Strips.Line("b", second), Strips.Line("a", 1200)))
      assertEquals("a\na\nb\na", lines.text)
    }
  }

  @Test
  fun `a line far outside the owned part is left to the other strip`() {
    val lines = Strips.Lines(16)
    lines.add(Strips.split(1800, 1000, 200)[0], listOf(Strips.Line("cut off", 990)))
    assertEquals("", lines.text)
  }
}
