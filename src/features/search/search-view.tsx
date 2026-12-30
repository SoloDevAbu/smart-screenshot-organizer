import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { AppState, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, ChipRow } from '@/components/chip';
import { LinkButton } from '@/components/link-button';
import { Body, Button, Card, LiveText, Title } from '@/components/ui';
import { useOneColumn } from '@/components/use-one-column';
import { getDatabase } from '@/db/database';
import { CATEGORIES } from '@/db/types';
import { subscribeToChanges } from '@/features/collections/use-live';
import { catchUp } from '@/features/indexing/catch-up';
import { useIndexProgress } from '@/features/indexing/progress';
import { useLibrary } from '@/features/library/library-store';
import { ScreenshotGrid } from '@/features/library/screenshot-grid';
import { CATEGORY_LABELS } from '@/features/organize/categories';
import { SelectionBar } from '@/features/selection/selection-bar';
import { useSelection } from '@/features/selection/use-selection';

import { isEmptyRequest, PERIODS, search, type Period } from './search';
import { useSearch } from './search-store';

const PERIOD_LABELS: Record<Period, string> = {
  any: 'Any time',
  week: 'Last 7 days',
  month: 'Last 30 days',
  year: 'This year',
};

function SearchField() {
  const text = useSearch((state) => state.request.text);
  const update = useSearch((state) => state.update);
  return (
    <View className="mx-5 flex-row items-center rounded-xl bg-card dark:bg-card-dark">
      {/* text-base also sets a line height, and iOS then draws large text at the lower edge. */}
      <TextInput
        testID="search-field"
        accessibilityLabel="Search screenshots"
        value={text}
        onChangeText={(value) => update({ text: value })}
        placeholder="Words, dates, categories or tags"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={200}
        className="placeholder:text-muted dark:placeholder:text-muted-dark min-h-12 flex-1 px-4 text-[16px] text-ink dark:text-ink-dark"
      />
      {text ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => update({ text: '' })}
          className="min-h-12 min-w-12 items-center justify-center active:opacity-60"
        >
          <Text className="text-lg text-muted dark:text-muted-dark">✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Categories in use. The chosen one stays, so that it can always be switched off again. */
function useUsedCategories() {
  const counts = useSearch((state) => state.counts);
  const chosen = useSearch((state) => state.request.category);
  return CATEGORIES.filter((category) => counts[category] || category === chosen);
}

function Filters({ onSelect }: { onSelect: () => void }) {
  const { request, tags, update, items, understood, hasMore, answered, failed } = useSearch();
  const categories = useUsedCategories();
  const isAnswered = !isEmptyRequest(answered) && !failed;
  return (
    <View className="gap-3 pb-3">
      <ChipRow>
        {PERIODS.map((period) => (
          <Chip
            key={period}
            label={PERIOD_LABELS[period]}
            selected={request.period === period}
            onPress={() => update({ period })}
          />
        ))}
      </ChipRow>
      {isEmptyRequest(request) || categories.length === 0 ? null : (
        <ChipRow>
          {categories.map((category) => {
            const selected = request.category === category;
            return (
              <Chip
                key={category}
                label={CATEGORY_LABELS[category]}
                selected={selected}
                onPress={() => update({ category: selected ? null : category })}
              />
            );
          })}
        </ChipRow>
      )}
      {tags.length === 0 ? null : (
        <ChipRow>
          {tags.map((tag) => {
            const selected = request.tagId === tag.id;
            return (
              <Chip
                key={tag.id}
                label={`#${tag.name}`}
                selected={selected}
                onPress={() => update({ tagId: selected ? null : tag.id })}
              />
            );
          })}
        </ChipRow>
      )}
      {isAnswered ? (
        <View className="flex-row items-center justify-between gap-4 px-5">
          <LiveText testID="search-summary" className="shrink">
            {`${items.length}${hasMore ? '+' : ''} ${items.length === 1 && !hasMore ? 'result' : 'results'}${
              understood.length > 0 ? ` · also matching ${understood.join(', ')}` : ''
            }`}
          </LiveText>
          {items.length > 0 ? <LinkButton label="Select" onPress={onSelect} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Start() {
  const counts = useSearch((state) => state.counts);
  const update = useSearch((state) => state.update);
  const categories = useUsedCategories();
  const tileWidth = useOneColumn() ? 'min-w-full' : 'min-w-[45%]';
  return (
    <View className="gap-3 px-5">
      {categories.length === 0 ? null : (
        <View className="flex-row flex-wrap gap-3">
          {categories.map((category) => (
            <Pressable
              key={category}
              testID={`category-${category}`}
              accessibilityRole="button"
              accessibilityLabel={`${CATEGORY_LABELS[category]}, ${counts[category] ?? 0} screenshots`}
              onPress={() => update({ category })}
              className={`${tileWidth} flex-1 rounded-2xl bg-card p-4 active:opacity-80 dark:bg-card-dark`}
            >
              <Text className="text-base font-semibold text-ink dark:text-ink-dark">
                {CATEGORY_LABELS[category]}
              </Text>
              <Text className="text-sm text-muted dark:text-muted-dark">
                {counts[category] ?? 0}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      <Card title="Find any screenshot">
        <Body>
          Search by the words inside your screenshots, and by time, category or tag. Try “payments
          last month” or “hotel December 2026”. Put words in quotes to search only the text.
        </Body>
      </Card>
    </View>
  );
}

function Empty() {
  const { answered, failed, refresh } = useSearch();
  if (isEmptyRequest(answered)) return <Start />;
  return (
    <View className="px-5">
      {failed ? (
        <Card title="Search did not work">
          <Button label="Try again" onPress={() => void refresh()} />
        </Card>
      ) : (
        <Card title="Nothing found">
          <Body>Try fewer or shorter words, or another time or category.</Body>
        </Card>
      )}
    </View>
  );
}

export function SearchView() {
  const insets = useSafeAreaInsets();
  const { items, answered, refresh, loadMore } = useSearch();
  const selection = useSelection();
  // Otherwise a change could reach screenshots that are not among the results any more.
  const { stop } = selection;
  useEffect(() => stop(), [answered, stop]);

  useFocusEffect(
    useCallback(() => {
      const update = () => {
        void refresh();
        // Goes on with reading that stopped early, for example because the phone was hot.
        getDatabase()
          .then(catchUp)
          .catch(() => undefined);
      };
      update();
      // "Last 7 days" means something else when the app is opened again tomorrow.
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') update();
      });
      const subscriptions = [
        // New text was read and sorted.
        useIndexProgress.subscribe((now, before) => {
          if (now.revision !== before.revision) void refresh();
        }),
        // Tags were changed.
        subscribeToChanges(() => void refresh()),
        // Screenshots were added to or removed from the phone.
        useLibrary.subscribe((now, before) => {
          if (now.revision !== before.revision) void refresh();
        }),
      ];
      return () => {
        appState.remove();
        subscriptions.forEach((unsubscribe) => unsubscribe());
      };
    }, [refresh]),
  );

  return (
    <View
      className="flex-1 bg-surface dark:bg-surface-dark"
      style={{ paddingTop: insets.top + 16 }}
    >
      <Title className="px-5 pb-4">Search</Title>
      <SearchField />
      <View className="h-3" />
      <ScreenshotGrid
        items={items}
        startsAtTop={false}
        question={answered}
        header={<Filters onSelect={() => selection.start()} />}
        empty={<Empty />}
        onEndReached={() => void loadMore()}
        selection={selection}
      />
      <SelectionBar
        selection={selection}
        startsAtTop
        listAll={async () => {
          const page = await search(await getDatabase(), answered, { limit: 1_000_000 });
          return page.items.map((item) => item.id);
        }}
      />
    </View>
  );
}
