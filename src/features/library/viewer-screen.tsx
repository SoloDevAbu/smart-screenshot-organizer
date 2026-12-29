import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatDateTime } from '@/lib/format';

import { useScreenshot } from './use-screenshot';
import { ZoomableImage } from './zoomable-image';

export function ViewerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const row = useScreenshot(Number(id));
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <View className="flex-1 bg-black">
      <StatusBar style="light" />
      {row && !hasFailed ? (
        <ZoomableImage
          uri={row.uri}
          version={row.modified_at}
          image={{ width: row.width, height: row.height }}
          label={`Screenshot, ${formatDateTime(row.taken_at)}`}
          onFail={() => setHasFailed(true)}
        />
      ) : null}
      {row === null || hasFailed ? (
        <View className="flex-1 items-center justify-center p-5">
          <Text className="text-base text-white">This image cannot be shown right now.</Text>
        </View>
      ) : null}
      <Pressable
        testID="close-viewer"
        accessibilityRole="button"
        onPress={() => router.back()}
        style={{ top: insets.top + 8, right: insets.right + 12 }}
        className="absolute min-h-12 justify-center rounded-full bg-black/60 px-5 active:opacity-70"
      >
        <Text className="text-base font-semibold text-white">Close</Text>
      </Pressable>
    </View>
  );
}
