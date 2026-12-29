package com.solodevabu.screenshotengine

import java.io.File
import java.io.RandomAccessFile

/**
 * A crash-safe queue kept in plain files, so background work never opens the app's database.
 *
 * Work is claimed by moving a cursor through `pending`, and results are appended to `results`,
 * which JavaScript reads page by page. Only one line is held in memory at a time. After a crash the
 * same image may be done twice, but none is lost.
 */
class WorkQueue(private val dir: File) {
  /** [stamp] goes back with the result, so that a result for an older version can be recognized. */
  data class Item(val id: Long, val stamp: String, val uri: String)

  data class Claim(val item: Item, val attempt: Int, internal val from: Long, internal val to: Long)
  data class Page(val lines: List<String>, val from: Long, val to: Long)

  private data class Cursor(val offset: Long, val attempts: Int)

  private val pending = File(dir, "pending")
  private val pendingCursor = File(dir, "pending.cursor")
  private val results = File(dir, "results")
  private val resultsCursor = File(dir, "results.cursor")

  /**
   * Replaces the waiting work. Call it only while no image is claimed. A crash in between leaves the
   * old work, which then starts from the beginning.
   *
   * An image that was in progress when the app crashed stays first and keeps its count. Otherwise a
   * harmful image could crash the app forever, because new screenshots would reset the count.
   */
  fun replace(items: List<Item>) = synchronized(LOCK) {
    require(items.none { item -> (item.stamp + item.uri).any { it == '\n' || it == '\t' } }) {
      "Invalid image address"
    }
    val cursor = readCursor(pendingCursor)
    val crashed = if (cursor.attempts > 0) readLine(pending, cursor.offset)?.first else null
    val first = items.find { format(it) == crashed }
    dir.mkdirs()
    val next = File(dir, "pending.tmp")
    next.bufferedWriter().use { out ->
      if (first != null) out.write("${format(first)}\n")
      for (item in items) if (item !== first) out.write("${format(item)}\n")
    }
    pendingCursor.delete()
    check(next.renameTo(pending)) { "Could not save the queue" }
    if (first != null) writeCursor(pendingCursor, Cursor(0, cursor.attempts))
  }

  private fun format(item: Item) = "${item.id}\t${item.stamp}\t${item.uri}"

  private fun parse(line: String): Item? {
    val parts = line.split('\t')
    val id = parts[0].toLongOrNull()
    return if (parts.size == 3 && id != null) Item(id, parts[1], parts[2]) else null
  }

  fun hasWork(): Boolean = synchronized(LOCK) { readCursor(pendingCursor).offset < pending.length() }

  /** The next image, or null when the queue is empty. `attempt` grows when earlier tries crashed. */
  fun claim(): Claim? = synchronized(LOCK) {
    while (true) {
      val cursor = readCursor(pendingCursor)
      val (line, end) = readLine(pending, cursor.offset) ?: run {
        // The cursor goes first: a crash in between then repeats work instead of losing it.
        pendingCursor.delete()
        pending.delete()
        return null
      }
      val item = parse(line)
      if (item == null) {
        writeCursor(pendingCursor, Cursor(end, 0))
        continue
      }
      writeCursor(pendingCursor, Cursor(cursor.offset, cursor.attempts + 1))
      return Claim(item, cursor.attempts + 1, cursor.offset, end)
    }
    @Suppress("UNREACHABLE_CODE")
    null
  }

  fun complete(claim: Claim, resultLine: String) = synchronized(LOCK) {
    append(results, resultLine + "\n")
    writeCursor(pendingCursor, Cursor(claim.to, 0))
  }

  /** Gives the image back after an orderly stop, which must not count as a crash. */
  fun release(claim: Claim) = synchronized(LOCK) {
    writeCursor(pendingCursor, Cursor(claim.from, claim.attempt - 1))
  }

  fun readResults(limit: Int): Page = synchronized(LOCK) {
    val from = readCursor(resultsCursor).offset
    val lines = ArrayList<String>()
    var to = from
    while (lines.size < limit) {
      val (line, end) = readLine(results, to) ?: break
      lines.add(line)
      to = end
    }
    Page(lines, from, to)
  }

  fun acknowledge(from: Long, to: Long) = synchronized(LOCK) {
    if (readCursor(resultsCursor).offset != from) return@synchronized
    if (to >= results.length()) {
      resultsCursor.delete()
      results.delete()
    } else {
      writeCursor(resultsCursor, Cursor(to, 0))
    }
  }

  private fun append(file: File, text: String) {
    dir.mkdirs()
    RandomAccessFile(file, "rw").use {
      // A crash can leave half a line behind. Drop it, or it would merge with the next one.
      it.setLength(endOfLastLine(it))
      it.seek(it.length())
      it.write(text.toByteArray())
    }
  }

  private fun endOfLastLine(file: RandomAccessFile): Long {
    var end = file.length()
    while (end > 0) {
      file.seek(end - 1)
      if (file.read() == '\n'.code) return end
      end--
    }
    return 0
  }

  /** The line starting at [offset] and where the next one starts. Null if no complete line is left. */
  private fun readLine(file: File, offset: Long): Pair<String, Long>? {
    if (offset >= file.length()) return null
    file.inputStream().use { stream ->
      stream.channel.position(offset)
      val input = stream.buffered()
      val bytes = java.io.ByteArrayOutputStream()
      while (true) {
        val byte = input.read()
        if (byte < 0) return null
        if (byte == '\n'.code) return bytes.toString("UTF-8") to offset + bytes.size() + 1
        bytes.write(byte)
      }
    }
    @Suppress("UNREACHABLE_CODE")
    return null
  }

  private fun readCursor(file: File): Cursor {
    val parts = if (file.exists()) file.readText().split(' ') else emptyList()
    return Cursor(parts.getOrNull(0)?.toLongOrNull() ?: 0, parts.getOrNull(1)?.toIntOrNull() ?: 0)
  }

  private fun writeCursor(file: File, cursor: Cursor) {
    dir.mkdirs()
    val next = File(dir, "${file.name}.tmp")
    next.writeText("${cursor.offset} ${cursor.attempts}")
    check(next.renameTo(file)) { "Could not save queue position" }
  }

  companion object {
    /** An image that has crashed the app this many times is skipped. */
    const val MAX_ATTEMPTS = 3
    private val LOCK = Any()
  }
}
