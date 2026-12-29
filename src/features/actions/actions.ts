import { setStringAsync } from 'expo-clipboard';
import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';

import { addCalendarEvent, CALENDAR_OFF } from '@phone';
import type { DetectedItem } from '@/features/detection/detect';

import { eventTimes, readMoment } from './moment';

export interface Action {
  label: string;
  run: () => Promise<void>;
}

const open = (label: string, address: string): Action => ({
  label,
  run: async () => {
    // iOS answers with false when no app takes the address, although the types do not say so.
    const isOpened: unknown = await Linking.openURL(address);
    if (isOpened === false) throw new Error('No app opened this address');
  },
});

const mapAddress = (place: string) =>
  Platform.OS === 'ios'
    ? `https://maps.apple.com/?q=${encodeURIComponent(place)}`
    : `geo:0,0?q=${encodeURIComponent(place)}`;

function dateActions(value: string, screenshotId: number, now: number): Action[] {
  const moment = readMoment(value);
  if (!moment) return [];
  const addToCalendar: Action = {
    label: 'Add to calendar',
    run: () =>
      addCalendarEvent({
        title: '',
        ...eventTimes(moment, Platform.OS),
        isAllDay: !moment.hasTime,
      }),
  };
  if (moment.time <= now) return [addToCalendar];
  const remind: Action = {
    label: 'Remind me',
    run: async () => {
      router.push({ pathname: '/reminder/[id]', params: { id: screenshotId, at: value } });
    },
  };
  return [addToCalendar, remind];
}

/**
 * What can be done with something found in a screenshot. Every action hands over to another app or
 * to a form, where the person still decides. Nothing is called, sent or saved by a tap here.
 */
export function actionsFor(
  { kind, value, label }: DetectedItem,
  screenshotId: number,
  now: number = Date.now(),
): Action[] {
  const actions: Action[] = [];
  if (kind === 'url' && /^https?:\/\//i.test(value)) actions.push(open('Open', value));
  if (kind === 'phone') actions.push(open('Call', `tel:${value}`), open('Message', `sms:${value}`));
  if (kind === 'email') {
    const address = value.split('@').map(encodeURIComponent).join('@');
    actions.push(open('Write email', `mailto:${address}`));
  }
  if (kind === 'address') actions.push(open('Show on map', mapAddress(value)));
  if (kind === 'date') actions.push(...dateActions(value, screenshotId, now));
  // Dates and prices are copied as the screenshot shows them.
  const text = kind === 'date' || kind === 'price' ? label : value;
  actions.push({
    label: 'Copy',
    run: async () => {
      await setStringAsync(text);
    },
  });
  return actions;
}

export function explainFailure(error: unknown): string {
  return error instanceof Error && 'code' in error && error.code === CALENDAR_OFF
    ? 'To add events, allow calendar access for this app in the Settings app.'
    : 'No app on this phone could open this.';
}
