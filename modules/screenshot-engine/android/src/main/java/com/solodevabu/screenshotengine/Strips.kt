package com.solodevabu.screenshotengine

/**
 * Cuts a tall image (a scrolling screenshot) into overlapping strips, so its text is read at full
 * sharpness without holding the whole image in memory. Every line of text belongs to exactly one
 * strip: the one whose [Strip.owned] range holds the line's middle.
 */
object Strips {
  /** Rows to read, and the part of them whose text counts. Both exclude the end. */
  data class Strip(val rows: IntRange, val owned: IntRange)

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
