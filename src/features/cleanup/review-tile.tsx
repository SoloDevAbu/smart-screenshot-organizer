import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { NativeImage } from '@engine';
import { formatBytes, formatDateTime } from '@/lib/format';
import { useHold } from '@/lib/use-hold';

import type { ReviewItem } from './review';

interface Props {
  item: ReviewItem;
  height: number;
  isSelected: boolean;
  /** Why it is worth keeping, if it is. */
  note: string | null;
  onToggle: (id: number) => void;
  onOpen: (id: number) => void;
}

/** One screenshot to decide about. A tap selects it, holding opens it. */
export const ReviewTile = memo(function ReviewTile({
  item,
  height,
  isSelected,
  note,
  onToggle,
  onOpen,
}: Props) {
  const size = item.byte_size > 0 ? formatBytes(item.byte_size) : null;
  const press = useHold(
    () => onToggle(item.id),
    () => onOpen(item.id),
  );
  return (
    <Pressable
      {...press}
      testID="review-tile"
      accessibilityRole="checkbox"
      accessibilityState={{ checked: isSelected }}
      accessibilityLabel={['Screenshot', formatDateTime(item.taken_at), size, note]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint="Selects it for deletion. Hold to open it"
      accessibilityActions={[{ name: 'longpress', label: 'Open' }]}
      onAccessibilityAction={() => onOpen(item.id)}
      style={{ height }}
      className="m-1 overflow-hidden rounded-lg bg-card active:opacity-70 dark:bg-card-dark"
    >
      <NativeImage uri={item.uri} version={item.modified_at} style={{ flex: 1 }} />
      <View
        className={`absolute right-1.5 top-1.5 h-7 w-7 items-center justify-center rounded-full border-2 border-white ${
          isSelected ? 'bg-brand' : 'bg-black/40'
        }`}
      >
        {isSelected ? (
          // Drawn, because a sign would outgrow its circle with large text.
          <View className="-mt-1 h-3.5 w-2 rotate-45 border-b-2 border-r-2 border-white" />
        ) : null}
      </View>
      <Text numberOfLines={2} className="bg-black/70 px-1.5 py-1 text-center text-xs text-white">
        {note ?? size ?? ' '}
      </Text>
    </Pressable>
  );
});
