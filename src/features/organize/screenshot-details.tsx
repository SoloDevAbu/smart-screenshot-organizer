import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Chip } from '@/components/chip';
import { Body, Card } from '@/components/ui';
import { getDatabase } from '@/db/database';
import { CATEGORIES, type Category, type EntityKind } from '@/db/types';
import { ItemActions } from '@/features/actions/item-actions';

import { useLibrary } from '@/features/library/library-store';

import { CATEGORY_LABELS } from './categories';
import { chooseCategory, getScreenshotFacts, type ScreenshotFacts } from './organize';

const KIND_LABELS: Record<EntityKind, string> = {
  url: 'Link',
  phone: 'Phone',
  email: 'Email',
  date: 'Date',
  price: 'Price',
  address: 'Address',
};

function explain({ category, reason, isManual }: ScreenshotFacts): string {
  if (isManual) return 'You chose this category.';
  if (reason) return `Chosen automatically. ${reason}.`;
  return category === 'other' ? 'No category fits clearly.' : 'Chosen automatically.';
}

/** The category and everything that was detected. Meant for the screen of a single screenshot. */
export function ScreenshotDetails({ id }: { id: number }) {
  const [facts, setFacts] = useState<ScreenshotFacts | null>(null);
  const [isChanging, setIsChanging] = useState(false);

  /** Changes after batch actions, which can also change this screenshot's category. */
  const library = useLibrary((state) => state.revision);

  const load = useCallback(async () => getScreenshotFacts(await getDatabase(), id), [id]);

  useEffect(() => {
    let isCurrent = true;
    load().then(
      (loaded) => {
        if (isCurrent) setFacts(loaded);
      },
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [load, library]);

  const choose = async (category: Category | null) => {
    try {
      await chooseCategory(await getDatabase(), id, category);
      setFacts(await load());
      setIsChanging(false);
    } catch {
      // Nothing was saved. The choices stay open for another try.
    }
  };

  if (!facts) return null;
  return (
    <View className="gap-4">
      <Card title={`Category: ${CATEGORY_LABELS[facts.category]}`}>
        <Body testID="category-reason">{explain(facts)}</Body>
        <View className="flex-row flex-wrap gap-2">
          {isChanging ? (
            <>
              {CATEGORIES.map((category) => (
                <Chip
                  key={category}
                  isOnCard
                  label={CATEGORY_LABELS[category]}
                  selected={category === facts.category}
                  onPress={() => void choose(category)}
                />
              ))}
              {facts.isManual ? (
                <Chip
                  isOnCard
                  label="Automatic"
                  selected={false}
                  onPress={() => void choose(null)}
                />
              ) : null}
            </>
          ) : (
            <Chip
              isOnCard
              label="Change category"
              selected={false}
              onPress={() => setIsChanging(true)}
            />
          )}
        </View>
      </Card>
      {facts.items.length === 0 ? null : (
        <Card title="Found in this screenshot">
          {facts.items.map((item) => (
            <View key={`${item.kind} ${item.value}`} className="py-1">
              <Text className="text-sm text-muted dark:text-muted-dark">
                {KIND_LABELS[item.kind]}
              </Text>
              <Text selectable className="text-base text-ink dark:text-ink-dark">
                {item.label}
              </Text>
              <ItemActions item={item} screenshotId={id} />
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}
