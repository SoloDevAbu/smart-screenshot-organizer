package com.solodevabu.phoneactions

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ReminderPlanTest {
  private fun reminder(id: Int, fireAt: Long, isShown: Boolean = false) =
    Reminder(id, 100L + id, fireAt, "note $id", isShown)

  @Test
  fun aShownReminderIsNotShownAgain() {
    val merged = ReminderPlan.merge(listOf(reminder(1, 10, true)), listOf(reminder(1, 10), reminder(2, 10)))
    assertEquals(listOf(true, false), merged.map { it.isShown })
    assertEquals(listOf(2), ReminderPlan.due(merged, 10).map { it.id })
  }

  @Test
  fun aReminderThatMovedIsShownAtItsNewTime() {
    val old = listOf(reminder(1, 10, true))
    val new = listOf(reminder(1, 50))
    assertEquals(listOf(1), ReminderPlan.outdated(old, new).map { it.id })
    assertEquals(50L, ReminderPlan.nextTime(ReminderPlan.merge(old, new), 20))
  }

  @Test
  fun aDeletedReminderTakesItsNotificationAlong() {
    val old = listOf(reminder(1, 10, true), reminder(2, 90))
    assertEquals(listOf(1), ReminderPlan.outdated(old, emptyList()).map { it.id })
  }

  @Test
  fun missedRemindersAreDueAndTheNextAlarmIsTheEarliest() {
    val all = listOf(reminder(1, 90), reminder(2, 5), reminder(3, 40), reminder(4, 20, true))
    assertEquals(listOf(2), ReminderPlan.due(all, 20).map { it.id })
    assertEquals(40L, ReminderPlan.nextTime(all, 20))
    assertNull(ReminderPlan.nextTime(all, 90))
  }
}
