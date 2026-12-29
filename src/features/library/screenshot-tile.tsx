import { useRouter } from 'expo-router';
import { memo } from 'react';
import { Pressable } from 'react-native';

import { NativeImage } from '@engine';
import type { ScreenshotListItem } from '@/db/screenshots';
import { CATEGORY_LABELS } from '@/features/organize/categories';
import { formatDateTime } from '@/lib/format';

interface Props {
  item: ScreenshotListItem;
  height: number;
}

const describe = ({ taken_at, category }: ScreenshotListItem) =>
  [
    'Screenshot',
    formatDateTime(taken_at),
    ...(category === 'other' ? [] : [CATEGORY_LABELS[category]]),
  ].join(', ');

/** One screenshot in a grid. Opens the detail screen. */
export const ScreenshotTile = memo(function ScreenshotTile({ item, height }: Props) {
  const router = useRouter();
  return (
    <Pressable
      testID="screenshot-tile"
      accessibilityRole="imagebutton"
      accessibilityLabel={describe(item)}
      onPress={() => router.push({ pathname: '/screenshot/[id]', params: { id: item.id } })}
      style={{ height }}
      className="m-px overflow-hidden bg-card active:opacity-70 dark:bg-card-dark"
    >
      <NativeImage uri={item.uri} version={item.modified_at} style={{ flex: 1 }} />
    </Pressable>
  );
});
