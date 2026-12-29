import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';

export function Chip({
  label,
  selected,
  onPress,
  isOnCard = false,
  accessibilityLabel,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** On a card, a chip needs another color than the card to be visible. */
  isOnCard?: boolean;
  /** For screen readers, when the label alone does not say enough. */
  accessibilityLabel?: string;
  testID?: string;
}) {
  const unselected = isOnCard ? 'bg-surface dark:bg-surface-dark' : 'bg-card dark:bg-card-dark';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-12 min-w-12 items-center justify-center rounded-full px-4 active:opacity-80 ${
        selected ? 'bg-brand' : unselected
      }`}
    >
      <Text
        className={`text-sm font-medium ${selected ? 'text-white' : 'text-ink dark:text-ink-dark'}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** One line of chips that scrolls sideways. */
export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-2 px-5"
    >
      {children}
    </ScrollView>
  );
}
