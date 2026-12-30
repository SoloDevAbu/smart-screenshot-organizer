import { useRouter } from 'expo-router';
import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { NativeImage } from '@engine';
import type { ScreenshotListItem } from '@/db/screenshots';
import { formatDateTime } from '@/lib/format';
import { useHold } from '@/lib/use-hold';

interface Props {
  item: ScreenshotListItem;
  height: number;
  /** Undefined when not selecting. */
  isSelected?: boolean;
  /** Has to stay the same function, or every tile is drawn again. */
  onToggle?: (id: number) => void;
}

/** One screenshot in a grid. Opens the detail screen, or is selected. */
export const ScreenshotTile = memo(function ScreenshotTile({
  item,
  height,
  isSelected,
  onToggle,
}: Props) {
  const router = useRouter();
  const isSelecting = isSelected !== undefined;
  const isFavorite = item.is_favorite === 1;
  const open = () => router.push({ pathname: '/screenshot/[id]', params: { id: item.id } });
  const press = useHold(
    isSelecting ? () => onToggle?.(item.id) : open,
    onToggle ? () => onToggle(item.id) : undefined,
  );
  return (
    <Pressable
      {...press}
      testID="screenshot-tile"
      accessibilityRole={isSelecting ? 'checkbox' : 'imagebutton'}
      accessibilityState={isSelecting ? { checked: isSelected } : undefined}
      accessibilityLabel={`Screenshot, ${formatDateTime(item.taken_at)}${isFavorite ? ', favorite' : ''}`}
      style={{ height }}
      className="m-px overflow-hidden bg-card active:opacity-70 dark:bg-card-dark"
    >
      <NativeImage uri={item.uri} version={item.modified_at} style={{ flex: 1 }} />
      {isFavorite ? (
        <Text className="absolute bottom-1 left-1 rounded-full bg-black/60 px-1.5 text-sm text-white">
          ★
        </Text>
      ) : null}
      {isSelected ? (
        <View className="absolute inset-0 items-end justify-end border-4 border-brand bg-brand/30 p-1">
          <Text className="rounded-full bg-brand px-2 py-0.5 font-bold text-white">✓</Text>
        </View>
      ) : null}
    </Pressable>
  );
});
