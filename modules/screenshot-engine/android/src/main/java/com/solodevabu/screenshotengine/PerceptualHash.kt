package com.solodevabu.screenshotengine

/**
 * Difference hash: the image is averaged down to 9 x 8 grey cells, and each bit says whether a cell
 * is brighter than its right-hand neighbour. Resizing and recompression barely change it.
 */
object PerceptualHash {
  const val COLUMNS = 9
  const val ROWS = 8
  private const val SAMPLES_PER_CELL = 12

  /** [readRow] fills the given array with one row of ARGB pixels. */
  fun compute(width: Int, height: Int, readRow: (y: Int, into: IntArray) -> Unit): String {
    val row = IntArray(width)
    val cells = LongArray(COLUMNS * ROWS)
    val sampleRows = ROWS * SAMPLES_PER_CELL
    val sampleColumns = COLUMNS * SAMPLES_PER_CELL
    for (sy in 0 until sampleRows) {
      readRow(((2 * sy + 1L) * height / (2 * sampleRows)).toInt(), row)
      for (sx in 0 until sampleColumns) {
        val pixel = row[((2 * sx + 1L) * width / (2 * sampleColumns)).toInt()]
        val grey = 299 * (pixel shr 16 and 0xff) + 587 * (pixel shr 8 and 0xff) + 114 * (pixel and 0xff)
        cells[sy / SAMPLES_PER_CELL * COLUMNS + sx / SAMPLES_PER_CELL] += grey.toLong()
      }
    }
    var hash = 0L
    for (y in 0 until ROWS) {
      for (x in 0 until COLUMNS - 1) {
        val brighter = cells[y * COLUMNS + x] > cells[y * COLUMNS + x + 1]
        hash = (hash shl 1) or (if (brighter) 1L else 0L)
      }
    }
    return java.lang.Long.toHexString(hash).padStart(16, '0')
  }
}
