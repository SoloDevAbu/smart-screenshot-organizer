import { Text, View } from 'react-native';

import { formatBytes } from '@/lib/format';

import type { Amount } from './sections';
import { formatAmount } from './texts';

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
          <View className="flex-row flex-wrap justify-between gap-x-3">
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
