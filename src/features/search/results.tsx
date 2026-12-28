import type { ReactElement } from 'react';
import { FlatList, Image, View } from 'react-native';

import type { ScreenshotListItem } from '@/db/screenshots';

const COLUMNS = 3;

export function Results({
  items,
  header,
  empty,
  onEndReached,
}: {
  items: ScreenshotListItem[];
  header: ReactElement;
  empty: ReactElement;
  onEndReached: () => void;
}) {
  return (
    <FlatList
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
