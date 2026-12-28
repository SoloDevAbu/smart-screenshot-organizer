import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-11 justify-center rounded-full px-4 active:opacity-80 ${
        selected ? 'bg-brand' : 'bg-card dark:bg-card-dark'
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
