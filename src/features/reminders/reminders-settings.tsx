import { useRouter } from 'expo-router';

import { Body, Button, Card } from '@/components/ui';

import { useReminders } from './reminders';

/** The way to the list of all reminders, on the settings page. */
export function RemindersSettings() {
  const router = useRouter();
  const count = useReminders((state) => state.items.length);
  return (
    <Card title="Reminders">
      <Body>
        {count === 0
          ? 'You have no reminders. Open a screenshot to add one.'
          : `You have ${count} ${count === 1 ? 'reminder' : 'reminders'}.`}
      </Body>
      {count === 0 ? null : (
        <Button
          testID="show-reminders"
          label="Show reminders"
          onPress={() => router.push('/reminders')}
        />
      )}
    </Card>
  );
}
