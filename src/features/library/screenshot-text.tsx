import { setStringAsync } from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { Body, Button, Card } from '@/components/ui';
import { ScreenshotStatus, type ScreenshotRow } from '@/db/types';

/** Long enough to be read out by a screen reader. */
const COPIED_MS = 5000;

const WITHOUT_TEXT: Record<ScreenshotStatus, string> = {
  [ScreenshotStatus.Pending]: 'Not read yet. The app is working through your screenshots.',
  [ScreenshotStatus.Indexed]: 'No text was found in this screenshot.',
  [ScreenshotStatus.Failed]: 'This image could not be read.',
  [ScreenshotStatus.OnlyInCloud]:
    'This screenshot is only in iCloud. Its text is read once iOS has put it back on this phone.',
};

/** The recognized text, with a button to copy all of it. Parts can be selected by hand. */
export function ScreenshotText({ row }: { row: ScreenshotRow }) {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  const copy = async () => {
    await setStringAsync(row.text);
    setIsCopied(true);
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
            label={isCopied ? 'Copied' : 'Copy text'}
            onPress={() => void copy()}
          />
        </>
      )}
    </Card>
  );
}
