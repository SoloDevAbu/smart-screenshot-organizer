import { AppState } from 'react-native';
import { create } from 'zustand';

import { getReminderAccess, setReminders, type ReminderAccess } from '@phone';
import { getDatabase } from '@/db/database';
import type { Database, Reader } from '@/db/types';
import { useLibrary } from '@/features/library/library-store';
import { coalesce } from '@/lib/coalesce';

export const MAX_NOTE = 200;

export interface Reminder {
  id: number;
  screenshot_id: number;
  /** A moment in time, in milliseconds since 1970. A change of time zone does not move it. */
  fire_at: number;
  note: string;
  uri: string;
  modified_at: number;
  /**
   * 0 when the app cannot see the image now. Its reminders still arrive and are still listed, unlike
   * everything else about such images: the person counts on them.
   */
  is_available: 0 | 1;
}

interface Reminders {
  /** Every reminder that is not done, the earliest first. */
  items: Reminder[];
  /** `null` until it is known. */
  access: ReminderAccess | null;
  /** When this was loaded. Earlier reminders are due. */
  now: number;
}

export const useReminders = create<Reminders>(() => ({ items: [], access: null, now: 0 }));

export async function listReminders(db: Reader): Promise<Reminder[]> {
  return db.getAllAsync<Reminder>(
    `SELECT r.id, r.screenshot_id, r.fire_at, r.note, s.uri, s.modified_at, s.is_available
     FROM reminders r JOIN screenshots s ON s.id = r.screenshot_id
     WHERE r.is_done = 0 ORDER BY r.fire_at, r.id`,
    [],
  );
}

/** What the phone knows already, so that it is not told the same again. */
let lastSent: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const LONGEST_TIMER = 86_400_000;

/** Brings the screens and the phone up to date with the database. Cheap when nothing changed. */
export const refreshReminders = coalesce(async () => {
  const items = await listReminders(await getDatabase());
  const access = await getReminderAccess();
  const now = Date.now();
  useReminders.setState({ items, access, now });

  const list = items.map(({ id, screenshot_id, fire_at, note }) => ({
    id,
    screenshotId: screenshot_id,
    fireAt: fire_at,
    text: note || 'Open your screenshot',
  }));
  // Allowing notifications also counts, because what was missed can be shown then. So does a reminder
  // that has passed: iOS takes only the next 60, and then has room for another one.
  const upcoming = items.filter(({ fire_at }) => fire_at > now).length;
  const state = JSON.stringify([list, access, upcoming]);
  if (state !== lastSent) {
    // If this fails halfway, nobody knows what the phone has.
    lastSent = null;
    await setReminders(list);
    lastSent = state;
  }

  // Shows a reminder as due while the app is open.
  clearTimeout(timer);
  const next = items.find(({ fire_at }) => fire_at > now);
  if (next) {
    timer = setTimeout(
      () => void refreshReminders().catch(() => undefined),
      Math.min(next.fire_at - now + 500, LONGEST_TIMER),
    );
  }
});

/** Keeps reminders up to date from now on. Returns a function that stops it. */
export function watchReminders(): () => void {
  const refresh = () => void refreshReminders().catch(() => undefined);
  refresh();
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') refresh();
  });
  // Deleting a screenshot also deletes its reminders, wherever in the app that happens.
  const stopLibrary = useLibrary.subscribe((now, before) => {
    if (now.revision !== before.revision) refresh();
  });
  return () => {
    app.remove();
    stopLibrary();
    clearTimeout(timer);
  };
}

export interface ReminderInput {
  /** Set to change a reminder instead of adding one. */
  id: number | null;
  screenshotId: number;
  fireAt: number;
  note: string;
}

/** Saves a reminder and hands it to the phone. */
export async function saveReminder(db: Database, input: ReminderInput): Promise<void> {
  const { id, screenshotId, fireAt } = input;
  const note = input.note.trim().slice(0, MAX_NOTE);
  const added = await db.write(async (tx) => {
    if (id !== null) {
      const { changes } = await tx.runAsync(
        'UPDATE reminders SET fire_at = ?, note = ? WHERE id = ?',
        [fireAt, note, id],
      );
      if (changes > 0) return null;
      // It was deleted while the form was open. The person still wants to be reminded.
    }
    const { lastInsertRowId } = await tx.runAsync(
      'INSERT INTO reminders (screenshot_id, fire_at, note) VALUES (?, ?, ?)',
      [screenshotId, fireAt, note],
    );
    return lastInsertRowId;
  });
  try {
    await refreshReminders();
  } catch (error) {
    // The phone did not take it. Without this, trying again would add a second one.
    if (added !== null) {
      await remove(db, added);
      void refreshReminders().catch(() => undefined);
    }
    throw error;
  }
}

const remove = (db: Database, id: number) =>
  db.write((tx) => tx.runAsync('DELETE FROM reminders WHERE id = ?', [id]));

/** For reminders that are done and for ones that are not needed any more. */
export async function deleteReminder(db: Database, id: number): Promise<void> {
  await remove(db, id);
  await refreshReminders();
}
