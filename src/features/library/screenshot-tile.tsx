import { useRouter } from 'expo-router';
import { memo } from 'react';
import { Pressable } from 'react-native';

import { NativeImage } from '@engine';
import type { ScreenshotListItem } from '@/db/screenshots';
import { formatDateTime } from '@/lib/format';

interface Props {
  item: ScreenshotListItem;
  height: number;
}

/** One screenshot in a grid. Opens the detail screen. */
export const ScreenshotTile = memo(function ScreenshotTile({ item, height }: Props) {
  const router = useRouter();
  return (
    <Pressable
      testID="screenshot-tile"
      accessibilityRole="imagebutton"
      accessibilityLabel={`Screenshot, ${formatDateTime(item.taken_at)}`}
      onPress={() => router.push({ pathname: '/screenshot/[id]', params: { id: item.id } })}
      style={{ height }}
      className="m-px overflow-hidden bg-card active:opacity-70 dark:bg-card-dark"
    >
      <NativeImage uri={item.uri} version={item.modified_at} style={{ flex: 1 }} />
    </Pressable>
  );
});
