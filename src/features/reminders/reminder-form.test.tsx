import { fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { requestNotifications } from '@phone';
import { getDatabase } from '@/db/database';
import type { Database } from '@/db/types';

import { ReminderForm } from './reminder-form';
import { saveReminder, useReminders } from './reminders';
import { RemindersCard } from './reminders-card';
import { RemindersScreen } from './reminders-screen';
import { RemindersSettings } from './reminders-settings';

jest.mock('expo-router', () => ({ useLocalSearchParams: jest.fn(), useRouter: jest.fn() }));
jest.mock('@/db/database', () => ({ getDatabase: jest.fn() }));
jest.mock('./reminders', () => ({
  ...jest.requireActual('./reminders'),
  saveReminder: jest.fn(async () => undefined),
}));

const router = { back: jest.fn(), push: jest.fn() };
const save = jest.mocked(saveReminder);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useRouter).mockReturnValue(router as unknown as ReturnType<typeof useRouter>);
  jest.mocked(getDatabase).mockResolvedValue({} as Database);
  useReminders.setState({ items: [], access: { notifications: 'on', isExact: true }, now: 0 });
});

const reminder = (fire_at: number) => ({
  id: 4,
  screenshot_id: 7,
  fire_at,
  note: 'Pay',
  uri: 'a',
  modified_at: 0,
  is_available: 1 as const,
});

it('sets a reminder for tomorrow morning with a note', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: '7' });
  await render(<ReminderForm />);
  await fireEvent.press(screen.getByRole('button', { name: 'Tomorrow morning' }));
  await fireEvent.changeText(screen.getByLabelText('Note'), 'Pay');
  await fireEvent.press(screen.getByRole('button', { name: 'Set reminder' }));

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  expect(save).toHaveBeenCalledWith(expect.anything(), {
    id: null,
    screenshotId: 7,
    fireAt: tomorrow.getTime(),
    note: 'Pay',
  });
  expect(requestNotifications).toHaveBeenCalledTimes(1);
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('changes a reminder, and stays open when that fails', async () => {
  const time = Date.now() + 86_400_000;
  useReminders.setState({ items: [reminder(time)] });
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: '7', reminder: '4' });
  save.mockRejectedValueOnce(new Error('full'));
  await render(<ReminderForm />);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText(/could not be set/)).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledWith(expect.anything(), {
    id: 4,
    screenshotId: 7,
    fireAt: time,
    note: 'Pay',
  });
});

it('shows a due reminder, and says when reminders can be late', async () => {
  useReminders.setState({
    items: [reminder(5), { ...reminder(6), id: 5, screenshot_id: 8, note: 'Other' }],
    access: { notifications: 'on', isExact: false },
    now: 10,
  });
  await render(<RemindersCard screenshotId={7} />);
  expect(screen.getByRole('button', { name: 'Done: Pay' })).toBeTruthy();
  expect(screen.queryByText('Other')).toBeNull();
  expect(screen.getByRole('button', { name: 'Deliver on time' })).toBeTruthy();
});

it('lists every reminder, also of an image that is gone', async () => {
  useReminders.setState({
    items: [reminder(5), { ...reminder(20), id: 5, note: 'Other', is_available: 0 }],
    access: { notifications: 'off', isExact: true },
    now: 10,
  });
  await render(<RemindersScreen />);
  expect(screen.getByRole('button', { name: 'Open Settings' })).toBeTruthy();
  expect(screen.getByText('Not available')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Open screenshot: Pay'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/screenshot/[id]', params: { id: 7 } });
});

it('says when there are no reminders', async () => {
  await render(<RemindersScreen />);
  expect(screen.getByText(/You have no reminders/)).toBeTruthy();
});

it('leads from the settings to the list', async () => {
  useReminders.setState({ items: [reminder(5)] });
  await render(<RemindersSettings />);
  expect(screen.getByText('You have 1 reminder.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Show reminders' }));
  expect(router.push).toHaveBeenCalledWith('/reminders');
});
