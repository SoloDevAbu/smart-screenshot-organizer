import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Chip } from '@/components/chip';
import { announce, LiveText } from '@/components/ui';
import { getDatabase } from '@/db/database';
import { formatDateTime } from '@/lib/format';

import { deleteReminder, useReminders, type Reminder } from './reminders';

export function ReminderRow({ item }: { item: Reminder }) {
  const router = useRouter();
  const isDue = useReminders((state) => item.fire_at <= state.now);
  const [hasFailed, setHasFailed] = useState(false);
  const time = formatDateTime(item.fire_at);
  const name = item.note || time;

  const finish = async () => {
    try {
      await deleteReminder(await getDatabase(), item.id);
      announce(isDue ? 'Reminder done' : 'Reminder deleted');
    } catch {
      setHasFailed(true);
    }
  };
  return (
    <View className="flex-1 gap-2 py-1">
      <View>
        <Text
          testID={isDue ? 'reminder-due' : 'reminder-upcoming'}
          className={`text-sm font-medium ${
            isDue ? 'text-red-700 dark:text-red-300' : 'text-muted dark:text-muted-dark'
          }`}
        >
          {isDue ? `Due since ${time}` : time}
        </Text>
        {item.note ? (
          <Text className="text-base text-ink dark:text-ink-dark">{item.note}</Text>
        ) : null}
        {hasFailed ? <LiveText isError>This could not be saved. Please try again.</LiveText> : null}
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Chip
          isOnCard
          label={isDue ? 'Done' : 'Delete'}
          accessibilityLabel={`${isDue ? 'Done' : 'Delete'}: ${name}`}
          selected={false}
          onPress={() => void finish()}
        />
        <Chip
          isOnCard
          label={isDue ? 'Remind me again' : 'Change'}
          accessibilityLabel={`${isDue ? 'Remind me again' : 'Change'}: ${name}`}
          selected={false}
          onPress={() =>
            router.push({
              pathname: '/reminder/[id]',
              params: { id: item.screenshot_id, reminder: item.id },
            })
          }
        />
      </View>
    </View>
  );
}
