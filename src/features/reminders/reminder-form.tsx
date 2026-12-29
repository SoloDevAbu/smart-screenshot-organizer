import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { requestNotifications } from '@phone';
import { Chip } from '@/components/chip';
import { Body, Button } from '@/components/ui';
import { getDatabase } from '@/db/database';
import { readMoment } from '@/features/actions/moment';
import { formatDateTime } from '@/lib/format';

import { MAX_NOTE, saveReminder, useReminders } from './reminders';
import { TimePicker } from './time-picker';
import { suggestTimes } from './times';

/** Adds or changes a reminder. `at` is a date found in the screenshot. */
export function ReminderForm() {
  const params = useLocalSearchParams<{ id: string; at?: string; reminder?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const editedId = params.reminder ? Number(params.reminder) : null;
  // Only the state at the start counts: the list can change while the form is open.
  const [edited] = useState(() =>
    useReminders.getState().items.find((item) => item.id === editedId),
  );
  const [suggestions] = useState(() =>
    suggestTimes(Date.now(), params.at ? readMoment(params.at) : null),
  );
  const [time, setTime] = useState(() =>
    edited && edited.fire_at > Date.now() ? edited.fire_at : suggestions[0]!.time,
  );
  const [note, setNote] = useState(edited?.note ?? '');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setIsBusy(true);
    setError(null);
    // Asks only if the person has not decided yet. When they decline, the app itself still shows the
    // reminder. Before the check of the time, because an answer can take long.
    await requestNotifications().catch(() => undefined);
    if (time <= Date.now()) {
      setError('This time has passed. Please choose a later one.');
      setIsBusy(false);
      return;
    }
    try {
      await saveReminder(await getDatabase(), {
        id: edited?.id ?? null,
        screenshotId: Number(params.id),
        fireAt: time,
        note,
      });
      router.back();
    } catch {
      setError('The reminder could not be set. Please try again.');
      setIsBusy(false);
    }
  };
  return (
    <ScrollView
      className="flex-1 bg-surface dark:bg-surface-dark"
      contentContainerClassName="gap-4 px-5 pt-4"
      contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text
        testID="reminder-time"
        accessibilityLiveRegion="polite"
        className="text-xl font-semibold text-ink dark:text-ink-dark"
      >
        {formatDateTime(time)}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {suggestions.map((suggestion) => (
          <Chip
            key={suggestion.label}
            label={suggestion.label}
            selected={suggestion.time === time}
            onPress={() => setTime(suggestion.time)}
          />
        ))}
      </View>
      <TimePicker value={time} onChange={setTime} />
      <TextInput
        testID="reminder-note"
        accessibilityLabel="Note"
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
        placeholderClassName="text-muted dark:text-muted-dark"
        maxLength={MAX_NOTE}
        returnKeyType="done"
        className="min-h-12 rounded-xl bg-card px-4 text-base text-ink dark:bg-card-dark dark:text-ink-dark"
      />
      {error === null ? null : (
        <Text accessibilityRole="alert" className="text-base text-red-700 dark:text-red-300">
          {error}
        </Text>
      )}
      <Button
        testID="save-reminder"
        label={edited ? 'Save' : 'Set reminder'}
        busy={isBusy}
        onPress={() => void save()}
      />
      <Body>The reminder is kept only on this phone.</Body>
    </ScrollView>
  );
}
