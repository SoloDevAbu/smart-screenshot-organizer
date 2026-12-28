package com.solodevabu.screenshotengine

import kotlin.math.abs

/**
 * Cuts a tall image (a scrolling screenshot) into overlapping strips, so its text is read at full
 * sharpness without holding the whole image in memory. A line of text belongs to the strip whose
 * [Strip.owned] range holds the line's middle.
 */
object Strips {
  /** Rows to read, and the part of them whose text counts. Both exclude the end. */
  data class Strip(val rows: IntRange, val owned: IntRange)

  /** [middle] is the row of the whole image at the line's vertical centre. */
  data class Line(val text: String, val middle: Int)

  /**
   * Collects the lines of all strips. The same line can be measured a few rows apart in two strips,
   * so near a border both may offer it, within [margin] rows, and the repeat is dropped.
   */
  class Lines(private val margin: Int) {
    private val kept = ArrayList<Line>()
    val text get() = kept.joinToString("\n") { it.text }

    fun add(strip: Strip, found: List<Line>) {
      val area = strip.owned.first - margin..strip.owned.last + margin
      val new = found.filter { line ->
        line.middle in area &&
          kept.none { it.text == line.text && abs(it.middle - line.middle) <= margin }
      }
      kept.addAll(new)
    }
  }

  fun split(height: Int, stripHeight: Int, overlap: Int): List<Strip> {
    require(stripHeight > overlap && overlap >= 0)
    val strips = ArrayList<Strip>()
    var top = 0
    while (true) {
      val bottom = minOf(height, top + stripHeight)
      val isLast = bottom == height
      val ownedTop = if (top == 0) 0 else top + overlap / 2
      val ownedBottom = if (isLast) height else bottom - (overlap - overlap / 2)
      strips.add(Strip(top until bottom, ownedTop until ownedBottom))
      if (isLast) return strips
      top = bottom - overlap
    }
  }
}
