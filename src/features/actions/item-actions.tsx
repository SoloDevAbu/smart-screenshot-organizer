import { useState } from 'react';
import { View } from 'react-native';

import { Chip } from '@/components/chip';
import { announce, LiveText } from '@/components/ui';
import type { DetectedItem } from '@/features/detection/detect';

import { actionsFor, explainFailure, type Action } from './actions';

/** The buttons under something that was found in a screenshot. */
export function ItemActions({ item, screenshotId }: { item: DetectedItem; screenshotId: number }) {
  const [isCopied, setIsCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: Action) => {
    setError(null);
    try {
      await action.run();
      setIsCopied(action.label === 'Copy');
      if (action.label === 'Copy') announce('Copied');
    } catch (problem) {
      setError(explainFailure(problem));
    }
  };
  return (
    <View className="gap-1 pt-1">
      <View className="flex-row flex-wrap gap-2">
        {actionsFor(item, screenshotId).map((action) => {
          const label = action.label === 'Copy' && isCopied ? 'Copied' : action.label;
          return (
            <Chip
              key={action.label}
              isOnCard
              label={label}
              accessibilityLabel={`${label}: ${item.label}`}
              selected={false}
              onPress={() => void run(action)}
            />
          );
        })}
      </View>
      {error === null ? null : <LiveText isError>{error}</LiveText>}
    </View>
  );
}
