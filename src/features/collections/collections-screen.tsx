import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NativeImage } from '@engine';
import { Chip, ChipRow } from '@/components/chip';
import { LinkButton } from '@/components/link-button';
import { Body, Card, PAGE_END } from '@/components/ui';
import type { Reader } from '@/db/types';
import { VaultCard } from '@/features/vault/vault-card';

import { countFavorites } from './album';
import { NameSheet } from './group-sheets';
import { createGroup, listGroups, type Group } from './groups';
import { useLive } from './use-live';

const NOTHING: Group[] = [];
const loadCollections = (db: Reader) => listGroups(db, 'collection');
const loadTags = (db: Reader) => listGroups(db, 'tag');

export const countLabel = (count: number) =>
  `${count.toLocaleString('en')} ${count === 1 ? 'screenshot' : 'screenshots'}`;

function Favorites() {
  const count = useLive(countFavorites) ?? 0;
  return (
    <Pressable
      testID="favorites"
      accessibilityRole="button"
      accessibilityLabel={`Favorites, ${countLabel(count)}`}
      onPress={() => router.push({ pathname: '/album/[kind]', params: { kind: 'favorites' } })}
      className="mx-5 min-h-14 flex-row items-center justify-between rounded-2xl bg-card px-4 active:opacity-80 dark:bg-card-dark"
    >
      <Text className="text-lg font-semibold text-ink dark:text-ink-dark">★ Favorites</Text>
      <Text className="text-sm text-muted dark:text-muted-dark">{count.toLocaleString('en')}</Text>
    </Pressable>
  );
}

function Tags() {
  const tags = useLive(loadTags) ?? NOTHING;
  if (tags.length === 0) return null;
  return (
    <ChipRow>
      {tags.map(({ id, name, count }) => (
        <Chip
          key={id}
          label={`#${name} · ${count.toLocaleString('en')}`}
          selected={false}
          onPress={() => router.push({ pathname: '/album/[kind]', params: { kind: 'tag', id } })}
        />
      ))}
    </ChipRow>
  );
}

function CollectionTile({ group }: { group: Group }) {
  const isPinned = group.is_pinned === 1;
  return (
    <Pressable
      testID="collection"
      accessibilityRole="button"
      accessibilityLabel={`${group.name}, ${countLabel(group.count)}${isPinned ? ', pinned' : ''}`}
      onPress={() =>
        router.push({ pathname: '/album/[kind]', params: { kind: 'collection', id: group.id } })
      }
      // Half the width, also for the last one of an uneven number.
      className="max-w-[50%] flex-1 p-1.5 active:opacity-80"
    >
      <View className="overflow-hidden rounded-2xl bg-card dark:bg-card-dark">
        <View className="h-28">
          {group.cover_uri === null ? null : (
            <NativeImage
              uri={group.cover_uri}
              version={group.cover_version ?? 0}
              style={{ flex: 1 }}
            />
          )}
        </View>
        <View className="p-3">
          <Text numberOfLines={1} className="text-base font-semibold text-ink dark:text-ink-dark">
            {group.name}
          </Text>
          <Text className="text-sm text-muted dark:text-muted-dark">
            {`${group.count.toLocaleString('en')}${isPinned ? ' · Pinned' : ''}`}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

export function CollectionsScreen() {
  const insets = useSafeAreaInsets();
  const collections = useLive(loadCollections);
  const [isNaming, setIsNaming] = useState(false);
  return (
    <View className="flex-1 bg-surface dark:bg-surface-dark">
      <FlatList
        data={collections ?? NOTHING}
        numColumns={2}
        keyExtractor={(group) => String(group.id)}
        renderItem={({ item }) => <CollectionTile group={item} />}
        columnWrapperStyle={{ paddingHorizontal: 14 }}
        initialNumToRender={8}
        windowSize={5}
        contentContainerStyle={{
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + PAGE_END,
        }}
        ListHeaderComponent={
          <View className="gap-4 pb-3">
            <View className="flex-row items-center justify-between px-5">
              <Text
                accessibilityRole="header"
                className="text-3xl font-bold text-ink dark:text-ink-dark"
              >
                Collections
              </Text>
              <LinkButton
                testID="new-collection"
                label="New collection"
                onPress={() => setIsNaming(true)}
              />
            </View>
            <Favorites />
            <Tags />
          </View>
        }
        ListEmptyComponent={
          collections === undefined ? undefined : (
            <View className="px-5">
              <Card title="No collections yet">
                <Body>Group screenshots you want to keep together.</Body>
              </Card>
            </View>
          )
        }
        ListFooterComponent={
          <View className="px-5 pt-4">
            <VaultCard />
          </View>
        }
      />
      {isNaming ? (
        <NameSheet
          title="New collection"
          label="Name"
          onSave={(db, name) => createGroup(db, 'collection', name)}
          onClose={() => setIsNaming(false)}
        />
      ) : null}
    </View>
  );
}
