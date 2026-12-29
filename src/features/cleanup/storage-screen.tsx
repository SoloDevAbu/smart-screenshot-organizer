import { router, Stack } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Body, Button, Card } from '@/components/ui';
import { getDatabase } from '@/db/database';
import { useIndexProgress } from '@/features/indexing/progress';
import { CATEGORY_LABELS } from '@/features/organize/categories';
import { formatBytes, formatMonth } from '@/lib/format';

import { AccessNeeded, useHasAccess } from './access-needed';
import { Bars } from './charts';
import { getSuggestions, getUsage, type Suggestions, type Usage } from './insights';
import { forgetKept } from './review';
import { SECTION_TEXTS, type Amount, type Section } from './sections';
import { formatAmount, formatCount } from './texts';
import { useFresh } from './use-fresh';

const loadUsage = (db: Parameters<typeof getUsage>[0]) => getUsage(db, Date.now());
const loadSuggestions = (db: Parameters<typeof getSuggestions>[0]) =>
  getSuggestions(db, Date.now());

function Total({ usage }: { usage: Usage }) {
  return (
    <Card title="Your screenshots">
      <Text testID="storage-total" className="text-4xl font-bold text-ink dark:text-ink-dark">
        {usage.bytes === 0 && usage.unmeasured > 0 ? 'Measuring…' : formatBytes(usage.bytes)}
      </Text>
      <Body>{formatCount(usage.count)} on this phone.</Body>
      {usage.unmeasured > 0 ? (
        <Body>The size of {formatCount(usage.unmeasured)} is not known yet.</Body>
      ) : null}
    </Card>
  );
}

function SectionRow({ section, ...amount }: Amount & { section: Section }) {
  const { title } = SECTION_TEXTS[section];
  return (
    <Pressable
      testID={`cleanup-${section}`}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${formatAmount(amount)}`}
      onPress={() => router.push({ pathname: '/cleanup/[section]', params: { section } })}
      className="min-h-14 flex-row items-center justify-between gap-3 rounded-xl bg-surface px-4 py-2 active:opacity-80 dark:bg-surface-dark"
    >
      <View className="shrink">
        <Text className="text-base font-medium text-ink dark:text-ink-dark">{title}</Text>
        <Text className="text-sm text-muted dark:text-muted-dark">{formatAmount(amount)}</Text>
      </View>
      <Text className="text-2xl text-muted dark:text-muted-dark">›</Text>
    </Pressable>
  );
}

function Cleanup({
  suggestions,
  onChange,
}: {
  suggestions: Suggestions | null;
  onChange: () => Promise<void>;
}) {
  const remaining = useIndexProgress((state) => state.remaining);
  const suggestAgain = async () => {
    await forgetKept(await getDatabase()).catch(() => undefined);
    await onChange();
  };
  if (suggestions === null) {
    return (
      <Card title="Looking for what you may not need">
        <ActivityIndicator className="self-start" />
      </Card>
    );
  }
  const { sections, total, kept } = suggestions;
  const nothingYet = remaining > 0 ? 'Nothing to clean up so far' : 'Nothing to clean up';
  return (
    <Card title={sections.length > 0 ? 'What you could delete' : nothingYet}>
      {sections.length > 0 ? (
        <Body testID="possible-savings">
          Up to {formatAmount(total)}. You look at everything first, and nothing is deleted without
          your confirmation.
        </Body>
      ) : (
        <Body>No copies, old codes or other screenshots that you may not need.</Body>
      )}
      {remaining > 0 ? (
        <Body>Still reading {formatCount(remaining)}. More may turn up afterwards.</Body>
      ) : null}
      {sections.map((row) => (
        <SectionRow key={row.section} {...row} />
      ))}
      {kept > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void suggestAgain()}
          className="min-h-12 justify-center active:opacity-80"
        >
          <Text className="text-base font-medium text-brand dark:text-brand-dark">
            Suggest what you kept again ({kept.toLocaleString('en')})
          </Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

function Storage() {
  const usage = useFresh(loadUsage);
  const suggestions = useFresh(loadSuggestions);
  const reload = () => Promise.all([usage.reload(), suggestions.reload()]);
  return (
    <>
      {usage.hasFailed || suggestions.hasFailed ? (
        <Card title="Could not look through your library">
          <Body>Nothing was changed. Check that your phone has free storage.</Body>
          <Button label="Try again" onPress={() => void reload()} />
        </Card>
      ) : null}
      {usage.value ? <Total usage={usage.value} /> : null}
      {suggestions.hasFailed ? null : (
        <Cleanup suggestions={suggestions.value} onChange={suggestions.reload} />
      )}
      {usage.value && usage.value.bytes > 0 ? (
        <>
          <Card title="Space by category">
            <Bars
              rows={usage.value.categories.map((row) => ({
                ...row,
                label: CATEGORY_LABELS[row.category],
              }))}
            />
          </Card>
          <Card title="Space by month taken">
            <Body>The last 12 months, the newest first.</Body>
            <Bars
              rows={usage.value.months
                .filter((month) => month.count > 0)
                .reverse()
                .map((month) => ({ ...month, label: formatMonth(month.start) }))}
            />
          </Card>
        </>
      ) : null}
    </>
  );
}

/** How much space screenshots take, and what could go. */
export function StorageScreen() {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      testID="storage-screen"
      className="flex-1 bg-surface dark:bg-surface-dark"
      contentContainerClassName="gap-4 px-5 pt-4"
      contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
    >
      <Stack.Screen options={{ title: 'Storage and cleanup' }} />
      {useHasAccess() ? <Storage /> : <AccessNeeded />}
    </ScrollView>
  );
}
