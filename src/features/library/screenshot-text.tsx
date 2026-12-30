import { setStringAsync } from 'expo-clipboard';
import { useState } from 'react';
import { Text } from 'react-native';

import { announce, Body, Button, Card } from '@/components/ui';
import { ScreenshotStatus, type ScreenshotRow } from '@/db/types';

const WITHOUT_TEXT: Record<ScreenshotStatus, string> = {
  [ScreenshotStatus.Pending]: 'Not read yet. The app is working through your screenshots.',
  [ScreenshotStatus.Indexed]: 'No text was found in this screenshot.',
  [ScreenshotStatus.Failed]: 'This image could not be read.',
  [ScreenshotStatus.OnlyInCloud]:
    'iOS does not hand over this screenshot yet, usually because it is only in iCloud. The app tries again when it starts, at most once a day.',
};

/** The recognized text, with a button to copy all of it. Parts can be selected by hand. */
export function ScreenshotText({ row }: { row: ScreenshotRow }) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async () => {
    await setStringAsync(row.text);
    setCopied(row.text);
    announce('Copied');
  };
  return (
    <Card title="Text">
      {row.text === '' ? (
        <Body>{WITHOUT_TEXT[row.status]}</Body>
      ) : (
        <>
          <Text
            testID="screenshot-text"
            selectable
            className="text-base leading-6 text-ink dark:text-ink-dark"
          >
            {row.text}
          </Text>
          <Button
            testID="copy-text"
            label={copied === row.text ? 'Copied' : 'Copy text'}
            onPress={() => void copy()}
          />
        </>
      )}
    </Card>
  );
}
