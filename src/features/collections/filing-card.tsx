import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, View } from 'react-native';

import { Chip } from '@/components/chip';
import { LinkButton } from '@/components/link-button';
import { Card } from '@/components/ui';
import { getDatabase } from '@/db/database';
import type { Reader, ScreenshotRow } from '@/db/types';
import { reloadLibrary } from '@/features/library/library-store';
import { shareScreenshots } from '@/features/selection/share';

import { FilingSheet } from './group-sheets';
import { listMemberships, setFavorite, type GroupKind } from './groups';
import { useLive } from './use-live';

const KINDS: readonly GroupKind[] = ['collection', 'tag'];

/** Favorite, collections and tags of one screenshot. */
export function FilingCard({ row }: { row: Pick<ScreenshotRow, 'id' | 'is_favorite'> }) {
  const ids = useMemo(() => [row.id], [row.id]);
  const [open, setOpen] = useState<GroupKind | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const load = useCallback(
    async (db: Reader) => {
      const lists = await Promise.all(KINDS.map((kind) => listMemberships(db, kind, ids)));
      return KINDS.flatMap((kind, index) =>
        (lists[index] ?? []).filter(({ count }) => count > 0).map((group) => ({ ...group, kind })),
      );
    },
    [ids],
  );
  const groups = useLive(load);
  const isFavorite = row.is_favorite === 1;

  const toggleFavorite = async () => {
    try {
      const db = await getDatabase();
      await setFavorite(db, ids, !isFavorite);
      await reloadLibrary(db);
    } catch {
      Alert.alert('This could not be saved', 'Check that your phone has free storage.');
    }
  };
  const share = async () => {
    setIsSharing(true);
    try {
      await shareScreenshots(await getDatabase(), ids);
    } catch {
      Alert.alert('This could not be shared', 'Please try again.');
    } finally {
      setIsSharing(false);
    }
  };
  return (
    <Card title="Organize">
      <View className="flex-row flex-wrap gap-2">
        <Chip
          isOnCard
          label={isFavorite ? '★ Favorite' : '☆ Favorite'}
          selected={isFavorite}
          onPress={() => void toggleFavorite()}
        />
        {groups?.map(({ kind, id, name }) => (
          <Chip
            key={`${kind} ${id}`}
            isOnCard
            label={kind === 'tag' ? `#${name}` : name}
            selected={false}
            onPress={() => router.push({ pathname: '/album/[kind]', params: { kind, id } })}
          />
        ))}
      </View>
      <View className="flex-row flex-wrap gap-x-6">
        <LinkButton label="Add to collection" onPress={() => setOpen('collection')} />
        <LinkButton label="Add tag" onPress={() => setOpen('tag')} />
        <LinkButton label="Share" disabled={isSharing} onPress={() => void share()} />
      </View>
      {open === null ? null : <FilingSheet kind={open} ids={ids} onClose={() => setOpen(null)} />}
    </Card>
  );
}
