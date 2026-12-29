import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LinkButton } from '@/components/link-button';
import { Body } from '@/components/ui';
import { VaultImage } from '@vault';

import { confirmDelete, confirmMoveOut } from './vault-actions';
import { describeItem } from './vault-grid';
import { useVault } from './vault-store';
import { Bar, VaultErrorText } from './vault-ui';

const ZOOM = 2.5;

export function VaultViewer({ id }: { id: string }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const item = useVault((state) => state.items.find((candidate) => candidate.id === id));
  const isBusy = useVault((state) => state.isBusy);
  const [isZoomed, setZoomed] = useState(false);
  const [hasFailed, setFailed] = useState(false);

  // Gone after a delete or move, or the address was never valid.
  const isGone = item === undefined;
  useEffect(() => {
    if (isGone) router.dismissTo('/vault');
  }, [isGone]);

  if (item === undefined) return null;
  const isDamaged = item.isDamaged || hasFailed;
  const shownWidth = isZoomed ? width * ZOOM : width;

  return (
    <View
      className="flex-1 bg-surface dark:bg-surface-dark"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <View className="px-5">
        <LinkButton label="Back" onPress={() => router.back()} />
        <VaultErrorText />
      </View>
      {isDamaged ? (
        <View className="flex-1 justify-center px-5">
          <Body>This file is damaged and cannot be shown. A backup may still have it.</Body>
        </View>
      ) : (
        <ScrollView className="flex-1">
          <ScrollView horizontal>
            <Pressable
              testID="vault-picture"
              accessibilityRole="imagebutton"
              accessibilityLabel={describeItem(item)}
              accessibilityHint={isZoomed ? 'Zooms out' : 'Zooms in'}
              onPress={() => setZoomed(!isZoomed)}
            >
              <VaultImage
                itemId={id}
                isFull
                onFail={() => setFailed(true)}
                style={{ width: shownWidth, height: (shownWidth * item.height) / item.width }}
              />
            </Pressable>
          </ScrollView>
        </ScrollView>
      )}
      <View className="px-5">
        <Bar>
          <LinkButton
            label="Move out of vault"
            disabled={isBusy || isDamaged}
            onPress={() => confirmMoveOut([id])}
          />
          <LinkButton
            label="Delete"
            isDanger
            disabled={isBusy}
            onPress={() => confirmDelete([id])}
          />
        </Bar>
      </View>
    </View>
  );
}
