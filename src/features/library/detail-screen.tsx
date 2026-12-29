import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NativeImage } from '@engine';
import { Body, Card } from '@/components/ui';
import { ScreenshotStatus, type ScreenshotRow } from '@/db/types';
import { FilingCard } from '@/features/collections/filing-card';
import { ScreenshotDetails } from '@/features/organize/screenshot-details';
import { RemindersCard } from '@/features/reminders/reminders-card';
import { MoveToVaultCard } from '@/features/vault/move-to-vault-card';
import { formatBytes, formatDateTime, formatDay } from '@/lib/format';

import { ScreenshotText } from './screenshot-text';
import { useScreenshot } from './use-screenshot';

/** One screen of a phone: 10 MB in memory. The full-screen view shows more. */
const PREVIEW_PIXELS = 2_600_000;

function Preview({ row }: { row: ScreenshotRow }) {
  const router = useRouter();
  const window = useWindowDimensions();
  const [isShown, setIsShown] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed) return <Body>This image cannot be shown right now.</Body>;

  const ratio = row.width > 0 && row.height > 0 ? row.height / row.width : 2;
  const height = Math.min(window.height * 0.55, (window.width - 40) * ratio);
  return (
    <Pressable
      testID="screenshot-preview"
      accessibilityRole="imagebutton"
      accessibilityLabel={isShown ? 'Screenshot. Opens in full screen' : 'Loading screenshot'}
      onPress={() => router.push({ pathname: '/viewer/[id]', params: { id: row.id } })}
      style={{ height }}
    >
      {isShown ? null : <ActivityIndicator className="absolute inset-0" />}
      <NativeImage
        uri={row.uri}
        version={row.modified_at}
        maxPixels={PREVIEW_PIXELS}
        onShow={() => setIsShown(true)}
        onFail={() => setHasFailed(true)}
        style={{ flex: 1 }}
      />
    </Pressable>
  );
}

function Details({ row }: { row: ScreenshotRow }) {
  const size = row.width > 0 && row.height > 0 ? `${row.width} × ${row.height} pixels` : null;
  const bytes = row.byte_size > 0 ? formatBytes(row.byte_size) : null;
  return (
    <Card title="Details">
      <Body>{formatDateTime(row.taken_at)}</Body>
      <Body>{[size, bytes].filter(Boolean).join(', ')}</Body>
    </Card>
  );
}

export function DetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const row = useScreenshot(Number(id));
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  return (
    <View className="flex-1 bg-surface dark:bg-surface-dark">
      <Stack.Screen options={{ title: row ? formatDay(row.taken_at) : '' }} />
      {row === null ? (
        <View className="p-5">
          <Card title="Not available">
            <Body>This screenshot was deleted, or the app can no longer see it.</Body>
          </Card>
        </View>
      ) : null}
      {row ? (
        <ScrollView
          contentContainerClassName="gap-4 px-5 pt-4"
          contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        >
          <Preview key={row.uri} row={row} />
          {row.status === ScreenshotStatus.Indexed ? (
            <ScreenshotDetails key={row.modified_at} id={row.id} />
          ) : null}
          <FilingCard row={row} />
          {/* Other features add their action buttons and cards here. */}
          <RemindersCard screenshotId={row.id} />
          <ScreenshotText row={row} />
          <Details row={row} />
          <MoveToVaultCard
            row={row}
            onMoved={() => {
              if (navigation.isFocused()) router.back();
            }}
          />
        </ScrollView>
      ) : null}
    </View>
  );
}
