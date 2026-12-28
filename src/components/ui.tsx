import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** A scrolling page with a large title. Use for short pages only, never for long lists. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      className="flex-1 bg-surface dark:bg-surface-dark"
      contentContainerClassName="gap-4 px-5"
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text accessibilityRole="header" className="text-3xl font-bold text-ink dark:text-ink-dark">
        {title}
      </Text>
      {children}
    </ScrollView>
  );
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2 rounded-2xl bg-card p-4 dark:bg-card-dark">
      <Text
        accessibilityRole="header"
        className="text-lg font-semibold text-ink dark:text-ink-dark"
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Body({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <Text testID={testID} className="text-base leading-6 text-muted dark:text-muted-dark">
      {children}
    </Text>
  );
}

export function Button({
  label,
  onPress,
  busy = false,
  testID,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className="min-h-12 flex-row items-center justify-center gap-2 rounded-xl bg-brand px-4 active:opacity-80"
    >
      {busy ? <ActivityIndicator color="white" /> : null}
      <Text className="text-base font-semibold text-white">{label}</Text>
    </Pressable>
  );
}
