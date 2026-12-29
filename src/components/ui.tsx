import { useEffect, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Space below the end of a page. The iPhone's tab bar floats over the page. */
export const PAGE_END = Platform.OS === 'ios' ? 84 : 32;

/** The name of a screen. It is large already, so it grows less than other text and still fits. */
export function Title({ children, className = '' }: { children: string; className?: string }) {
  return (
    <Text
      accessibilityRole="header"
      maxFontSizeMultiplier={1.7}
      className={`text-3xl font-bold text-ink dark:text-ink-dark ${className}`}
    >
      {children}
    </Text>
  );
}

/** A scrolling page with a large title. Use for short pages only, never for long lists. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      className="flex-1 bg-surface dark:bg-surface-dark"
      contentContainerClassName="gap-4 px-5"
      contentContainerStyle={{
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + PAGE_END,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <Title>{title}</Title>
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

/** Says something out loud for people who use a screen reader, after what it is saying now. */
export function announce(message: string): void {
  AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
}

/** Text that screen readers also say when it appears or changes, wherever the person is. */
export function LiveText({
  children,
  isError = false,
  className = '',
  testID,
}: {
  children: string;
  isError?: boolean;
  className?: string;
  testID?: string;
}) {
  // Only Android has live regions. The wait leaves out what changes again at once, for example while
  // somebody types.
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const timer = setTimeout(() => AccessibilityInfo.announceForAccessibility(children), 700);
    return () => clearTimeout(timer);
  }, [children]);
  return (
    <Text
      testID={testID}
      accessibilityLiveRegion="polite"
      accessibilityRole={isError ? 'alert' : undefined}
      className={`${isError ? 'text-base text-red-700 dark:text-red-300' : 'text-sm text-muted dark:text-muted-dark'} ${className}`}
    >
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
