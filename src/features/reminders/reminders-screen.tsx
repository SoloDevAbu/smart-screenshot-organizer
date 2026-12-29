import { useRouter } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NativeImage } from '@engine';
import { Body, Card } from '@/components/ui';
import { formatDateTime } from '@/lib/format';

import { AccessNotice } from './access-notice';
import { ReminderRow } from './reminder-row';
import { useReminders, type Reminder } from './reminders';

function Item({ item }: { item: Reminder }) {
  const router = useRouter();
  return (
    <View className="flex-row flex-wrap gap-4 rounded-2xl bg-card p-4 dark:bg-card-dark">
      {item.is_available ? (
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={`Open screenshot: ${item.note || formatDateTime(item.fire_at)}`}
          onPress={() =>
            router.push({ pathname: '/screenshot/[id]', params: { id: item.screenshot_id } })
          }
          className="h-24 w-16 overflow-hidden rounded-lg bg-surface active:opacity-80 dark:bg-surface-dark"
        >
          <NativeImage uri={item.uri} version={item.modified_at} style={{ flex: 1 }} />
        </Pressable>
      ) : (
        <View className="min-h-24 min-w-16 items-center justify-center rounded-lg bg-surface dark:bg-surface-dark">
          <Text className="text-center text-xs text-muted dark:text-muted-dark">Not available</Text>
        </View>
      )}
      {/* Moves below the picture when large text leaves too little room beside it. */}
      <View className="shrink grow basis-40">
        <ReminderRow item={item} />
      </View>
    </View>
  );
}

/** Every reminder that is not done, the earliest first. */
export function RemindersScreen() {
  const items = useReminders((state) => state.items);
  const access = useReminders((state) => state.access);
  const insets = useSafeAreaInsets();
  const isLimited = access !== null && (access.notifications !== 'on' || !access.isExact);
  return (
    <FlatList
      className="flex-1 bg-surface dark:bg-surface-dark"
      data={items}
      keyExtractor={(item) => String(item.id)}
      renderItem={({ item }) => <Item item={item} />}
      contentContainerClassName="gap-4 px-5 pt-4"
      contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      ListHeaderComponent={
        isLimited && items.length > 0 ? (
          <Card title="Notifications">
            <AccessNotice access={access} />
          </Card>
        ) : undefined
      }
      ListEmptyComponent={<Body>You have no reminders. Open a screenshot to add one.</Body>}
    />
  );
}
