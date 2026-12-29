import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LinkButton } from '@/components/link-button';
import { Body, Card } from '@/components/ui';
import { VaultImage, type VaultItem } from '@vault';

import { confirmDelete, confirmMoveOut } from './vault-actions';
import { useVault } from './vault-store';
import { Bar, VaultErrorText } from './vault-ui';

const GAP = 2;
const MIN_TILE = 110;

export function describeItem({ takenAt, isDamaged }: VaultItem): string {
  if (isDamaged) return 'Damaged item';
  return `Screenshot from ${new Date(takenAt).toLocaleDateString('en', { dateStyle: 'medium' })}`;
}

export function VaultGrid() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const items = useVault((state) => state.items);
  const isBusy = useVault((state) => state.isBusy);
  /** Null when not selecting. */
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);

  const columns = Math.max(3, Math.floor(width / MIN_TILE));
  const size = (width - GAP * (columns - 1)) / columns;
  const ids = [...(selected ?? [])];
  const stopSelecting = () => setSelected(null);

  function press({ id }: VaultItem) {
    if (selected === null) {
      router.push({ pathname: '/vault/[id]', params: { id } });
      return;
    }
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }

  const header = (
    <View className="px-5 pb-3" style={{ paddingTop: insets.top + 16 }}>
      <Text accessibilityRole="header" className="text-3xl font-bold text-ink dark:text-ink-dark">
        Private vault
      </Text>
      {selected === null ? (
        <Bar>
          <LinkButton label="Close" onPress={() => router.back()} />
          {items.length > 0 ? (
            <LinkButton label="Select" onPress={() => setSelected(new Set())} />
          ) : null}
          <LinkButton label="Options" onPress={() => router.push('/vault/options')} />
        </Bar>
      ) : (
        <Bar>
          <LinkButton label="Done" onPress={stopSelecting} />
          <LinkButton
            label="Move out"
            disabled={ids.length === 0 || isBusy}
            onPress={() => confirmMoveOut(ids, stopSelecting)}
          />
          <LinkButton
            label="Delete"
            isDanger
            disabled={ids.length === 0 || isBusy}
            onPress={() => confirmDelete(ids, stopSelecting)}
          />
        </Bar>
      )}
      <VaultErrorText />
    </View>
  );

  return (
    <FlatList
      key={columns}
      className="flex-1 bg-surface dark:bg-surface-dark"
      data={items}
      extraData={selected}
      numColumns={columns}
      keyExtractor={(item) => item.id}
      columnWrapperStyle={{ gap: GAP }}
      contentContainerStyle={{ gap: GAP, paddingBottom: insets.bottom + 32 }}
      initialNumToRender={18}
      windowSize={5}
      removeClippedSubviews
      ListHeaderComponent={header}
      ListEmptyComponent={
        <View className="px-5">
          <Card title="The vault is empty">
            <Body>Open a screenshot in your library and choose Move to vault.</Body>
          </Card>
        </View>
      }
      renderItem={({ item }) => (
        <VaultTile
          item={item}
          size={size}
          isSelected={selected?.has(item.id)}
          onPress={() => press(item)}
        />
      )}
    />
  );
}

function VaultTile({
  item,
  size,
  isSelected,
  onPress,
}: {
  item: VaultItem;
  size: number;
  /** Undefined when not selecting. */
  isSelected: boolean | undefined;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="vault-item"
      accessibilityRole={isSelected === undefined ? 'imagebutton' : 'checkbox'}
      accessibilityState={isSelected === undefined ? undefined : { checked: isSelected }}
      accessibilityLabel={describeItem(item)}
      onPress={onPress}
      style={{ width: size, height: size }}
      className="bg-card dark:bg-card-dark"
    >
      {item.isDamaged ? (
        <View className="flex-1 items-center justify-center p-2">
          <Body>Damaged</Body>
        </View>
      ) : (
        <VaultImage itemId={item.id} style={{ width: size, height: size }} />
      )}
      {isSelected ? (
        <View className="absolute inset-0 items-end justify-end border-4 border-brand bg-brand/30 p-1">
          <Text className="rounded-full bg-brand px-2 py-0.5 font-bold text-white">✓</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
