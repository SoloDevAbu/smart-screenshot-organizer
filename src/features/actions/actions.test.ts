import { setStringAsync } from 'expo-clipboard';
import { router } from 'expo-router';
import { Linking } from 'react-native';

import { addCalendarEvent } from '@phone';
import type { DetectedItem } from '@/features/detection/detect';

import { actionsFor, explainFailure } from './actions';
import { eventTimes, readMoment } from './moment';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const NOW = new Date(2026, 11, 28, 12).getTime();
const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

beforeEach(() => jest.clearAllMocks());

const labels = (item: DetectedItem) => actionsFor(item, 7, NOW).map((action) => action.label);
const run = async (item: DetectedItem, label: string) =>
  actionsFor(item, 7, NOW)
    .find((action) => action.label === label)!
    .run();

it.each([
  ['url', 'https://example.com/a?b=1', 'Open', 'https://example.com/a?b=1'],
  ['phone', '+919820012345', 'Call', 'tel:+919820012345'],
  ['phone', '+919820012345', 'Message', 'sms:+919820012345'],
  ['email', 'a+b@example.com', 'Write email', 'mailto:a%2Bb@example.com'],
  [
    'address',
    '12 Hill Rd, Pune',
    'Show on map',
    'https://maps.apple.com/?q=12%20Hill%20Rd%2C%20Pune',
  ],
] as const)('hands a %s over to the right app', async (kind, value, label, address) => {
  await run({ kind, value, label: value }, label);
  expect(openURL).toHaveBeenCalledWith(address);
});

it('reports an address that no app takes', async () => {
  openURL.mockResolvedValueOnce(false as unknown as void);
  await expect(run({ kind: 'phone', value: '123', label: '123' }, 'Call')).rejects.toThrow();
});

it('never opens an address that is not a web page', () => {
  expect(labels({ kind: 'url', value: 'javascript:alert(1)', label: 'x' })).toEqual(['Copy']);
});

// iOS would otherwise offer the text to the person's other devices.
const onThisPhone = { ios: { localOnly: true } };

it('copies prices as shown and numbers as they are dialled', async () => {
  await run({ kind: 'price', value: 'INR 500', label: 'Rs. 500' }, 'Copy');
  expect(setStringAsync).toHaveBeenLastCalledWith('Rs. 500', onThisPhone);
  await run({ kind: 'phone', value: '+14155550132', label: '+1 (415) 555-0132' }, 'Copy');
  expect(setStringAsync).toHaveBeenLastCalledWith('+14155550132', onThisPhone);
});

it('offers a reminder only for dates that are still to come', async () => {
  const coming: DetectedItem = {
    kind: 'date',
    value: '2026-12-29T15:30',
    label: '29 Dec, 3:30 pm',
  };
  expect(labels(coming)).toEqual(['Add to calendar', 'Remind me', 'Copy']);
  expect(labels({ ...coming, value: '2026-12-27' })).toEqual(['Add to calendar', 'Copy']);

  await run(coming, 'Remind me');
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/reminder/[id]',
    params: { id: 7, at: '2026-12-29T15:30' },
  });
  await run(coming, 'Add to calendar');
  const start = new Date(2026, 11, 29, 15, 30).getTime();
  expect(addCalendarEvent).toHaveBeenCalledWith({
    title: '',
    start,
    end: start + 3_600_000,
    isAllDay: false,
  });
});

it('gives whole days the way each system wants them', () => {
  const day = readMoment('2026-12-31')!;
  expect(eventTimes(day, 'android')).toEqual({
    start: Date.UTC(2026, 11, 31),
    end: Date.UTC(2027, 0, 1),
  });
  const local = new Date(2026, 11, 31).getTime();
  expect(eventTimes(day, 'ios')).toEqual({ start: local, end: local });
});

it('ignores a date it cannot read', () => {
  expect(readMoment('tomorrow')).toBeNull();
  expect(labels({ kind: 'date', value: 'tomorrow', label: 'tomorrow' })).toEqual(['Copy']);
});

it('explains why nothing opened', () => {
  expect(explainFailure(new Error('no app'))).toMatch(/No app/);
  expect(explainFailure(Object.assign(new Error(), { code: 'ERR_CALENDAR_OFF' }))).toMatch(
    /calendar access/,
  );
});
