import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useStore } from 'zustand';

import { LinkButton } from '@/components/link-button';
import { Body, Button, Card } from '@/components/ui';
import { getDatabase } from '@/db/database';
import type { Database, Reader } from '@/db/types';
import { ScreenshotGrid } from '@/features/library/screenshot-grid';
import { SelectionBar } from '@/features/selection/selection-bar';
import { useSelection } from '@/features/selection/use-selection';

import { countFavorites, createAlbum, listAlbumIds, type AlbumSource } from './album';
import { countLabel } from './collections-screen';
import { NameSheet } from './group-sheets';
import { deleteGroup, getGroup, pinCollection, renameGroup, type Group } from './groups';
import { announceChange, useChanges, useLive } from './use-live';

/** Collections and tags can be renamed and deleted. Favorites cannot. */
function GroupActions({ kind, group }: { kind: 'collection' | 'tag'; group: Group }) {
  const router = useRouter();
  const [isNaming, setIsNaming] = useState(false);

  const change = async (task: (db: Database) => Promise<void>) => {
    try {
      await task(await getDatabase());
      announceChange();
    } catch {
      Alert.alert('This could not be saved', 'Check that your phone has free storage.');
    }
  };
  const remove = () =>
    Alert.alert(`Delete the ${kind} “${group.name}”?`, 'Your screenshots stay in the library.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void change(async (db) => {
            await deleteGroup(db, kind, group.id);
            router.back();
          }),
      },
    ]);
  const isPinned = group.is_pinned === 1;
  return (
    <>
      <LinkButton label="Rename" onPress={() => setIsNaming(true)} />
      {kind === 'collection' ? (
        <LinkButton
          label={isPinned ? 'Unpin' : 'Pin'}
          onPress={() => void change((db) => pinCollection(db, group.id, !isPinned))}
        />
      ) : null}
      <LinkButton label="Delete" isDanger onPress={remove} />
      {isNaming ? (
        <NameSheet
          title={`Rename ${kind}`}
          label="Name"
          initial={group.name}
          onSave={(db, name) => renameGroup(db, kind, group.id, name)}
          onClose={() => setIsNaming(false)}
        />
      ) : null}
    </>
  );
}

function titleOf(source: AlbumSource, group: Group | null): string {
  if (source.kind === 'favorites') return 'Favorites';
  if (!group) return '';
  return source.kind === 'tag' ? `#${group.name}` : group.name;
}

function AlbumView({ source }: { source: AlbumSource }) {
  const [album] = useState(() => createAlbum(source));
  const { items, isLoaded, hasFailed, reload, loadMore } = useStore(album);
  const { revision, items: library } = useChanges();
  const selection = useSelection();
  useEffect(() => {
    void reload();
  }, [reload, revision, library]);

  const load = useCallback(
    async (db: Reader) =>
      source.kind === 'favorites'
        ? { group: null, count: await countFavorites(db) }
        : await getGroup(db, source.kind, source.id).then((group) => ({
            group,
            count: group?.count ?? 0,
          })),
    [source],
  );
  const facts = useLive(load);
  return (
    <>
      <Stack.Screen options={{ title: titleOf(source, facts?.group ?? null) }} />
      <ScreenshotGrid
        items={items}
        startsAtTop={false}
        groupByMonth
        selection={selection}
        onEndReached={() => void loadMore()}
        header={
          <View className="px-5">
            <Text className="pt-3 text-sm text-muted dark:text-muted-dark">
              {facts ? countLabel(facts.count) : ''}
            </Text>
            <View className="flex-row flex-wrap items-center gap-x-6">
              {items.length > 0 ? (
                <LinkButton label="Select" onPress={() => selection.start()} />
              ) : null}
              {source.kind !== 'favorites' && facts?.group ? (
                <GroupActions kind={source.kind} group={facts.group} />
              ) : null}
            </View>
          </View>
        }
        empty={
          !isLoaded ? undefined : (
            <View className="px-5 pt-2">
              {hasFailed ? (
                <Card title="Could not open this">
                  <Button label="Try again" onPress={() => void reload()} />
                </Card>
              ) : (
                <Card title="Nothing here yet">
                  <Body>
                    Touch and hold a screenshot in your library to select it, then add it from
                    there.
                  </Body>
                </Card>
              )}
            </View>
          )
        }
      />
      <SelectionBar
        selection={selection}
        source={source}
        listAll={async () => listAlbumIds(await getDatabase(), source)}
      />
    </>
  );
}

function toSource(kind: string, id: string | undefined): AlbumSource {
  return kind === 'collection' || kind === 'tag' ? { kind, id: Number(id) } : { kind: 'favorites' };
}

/** The screenshots in a collection, with a tag, or marked as favorites. */
export function AlbumScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id?: string }>();
  const [source] = useState(() => toSource(kind, id));
  return (
    <View className="flex-1 bg-surface dark:bg-surface-dark">
      <AlbumView source={source} />
    </View>
  );
}
