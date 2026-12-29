import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { onOpenReminder, takeOpenedReminder } from '@phone';

import { watchReminders } from './reminders';

/** Keeps the phone's reminders up to date, and opens the screenshot of a reminder that is tapped. */
export function ReminderObserver() {
  const router = useRouter();

  useEffect(watchReminders, []);

  useEffect(() => {
    const open = async () => {
      const id = await takeOpenedReminder().catch(() => null);
      if (id !== null) router.navigate({ pathname: '/screenshot/[id]', params: { id } });
    };
    // The tap can also have started the app.
    void open();
    return onOpenReminder(() => void open());
  }, [router]);

  return null;
}
