import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LinkButton } from './link-button';

/** A panel over the lower part of the screen. Mount it to open it. */
export function Sheet({
  title,
  onClose,
  closeLabel = 'Done',
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
  /** Stays in view below the scrolling part. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable
          // "Done" does the same for screen readers.
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
          className="absolute inset-0 bg-black/50"
        />
        <View
          accessibilityViewIsModal
          className="shrink gap-2 rounded-t-3xl bg-surface px-5 pt-3 dark:bg-surface-dark"
          style={{ maxHeight: height * 0.75, paddingBottom: insets.bottom + 16 }}
        >
          <View className="flex-row flex-wrap items-center justify-between gap-x-4">
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              className="shrink text-xl font-bold text-ink dark:text-ink-dark"
            >
              {title}
            </Text>
            <LinkButton testID="close-sheet" label={closeLabel} onPress={onClose} />
          </View>
          <ScrollView className="shrink grow-0" keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
