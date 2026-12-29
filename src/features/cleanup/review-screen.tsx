import { FlashList } from '@shopify/flash-list';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { announce, Body, Button, Card, LiveText } from '@/components/ui';
import { getDatabase } from '@/db/database';
import type { Database } from '@/db/types';
import { formatBytes } from '@/lib/format';

import { AccessNeeded, useHasAccess } from './access-needed';
import {
  deleteSelected,
  emptiedGroups,
  keep,
  LibraryChangedError,
  LibraryUncheckedError,
  loadReview,
  sum,
  type Review,
  type ReviewGroup,
  type ReviewItem,
} from './review';
import { ReviewTile } from './review-tile';
import { isFlat, isSection, SECTION_TEXTS, type Section } from './sections';
import { formatCount } from './texts';
import { useFresh } from './use-fresh';

const MIN_TILE_WIDTH = 120;
const TILE_RATIO = 1.7;

type Row = { header: ReviewGroup } | { item: ReviewItem; isBest: boolean };

const toRows = (review: Review): Row[] =>
  review.groups.flatMap((group) => {
    const isSet = !isFlat(review.section);
    const tiles = group.items.map((item, index) => ({ item, isBest: isSet && index === 0 }));
    return isSet ? [{ header: group }, ...tiles] : tiles;
  });

/** What the person decided on. Counts only for exactly the list it was made for. */
interface Choice {
  review: Review;
  selected: ReadonlySet<number>;
}

const without = (ids: ReadonlySet<number>, left: ReadonlySet<number>) =>
  new Set([...ids].filter((id) => !left.has(id)));

function noteOf({ item, isBest }: { item: ReviewItem; isBest: boolean }): string | null {
  if (item.is_in_use === 1) return 'In use';
  if (item.is_kept === 1) return 'Kept before';
  return isBest ? 'Best to keep' : null;
}

function whereTheyGo(items: readonly ReviewItem[]): string {
  if (Platform.OS !== 'ios') return 'They are deleted from your phone for good.';
  const photos = 'in Recently Deleted for up to 30 days. The space is free after that.';
  const shared = items.filter((item) => item.asset_id === null).length;
  if (shared === 0) return `Photos keeps them ${photos}`;
  const gone = 'Images that you shared from other apps are deleted for good.';
  return shared === items.length ? gone : `${gone} Photos keeps the others ${photos}`;
}

function ask(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-12 min-w-12 justify-center active:opacity-80"
    >
      <Text className="text-base font-medium text-brand dark:text-brand-dark">{label}</Text>
    </Pressable>
  );
}

function GroupHeader({
  group,
  isEmptied,
  onKeep,
}: {
  group: ReviewGroup;
  isEmptied: boolean;
  onKeep: () => void;
}) {
  return (
    <View className="px-1 pt-4">
      <View className="flex-row flex-wrap items-center justify-between gap-x-3">
        <Text
          accessibilityRole="header"
          className="shrink text-base font-semibold text-ink dark:text-ink-dark"
        >
          {formatCount(group.items.length)}
        </Text>
        <LinkButton label="Keep all" onPress={onKeep} />
      </View>
      {isEmptied ? (
        <Text className="pb-1 text-sm font-medium text-ink dark:text-ink-dark">
          ⚠ You selected all of them. None would stay.
        </Text>
      ) : null}
    </View>
  );
}

