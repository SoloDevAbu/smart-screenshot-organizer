import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { formatBytes, formatMonth, formatShortMonth } from '@/lib/format';

import type { Amount } from './sections';
import { formatAmount } from './texts';

const COLUMN_HEIGHT = 96;

/** Visible also for the smallest amount above zero. */
const share = (value: number, largest: number) => (value > 0 ? Math.max(0.02, value / largest) : 0);

/** One horizontal bar per row, with its size next to the name. */
export function Bars({ rows }: { rows: readonly (Amount & { label: string })[] }) {
  const largest = Math.max(1, ...rows.map((row) => row.bytes));
  return (
    <View className="gap-3">
      {rows.map((row) => (
        <View
          key={row.label}
          accessible
          accessibilityLabel={`${row.label}: ${formatAmount(row)}`}
          className="gap-1"
        >
          <View className="flex-row justify-between gap-3">
            <Text className="shrink text-sm text-ink dark:text-ink-dark">{row.label}</Text>
            <Text className="text-sm text-muted dark:text-muted-dark">
              {formatBytes(row.bytes)}
            </Text>
          </View>
          <View
            className="h-2 rounded-r bg-brand dark:bg-brand-dark"
            style={{ width: `${share(row.bytes, largest) * 100}%` }}
          />
        </View>
      ))}
    </View>
  );
}

/** One column per month. The line above tells the numbers of the chosen one. */
export function MonthColumns({ months }: { months: readonly (Amount & { start: number })[] }) {
  const [chosen, setChosen] = useState(months.length - 1);
  const largest = Math.max(1, ...months.map((month) => month.bytes));
  const shown = months[Math.min(chosen, months.length - 1)];
  if (!shown) return null;
  return (
    <View className="gap-2">
      <Text className="text-base text-muted dark:text-muted-dark">
        {`${formatMonth(shown.start)}: ${formatAmount(shown)}`}
      </Text>
      <View className="flex-row border-b border-muted dark:border-muted-dark">
        {months.map((month, index) => (
          <Pressable
            key={month.start}
            accessibilityRole="button"
            accessibilityState={{ selected: month === shown }}
            accessibilityLabel={`${formatMonth(month.start)}: ${formatAmount(month)}`}
            onPress={() => setChosen(index)}
            className="flex-1 items-center justify-end px-0.5"
            style={{ height: COLUMN_HEIGHT }}
          >
            <View
              className={`w-full max-w-6 rounded-t bg-brand dark:bg-brand-dark ${
                month === shown ? '' : 'opacity-50'
              }`}
              style={{ height: share(month.bytes, largest) * COLUMN_HEIGHT }}
            />
          </Pressable>
        ))}
      </View>
      <View className="flex-row">
        {months.map((month, index) => (
          <Text
            key={month.start}
            numberOfLines={1}
            className="flex-1 text-center text-xs text-muted dark:text-muted-dark"
          >
            {/* Every third one, counted from the newest, so that the names have enough space. */}
            {(months.length - 1 - index) % 3 === 0 ? formatShortMonth(month.start) : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}
