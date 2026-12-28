import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useVault } from './vault-store';

export function LinkButton({
  label,
  onPress,
  isDanger = false,
  disabled = false,
  testID,
}: {
  label: string;
  onPress: () => void;
  isDanger?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const color = isDanger ? 'text-red-700 dark:text-red-300' : 'text-brand dark:text-brand-dark';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-12 justify-center active:opacity-60 ${disabled ? 'opacity-40' : ''}`}
    >
      <Text className={`text-base font-semibold ${color}`}>{label}</Text>
    </Pressable>
  );
}

/** A row of buttons above a page. */
export function Bar({ children }: { children: ReactNode }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-6">{children}</View>
  );
}

/** The last failure, read out loud by screen readers when it appears. */
export function VaultErrorText() {
  const error = useVault((state) => state.error);
  if (error === null) return null;
  return (
    <Text
      testID="vault-error"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      className="text-base text-red-700 dark:text-red-300"
    >
      {error}
    </Text>
  );
}
