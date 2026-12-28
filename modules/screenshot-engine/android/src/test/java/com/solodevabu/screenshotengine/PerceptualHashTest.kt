package com.solodevabu.screenshotengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PerceptualHashTest {
  private fun grey(value: Int) = (0xff shl 24) or (value shl 16) or (value shl 8) or value

  private fun hash(width: Int, height: Int, brightness: (Double, Double) -> Double) =
    PerceptualHash.compute(width, height) { y, row ->
      for (x in row.indices) row[x] = grey((brightness(x / width.toDouble(), y / height.toDouble()) * 255).toInt())
    }

  private fun distance(a: String, b: String) =
    java.lang.Long.bitCount(java.lang.Long.parseUnsignedLong(a, 16) xor java.lang.Long.parseUnsignedLong(b, 16))

  private val waves = { x: Double, y: Double -> 0.5 + 0.5 * Math.sin(9 * x + 5 * y) * Math.cos(7 * y) }

  @Test
  fun `flat and falling images have known hashes`() {
    assertEquals("0000000000000000", hash(100, 200) { _, _ -> 0.5 })
    assertEquals("ffffffffffffffff", hash(90, 80) { x, _ -> 1 - x })
  }

  @Test
  fun `resizing barely changes the hash but another image does`() {
    val original = hash(1080, 2400, waves)
    assertTrue(distance(original, hash(540, 1200, waves)) <= 2)
    assertTrue(distance(original, hash(1080, 2400) { x, y -> waves(y, x) }) > 10)
  }

  @Test
  fun `works on tiny images`() {
    assertEquals(16, hash(1, 1) { _, _ -> 1.0 }.length)
  }
}