function ReviewList({ review, reload }: { review: Review; reload: () => Promise<void> }) {
  const { section, total } = review;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [choice, setChoice] = useState<Choice>({ review, selected: review.preselected });
  // Extra copies that the person wants to keep after all. They stay so in every later list.
  const [spared, setSpared] = useState<ReadonlySet<number>>(new Set());
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // A choice made for an older list must never apply to a new one: another copy may be the last now.
  const suggested = useMemo(() => without(review.preselected, spared), [review, spared]);
  const selected = choice.review === review ? choice.selected : suggested;
  const items = useMemo(() => review.groups.flatMap((group) => group.items), [review]);
  const chosen = useMemo(() => items.filter((item) => selected.has(item.id)), [items, selected]);
  const emptied = useMemo(() => new Set(emptiedGroups(review, selected)), [review, selected]);
  const rows = useMemo(() => toRows(review), [review]);

  const select = (ids: ReadonlySet<number>) => {
    setProblem(null);
    setChoice({ review, selected: ids });
  };
  const toggle = useCallback(
    (id: number) => {
      const next = new Set(selected);
      if (next.delete(id)) {
        if (review.preselected.has(id)) setSpared((current) => new Set(current).add(id));
      } else {
        next.add(id);
        setSpared((current) => without(current, new Set([id])));
      }
      setProblem(null);
      setChoice({ review, selected: next });
    },
    [review, selected],
  );
  const open = useCallback(
    (id: number) => router.push({ pathname: '/screenshot/[id]', params: { id } }),
    [router],
  );

  const run = async (task: (db: Database) => Promise<unknown>) => {
    if (isBusy) return;
    setIsBusy(true);
    setProblem(null);
    try {
      await task(await getDatabase());
    } catch (error) {
      setProblem(
        error instanceof LibraryChangedError || error instanceof LibraryUncheckedError
          ? error.message
          : 'Not everything could be deleted. What is left is still in the list.',
      );
    }
    await reload();
    setIsBusy(false);
  };
  const remove = () =>
    run(async (db) => {
      // Otherwise the phone asks, or `deleteScreenshots` where the phone does not.
      const isConfirmed = emptied.size > 0;
      if (isConfirmed) {
        const message =
          'You selected every copy in at least one set, so none stays. This cannot be undone.';
        if (!(await ask(`Delete ${formatCount(chosen.length)}?`, message))) return;
      }
      if (await deleteSelected(db, review, selected, { isConfirmed })) {
        announce(`Deleted ${formatCount(chosen.length)}`);
      }
    });
  const keepThese = (kept: readonly ReviewItem[]) =>
    run((db) =>
      keep(
        db,
        section,
        kept.map((item) => item.id),
      ),
    );

  const available = width - insets.left - insets.right - 16;
  const columns = Math.max(3, Math.floor(available / MIN_TILE_WIDTH));
  const tileHeight = Math.round((available / columns) * TILE_RATIO);
  const isAllSelected = chosen.length === items.length;
  const bytes = sum(chosen);

  return (
    <View className="flex-1">
      <FlashList
        testID="review-list"
        key={columns}
        data={rows}
        extraData={[selected, tileHeight, isBusy]}
        numColumns={columns}
        keyExtractor={(row) => ('header' in row ? `set ${row.header.key}` : String(row.item.id))}
        getItemType={(row) => ('header' in row ? 'header' : 'tile')}
        overrideItemLayout={(layout, row) => {
          if ('header' in row) layout.span = columns;
        }}
        maintainVisibleContentPosition={{ disabled: true }}
        renderItem={({ item: row }) =>
          'header' in row ? (
            <GroupHeader
              group={row.header}
              isEmptied={emptied.has(row.header)}
              onKeep={() => void keepThese(row.header.items)}
            />
          ) : (
            <ReviewTile
              item={row.item}
              height={tileHeight}
              isSelected={selected.has(row.item.id)}
              note={noteOf(row)}
              onToggle={toggle}
              onOpen={open}
            />
          )
        }
        ListHeaderComponent={
          <View className="gap-1 px-1 pb-2 pt-4">
            <Body testID="review-reason">{SECTION_TEXTS[section].reason}</Body>
            <Body>Tap to select, hold to open.</Body>
            {total > items.length ? (
              <Body>
                These are the first {items.length.toLocaleString('en')} of{' '}
                {total.toLocaleString('en')}. The others follow after them.
              </Body>
            ) : null}
            {isFlat(section) ? (
              <LinkButton
                label={isAllSelected ? 'Select none' : 'Select all'}
                onPress={() =>
                  select(isAllSelected ? new Set() : new Set(items.map((item) => item.id)))
                }
              />
            ) : null}
          </View>
        }
        contentContainerStyle={{
          paddingLeft: insets.left + 8,
          paddingRight: insets.right + 8,
          paddingBottom: 16,
        }}
      />
      <ScrollView
        // With very large text, this would otherwise leave no room for the screenshots.
        style={{ maxHeight: height / 2 }}
        className="grow-0 border-t border-card dark:border-card-dark"
        contentContainerClassName="gap-2 px-5 pt-3"
        contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}
        alwaysBounceVertical={false}
      >
        {problem ? <LiveText isError>{problem}</LiveText> : null}
        {chosen.length > 0 ? (
          <>
            <Button
              testID="delete-selected"
              label={`Delete ${formatCount(chosen.length)}${bytes > 0 ? ` (${formatBytes(bytes)})` : ''}`}
              busy={isBusy}
              onPress={() => void remove()}
            />
            {isFlat(section) ? (
              <LinkButton
                label="Keep them, do not suggest again"
                onPress={() => void keepThese(chosen)}
              />
            ) : null}
            <Text className="text-xs text-muted dark:text-muted-dark">{whereTheyGo(chosen)}</Text>
          </>
        ) : (
          <Body>Nothing selected.</Body>
        )}
      </ScrollView>
    </View>
  );
}

function SectionReview({ section }: { section: Section }) {
  const load = useCallback((db: Database) => loadReview(db, section, Date.now()), [section]);
  const { value: review, hasFailed, reload } = useFresh(load);
  if (hasFailed) {
    return (
      <View className="p-5">
        <Card title="Could not look through your library">
          <Body>Nothing was changed. Check that your phone has free storage.</Body>
          <Button label="Try again" onPress={() => void reload()} />
        </Card>
      </View>
    );
  }
  if (review === null) return <ActivityIndicator className="p-8" />;
  if (review.groups.length === 0) {
    return (
      <View className="p-5">
        <Card title="All done">
          <Body>There is nothing left to review here.</Body>
        </Card>
      </View>
    );
  }
  return <ReviewList review={review} reload={reload} />;
}

/** Everything that is suggested for one reason. Nothing goes without a look and a confirmation. */
export function ReviewScreen() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const hasAccess = useHasAccess();
  return (
    <View className="flex-1 bg-surface dark:bg-surface-dark">
      <Stack.Screen options={{ title: isSection(section) ? SECTION_TEXTS[section].title : '' }} />
      {hasAccess ? null : (
        <View className="p-5">
          <AccessNeeded />
        </View>
      )}
      {hasAccess && isSection(section) ? <SectionReview section={section} /> : null}
    </View>
  );
}
