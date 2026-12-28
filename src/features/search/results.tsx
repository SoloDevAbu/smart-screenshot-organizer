import { useEffect, useRef, type ReactElement } from 'react';
import { FlatList, Image, View } from 'react-native';

import type { ScreenshotListItem } from '@/db/screenshots';

const COLUMNS = 3;

export function Results({
  items,
  question,
  header,
  empty,
  onEndReached,
}: {
  items: ScreenshotListItem[];
  /** What `items` answers. When it changes, the list starts at the top again. */
  question: unknown;
  header: ReactElement;
  empty: ReactElement;
  onEndReached: () => void;
}) {
  const list = useRef<FlatList<ScreenshotListItem>>(null);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [question]);

  return (
    <FlatList
      ref={list}
      data={items}
      numColumns={COLUMNS}
      keyExtractor={(item) => String(item.id)}
      renderItem={({ item }) => (
        <View className="aspect-[9/16] w-1/3 p-0.5">
          {/* Decoded at the size it is shown, which keeps memory low. */}
          <Image
            source={{ uri: item.uri }}
            resizeMethod="resize"
            className="flex-1 rounded-md bg-card dark:bg-card-dark"
          />
        </View>
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      onEndReached={onEndReached}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      removeClippedSubviews
    />
  );
}
