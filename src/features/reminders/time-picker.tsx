import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, View } from 'react-native';

import { Chip } from '@/components/chip';
import { formatClock, formatDay } from '@/lib/format';

/** The phone's own controls for a day and a time. */
export function TimePicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (time: number) => void;
}) {
  if (Platform.OS === 'ios') {
    return (
      <View className="items-start">
        <DateTimePicker
          testID="time-picker"
          value={new Date(value)}
          mode="datetime"
          display="compact"
          minimumDate={new Date()}
          onValueChange={(_, date) => onChange(date.getTime())}
        />
      </View>
    );
  }
  const pick = (mode: 'date' | 'time') =>
    DateTimePickerAndroid.open({
      value: new Date(value),
      mode,
      minimumDate: mode === 'date' ? new Date() : undefined,
      onValueChange: (_, date) => onChange(combine(value, date.getTime(), mode)),
    });
  return (
    <View className="flex-row flex-wrap gap-2">
      <Chip
        label={formatDay(value)}
        accessibilityLabel={`Day: ${formatDay(value)}`}
        selected={false}
        onPress={() => pick('date')}
      />
      <Chip
        label={formatClock(value)}
        accessibilityLabel={`Time: ${formatClock(value)}`}
        selected={false}
        onPress={() => pick('time')}
      />
    </View>
  );
}

/** Takes the day or the time from what was picked, and the rest from before. */
export function combine(before: number, picked: number, mode: 'date' | 'time'): number {
  const [day, clock] = (mode === 'date' ? [picked, before] : [before, picked]).map(
    (time) => new Date(time),
  );
  return new Date(
    day!.getFullYear(),
    day!.getMonth(),
    day!.getDate(),
    clock!.getHours(),
    clock!.getMinutes(),
  ).getTime();
}
