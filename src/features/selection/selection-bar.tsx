import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, ChipRow } from '@/components/chip';
import { LinkButton } from '@/components/link-button';
import { Sheet } from '@/components/sheet';
import { getDatabase } from '@/db/database';
import { filterAvailable, listOriginals } from '@/db/screenshots';
import { CATEGORIES, type Category, type Database } from '@/db/types';
import type { AlbumSource } from '@/features/collections/album';
import { FilingSheet, MoveSheet } from '@/features/collections/group-sheets';
import { removeFromGroup, setFavorite } from '@/features/collections/groups';
import { announceChange } from '@/features/collections/use-live';
import { reloadLibrary, useLibrary } from '@/features/library/library-store';
import { deleteScreenshots } from '@/features/library/originals';
import { CATEGORY_LABELS } from '@/features/organize/categories';
import { chooseCategories } from '@/features/organize/organize';

import { exportScreenshots, shareScreenshots } from './share';
import type { Selection } from './use-selection';

type OpenSheet = 'collection' | 'tag' | 'move' | 'category';

function CategorySheet({
  onChoose,
  onClose,
}: {
  onChoose: (category: Category | null) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Choose a category" closeLabel="Cancel" onClose={onClose}>
      <View className="flex-row flex-wrap gap-2">
        {CATEGORIES.map((category) => (
          <Chip
            key={category}
            label={CATEGORY_LABELS[category]}
            selected={false}
            onPress={() => onChoose(category)}
          />
        ))}
        <Chip label="Automatic" selected={false} onPress={() => onChoose(null)} />
      </View>
    </Sheet>
  );
}

/**
 * What can be done with the selected screenshots. Lies over the top of the screen, so that the grid
 * does not move when selecting starts. Put it after the grid.
 */
export function SelectionBar({
  selection,
  source,
  startsAtTop = false,
  listAll,
}: {
  selection: Selection;
  /** The collection, tag or favorites that the screen shows, if any. */
  source?: AlbumSource;
  /** Whether the screen has no header of its own, and begins behind the phone's status bar. */
  startsAtTop?: boolean;
  /** The ids of everything that the screen shows, also of what was not loaded yet. */
  listAll: () => Promise<number[]>;
}) {
  const insets = useSafeAreaInsets();
  const [isBusy, setIsBusy] = useState(false);
  const [open, setOpen] = useState<OpenSheet | null>(null);
  const { selected, start, drop, stop } = selection;
  const ids = useMemo(() => [...(selected ?? [])], [selected]);
  const library = useLibrary((state) => state.items);

  // Screenshots can disappear while they are selected, also when only a part of them was deleted.
  useEffect(() => {
    if (ids.length === 0) return;
    getDatabase()
      .then((db) => filterAvailable(db, ids))
      .then((left) => {
        if (left.length === ids.length) return;
        const known = new Set(left);
        drop(ids.filter((id) => !known.has(id)));
      })
      .catch(() => undefined);
    // Only after a change of the library, not after every tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library]);

  if (selected === null) return null;

  /** Stops selecting afterwards, unless `task` resolves with false. */
  const run = async (task: (db: Database) => Promise<unknown>) => {
    if (isBusy) return;
    setIsBusy(true);
    setOpen(null);
    try {
      if ((await task(await getDatabase())) !== false) stop();
    } catch (error) {
      Alert.alert(
        'This did not work completely',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setIsBusy(false);
    }
  };
  const finish = () => {
    setOpen(null);
    stop();
  };
  const favorite = (isFavorite: boolean) =>
    run(async (db) => {
      await setFavorite(db, ids, isFavorite);
      await reloadLibrary(db);
    });
  const categorize = (category: Category | null) =>
    run(async (db) => {
      await chooseCategories(db, ids, category);
      await reloadLibrary(db);
    });
  const takeOut = () =>
    run(async (db) => {
      if (!source || source.kind === 'favorites') return;
      await removeFromGroup(db, source.kind, source.id, ids);
      announceChange();
    });
  const remove = () => run(async (db) => deleteScreenshots(db, await listOriginals(db, ids)));
  const selectAll = () =>
    run(async () => {
      start(await listAll());
      return false;
    });

  const count = ids.length.toLocaleString('en');
  return (
    <View
      testID="selection-bar"
      className="absolute inset-x-0 top-0 gap-1 border-b border-card bg-surface pb-3 dark:border-card-dark dark:bg-surface-dark"
      style={{
        paddingTop: startsAtTop ? insets.top + 8 : 0,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <View className="flex-row items-center justify-between gap-4 px-5">
        <LinkButton label="Cancel" disabled={isBusy} onPress={stop} />
        <Text
          testID="selection-count"
          accessibilityLiveRegion="polite"
          className="shrink text-base font-semibold text-ink dark:text-ink-dark"
        >
          {ids.length === 0 ? 'Select screenshots' : `${count} selected`}
        </Text>
        <LinkButton label="Select all" disabled={isBusy} onPress={() => void selectAll()} />
      </View>
      {isBusy ? (
        <ActivityIndicator accessibilityLabel="Working" className="h-11" />
      ) : ids.length === 0 ? null : (
        <ChipRow>
          {source?.kind === 'favorites' ? (
            <Chip
              label="Remove from favorites"
              selected={false}
              onPress={() => void favorite(false)}
            />
          ) : (
            <Chip
              testID="select-favorite"
              label="Favorite"
              selected={false}
              onPress={() => void favorite(true)}
            />
          )}
          {source?.kind === 'collection' ? (
            <>
              <Chip
                testID="select-move"
                label="Move"
                selected={false}
                onPress={() => setOpen('move')}
              />
              <Chip label="Take out" selected={false} onPress={() => void takeOut()} />
            </>
          ) : null}
          {source?.kind === 'tag' ? (
            <Chip label="Remove tag" selected={false} onPress={() => void takeOut()} />
          ) : null}
          <Chip
            testID="select-collections"
            label="Collections"
            selected={false}
            onPress={() => setOpen('collection')}
          />
          <Chip testID="select-tags" label="Tags" selected={false} onPress={() => setOpen('tag')} />
          <Chip
            testID="select-category"
            label="Category"
            selected={false}
            onPress={() => setOpen('category')}
          />
          <Chip
            testID="select-share"
            label="Share"
            selected={false}
            onPress={() => void run((db) => shareScreenshots(db, ids))}
          />
          <Chip
            testID="select-export"
            label="Export"
            selected={false}
            onPress={() => void run((db) => exportScreenshots(db, ids))}
          />
          <Chip
            testID="select-delete"
            label="Delete"
            selected={false}
            onPress={() => void remove()}
          />
        </ChipRow>
      )}
      {open === 'collection' || open === 'tag' ? (
        <FilingSheet kind={open} ids={ids} onClose={finish} />
      ) : null}
      {open === 'move' && source?.kind === 'collection' ? (
        <MoveSheet from={source.id} ids={ids} onClose={() => setOpen(null)} onMoved={finish} />
      ) : null}
      {open === 'category' ? (
        <CategorySheet
          onChoose={(category) => void categorize(category)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}
