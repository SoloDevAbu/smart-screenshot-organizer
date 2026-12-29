import { Pressable, Text } from 'react-native';

/** A button that looks like a link, for headers and rows of small actions. */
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
      className={`min-h-12 min-w-12 justify-center active:opacity-60 ${disabled ? 'opacity-40' : ''}`}
    >
      <Text className={`text-base font-semibold ${color}`}>{label}</Text>
    </Pressable>
  );
}
