import { getReminderAccess, setReminders } from '@phone';
import { getDatabase } from '@/db/database';
import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { useLibrary } from '@/features/library/library-store';
import { openTestDatabase } from '@/test/node-database';

import {
  deleteReminder,
  refreshReminders,
  saveReminder,
  useReminders,
  watchReminders,
} from './reminders';

jest.mock('@/db/database', () => ({ getDatabase: jest.fn() }));

const send = jest.mocked(setReminders);
const SOON = Date.now() + 3_600_000;
let db: Database;
let close: () => void;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
  jest.mocked(getDatabase).mockResolvedValue(db);
  await db.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots (id, uri, taken_at) VALUES (1, 'a', 1), (2, 'b', 2)`),
  );
  await refreshReminders();
  jest.clearAllMocks();
});
afterEach(async () => {
  // Without reminders, no timer keeps running.
  await db.write((tx) => tx.execAsync('DELETE FROM reminders'));
  await refreshReminders();
  close();
});

const add = (fireAt: number, note = '', screenshotId = 1) =>
  saveReminder(db, { id: null, screenshotId, fireAt, note });

it('saves a reminder and tells the phone', async () => {
  await add(SOON, '  Pay the bill ');
  expect(send).toHaveBeenLastCalledWith([
    { id: 1, screenshotId: 1, fireAt: SOON, text: 'Pay the bill' },
  ]);
  await saveReminder(db, { id: 1, screenshotId: 1, fireAt: SOON + 5, note: '' });
  expect(send).toHaveBeenLastCalledWith([
    { id: 1, screenshotId: 1, fireAt: SOON + 5, text: 'Open your screenshot' },
  ]);
  await deleteReminder(db, 1);
  expect(send).toHaveBeenLastCalledWith([]);
  expect(useReminders.getState().items).toEqual([]);
});

it('tells the phone nothing twice, except after notifications were allowed', async () => {
  jest.mocked(getReminderAccess).mockResolvedValueOnce({ notifications: 'off', isExact: true });
  await add(SOON);
  jest.mocked(getReminderAccess).mockResolvedValueOnce({ notifications: 'off', isExact: true });
  await refreshReminders();
  expect(send).toHaveBeenCalledTimes(1);
  await refreshReminders();
  expect(send).toHaveBeenCalledTimes(2);
});

it('does not keep a new reminder that the phone refused', async () => {
  send.mockRejectedValueOnce(new Error('refused'));
  await expect(add(SOON)).rejects.toThrow('refused');
  await refreshReminders();
  // The phone may have taken it before it failed.
  expect(send).toHaveBeenLastCalledWith([]);
  expect(useReminders.getState().items).toEqual([]);
});

it('forgets the reminders of a deleted screenshot, and keeps those of a hidden one', async () => {
  await add(SOON, 'one', 1);
  await add(SOON + 1, 'two', 2);
  const stop = watchReminders();
  await refreshReminders();
  await db.write((tx) =>
    tx.execAsync(
      'DELETE FROM screenshots WHERE id = 1; UPDATE screenshots SET is_available = 0 WHERE id = 2',
    ),
  );
  useLibrary.setState({ revision: 1 });
  await refreshReminders();
  expect(send).toHaveBeenLastCalledWith([expect.objectContaining({ text: 'two' })]);
  stop();
});

it('shows a reminder as due once its time has come', async () => {
  await add(Date.now() + 100);
  const { items, now } = useReminders.getState();
  expect(items[0]!.fire_at).toBeGreaterThan(now);
  await new Promise((resolve) => setTimeout(resolve, 900));
  expect(useReminders.getState().now).toBeGreaterThan(items[0]!.fire_at);
});

it('tells the phone again when a reminder has passed, to make room for a later one', async () => {
  await add(Date.now() + 200);
  expect(send).toHaveBeenCalledTimes(1);
  await new Promise((resolve) => setTimeout(resolve, 900));
  expect(send).toHaveBeenCalledTimes(2);
});

it('sets a reminder that was deleted while its form was open', async () => {
  await saveReminder(db, { id: 99, screenshotId: 2, fireAt: SOON, note: 'Again' });
  expect(useReminders.getState().items).toMatchObject([{ screenshot_id: 2, note: 'Again' }]);
});
