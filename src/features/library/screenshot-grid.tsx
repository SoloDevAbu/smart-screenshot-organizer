import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PAGE_END } from '@/components/ui';
import type { ScreenshotListItem } from '@/db/screenshots';
import type { Selection } from '@/features/selection/use-selection';
import { formatMonth } from '@/lib/format';

import { ScreenshotTile } from './screenshot-tile';

/** Narrowest useful tile. Phones held upright get three columns, tablets more. */
const MIN_TILE_WIDTH = 120;
const TILE_RATIO = 1.7;

type Row = { month: string } | ScreenshotListItem;

export function withMonths(items: readonly ScreenshotListItem[]): Row[] {
  const rows: Row[] = [];
  let start = 0;
  let end = 0;
  for (const item of items) {
    const time = item.taken_at;
    // Writing a date is slow on phones, so it happens once for each month and not for each item.
    if (time < start || time >= end) {
      const date = new Date(time);
      start = new Date(date.getFullYear(), date.getMonth(), 1).getTime();
      end = new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
      rows.push({ month: formatMonth(time) });
    }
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
  /** False when something else is above the grid, below the phone's status bar. */
  startsAtTop?: boolean;
  /** What `items` answers. When it changes, the grid starts from its beginning again. */
  question?: unknown;
  /** Lets people select screenshots here, starting with a long press. */
  selection?: Selection;
}

/** Any list of screenshots. Keeps only the visible part in memory. */
export function ScreenshotGrid({
  items,
  header,
  empty,
  groupByMonth = false,
  startsAtTop = true,
  question,
  selection,
  ...list
}: Props) {
  const grid = useRef<FlashListRef<Row>>(null);
  useEffect(() => {
    grid.current?.scrollToOffset({ offset: 0, animated: false });
  }, [question]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const available = width - insets.left - insets.right;
  const columns = Math.max(3, Math.floor(available / MIN_TILE_WIDTH));
  const tileHeight = Math.round((available / columns) * TILE_RATIO);
  const selected = selection?.selected;
  const extraData = useMemo(() => ({ tileHeight, selected }), [tileHeight, selected]);
  const rows = useMemo<Row[]>(
    () => (groupByMonth ? withMonths(items) : items),
    [items, groupByMonth],
  );

  return (
    <FlashList
      ref={grid}
      testID="screenshot-grid"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      key={columns}
      data={rows}
      extraData={extraData}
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
          <ScreenshotTile
            item={row}
            height={tileHeight}
            isSelected={selected?.has(row.id)}
            onToggle={selection?.toggle}
          />
        )
      }
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      onEndReachedThreshold={1}
      // Better matches belong at the top, so the grid must not move down to keep its place.
      maintainVisibleContentPosition={{ disabled: question !== undefined }}
      contentContainerStyle={{
        paddingTop: startsAtTop ? insets.top + 16 : 0,
        paddingBottom: insets.bottom + PAGE_END,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
      {...list}
    />
  );
}
