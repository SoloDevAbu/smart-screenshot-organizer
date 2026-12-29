import { NativeModule, requireNativeModule } from 'expo';

export interface ReminderItem {
  id: number;
  screenshotId: number;
  /** Milliseconds since 1970. */
  fireAt: number;
  /** What the notification says. */
  text: string;
}

export interface ReminderAccess {
  /** `ask` when the person has not decided yet. */
  notifications: 'on' | 'off' | 'ask';
  /** False when Android may deliver reminders late. Always true on iOS. */
  isExact: boolean;
}

export interface CalendarEvent {
  title: string;
  /** Milliseconds since 1970. */
  start: number;
  end: number;
  isAllDay: boolean;
}

/** The `code` of the error when the phone has no app for something. */
export const NO_APP = 'ERR_NO_APP';
/** The `code` of the error when iOS 16 may not show the form for a new event. */
export const CALENDAR_OFF = 'ERR_CALENDAR_OFF';

declare class PhoneActions extends NativeModule<{ onOpenReminder: () => void }> {
  takeOpenedReminder(): Promise<number | null>;
  getReminderAccess(): Promise<ReminderAccess>;
  requestNotifications(): Promise<ReminderAccess>;
  setReminders(items: ReminderItem[]): Promise<void>;
  openExactAlarmSettings(): Promise<void>;
  addCalendarEvent(event: CalendarEvent): Promise<void>;
}

const native = requireNativeModule<PhoneActions>('PhoneActions');

/**
 * Replaces all reminders that the phone knows. It then shows them on time without the app, also
 * after a restart. Notifications of reminders that are not in the list disappear.
 */
export const setReminders = (items: ReminderItem[]) => native.setReminders(items);

export const getReminderAccess = () => native.getReminderAccess();

/** Asks for permission to show notifications, unless the person has decided before. */
export const requestNotifications = () => native.requestNotifications();

/** Android's page where the person allows reminders to the minute. */
export const openExactAlarmSettings = () => native.openExactAlarmSettings();

/**
 * The screenshot whose reminder was tapped, also when that started the app. Each tap is returned
 * once.
 */
export const takeOpenedReminder = () => native.takeOpenedReminder();

/** Called when a reminder is tapped while the app is running. Returns a function that stops it. */
export function onOpenReminder(listener: () => void): () => void {
  const subscription = native.addListener('onOpenReminder', listener);
  return () => subscription.remove();
}

/** Opens the phone's own form for a new event. The app never reads the calendar. */
export const addCalendarEvent = (event: CalendarEvent) => native.addCalendarEvent(event);
