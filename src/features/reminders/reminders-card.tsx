import { useRouter } from 'expo-router';

import { Body, Button, Card } from '@/components/ui';

import { AccessNotice } from './access-notice';
import { ReminderRow } from './reminder-row';
import { useReminders } from './reminders';

/** The reminders of one screenshot, on its own screen. */
export function RemindersCard({ screenshotId }: { screenshotId: number }) {
  const router = useRouter();
  const all = useReminders((state) => state.items);
  const access = useReminders((state) => state.access);
  const items = all.filter((item) => item.screenshot_id === screenshotId);
  return (
    <Card title="Reminders">
      {items.length === 0 ? (
        <Body>Get a notification about this screenshot. It works without internet.</Body>
      ) : (
        <>
          {items.map((item) => (
            <ReminderRow key={item.id} item={item} />
          ))}
          <AccessNotice access={access} />
        </>
      )}
      <Button
        testID="add-reminder"
        label="Add reminder"
        onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: screenshotId } })}
      />
    </Card>
  );
}
