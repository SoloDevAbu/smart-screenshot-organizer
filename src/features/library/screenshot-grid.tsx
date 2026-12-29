import { FlashList } from '@shopify/flash-list';
import { useMemo, type ReactElement } from 'react';
import { Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PAGE_END } from '@/components/ui';
import type { ScreenshotListItem } from '@/db/screenshots';
import { formatMonth } from '@/lib/format';

import { ScreenshotTile } from './screenshot-tile';

/** Narrowest useful tile. Phones held upright get three columns, tablets more. */
const MIN_TILE_WIDTH = 120;
const TILE_RATIO = 1.7;

type Row = { month: string } | ScreenshotListItem;

export function withMonths(items: readonly ScreenshotListItem[]): Row[] {
  const rows: Row[] = [];
  let month = '';
  for (const item of items) {
    const next = formatMonth(item.taken_at);
    if (next !== month) rows.push({ month: next });
    month = next;
    rows.push(item);
  }
  return rows;
}

interface Props {
  items: ScreenshotListItem[];
  /** Scrolls with the grid. */
  header?: ReactElement;
  /** Shown instead of tiles when there are no items. */
  empty?: ReactElement;
  /** Asks for the next page. */
  onEndReached?: () => void;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Only for lists that are sorted by date. */
  groupByMonth?: boolean;
}

/** Any list of screenshots. Keeps only the visible part in memory. */
export function ScreenshotGrid({ items, header, empty, groupByMonth = false, ...list }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const available = width - insets.left - insets.right;
  const columns = Math.max(3, Math.floor(available / MIN_TILE_WIDTH));
  const tileHeight = Math.round((available / columns) * TILE_RATIO);
  const rows = useMemo<Row[]>(
    () => (groupByMonth ? withMonths(items) : items),
    [items, groupByMonth],
  );

  return (
    <FlashList
      testID="screenshot-grid"
      keyboardShouldPersistTaps="handled"
      key={columns}
      data={rows}
      extraData={tileHeight}
      numColumns={columns}
      keyExtractor={(row) => ('month' in row ? row.month : String(row.id))}
      getItemType={(row) => ('month' in row ? 'month' : 'tile')}
      overrideItemLayout={(layout, row) => {
        if ('month' in row) layout.span = columns;
      }}
      renderItem={({ item: row }) =>
        'month' in row ? (
          <Text
            accessibilityRole="header"
            className="px-5 pb-2 pt-4 text-base font-semibold text-ink dark:text-ink-dark"
          >
            {row.month}
          </Text>
        ) : (
          <ScreenshotTile item={row} height={tileHeight} />
        )
      }
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      onEndReachedThreshold={1}
      contentContainerStyle={{
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + PAGE_END,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
      {...list}
    />
  );
}
