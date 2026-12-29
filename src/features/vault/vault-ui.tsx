import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { useVault } from './vault-store';

/** A row of buttons above a page. */
export function Bar({ children }: { children: ReactNode }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-6">{children}</View>
  );
}

/** A failure, read out loud by screen readers when it appears. */
export function ErrorText({ children }: { children: string }) {
  return (
    <Text
      testID="vault-error"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      className="text-base text-red-700 dark:text-red-300"
    >
      {children}
    </Text>
  );
}

/** The last failure of the vault's own screens. */
export function VaultErrorText() {
  const error = useVault((state) => state.error);
  return error === null ? null : <ErrorText>{error}</ErrorText>;
}
