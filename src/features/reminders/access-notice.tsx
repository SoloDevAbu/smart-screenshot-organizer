import { useState } from 'react';
import { Linking } from 'react-native';

import { openExactAlarmSettings, requestNotifications, type ReminderAccess } from '@phone';
import { Body, Button, LiveText } from '@/components/ui';

import { refreshReminders } from './reminders';

/** Says what keeps reminders from arriving on time, and how to change it. */
export function AccessNotice({ access }: { access: ReminderAccess | null }) {
  const [hasFailed, setHasFailed] = useState(false);
  if (access === null || (access.notifications === 'on' && access.isExact)) return null;

  const run = async (task: () => Promise<unknown>) => {
    try {
      await task();
      await refreshReminders();
    } catch {
      setHasFailed(true);
    }
  };
  return (
    <>
      {access.notifications === 'ask' ? (
        <>
          <Body>To see reminders outside the app, allow notifications.</Body>
          <Button label="Allow notifications" onPress={() => void run(requestNotifications)} />
        </>
      ) : null}
      {access.notifications === 'off' ? (
        <>
          <Body>
            Notifications are off for this app, so reminders only appear here. You can switch them
            on in Settings.
          </Body>
          <Button label="Open Settings" onPress={() => void run(() => Linking.openSettings())} />
        </>
      ) : null}
      {access.notifications === 'on' && !access.isExact ? (
        <>
          <Body>
            Android may deliver reminders late to save battery. Allow alarms and reminders for this
            app to get them on time.
          </Body>
          <Button label="Deliver on time" onPress={() => void run(openExactAlarmSettings)} />
        </>
      ) : null}
      {hasFailed ? (
        <LiveText isError>That page could not be opened. Please open Settings yourself.</LiveText>
      ) : null}
    </>
  );
}
