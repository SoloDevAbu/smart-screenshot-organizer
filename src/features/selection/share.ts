import { Alert } from 'react-native';

import { exportImages, shareImages, type HandedOver } from '@engine';
import { listOriginals } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { refreshLibrary } from '@/features/library/library-store';

/** Other apps rarely take more, and Android refuses very long lists. */
const MOST_AT_ONCE = 500;

const images = (count: number) =>
  `${count.toLocaleString('en')} ${count === 1 ? 'image' : 'images'}`;

function reportSkipped({ skipped }: HandedOver): void {
  if (skipped === 0) return;
  Alert.alert(
    `${images(skipped)} left out`,
    'They cannot be read right now. They may be only in iCloud: open them in Photos first.',
  );
}

/** Resolves with false when there is a reason to keep the selection. */
export async function shareScreenshots(db: Database, ids: readonly number[]): Promise<boolean> {
  if (ids.length > MOST_AT_ONCE) {
    Alert.alert(
      `Please select at most ${MOST_AT_ONCE} to share`,
      'Export has no limit. It copies the images into a folder that you choose.',
    );
    return false;
  }
  const result = await shareImages((await listOriginals(db, ids)).map((row) => row.uri));
  reportSkipped(result);
  // This app is in the list too. On the iPhone it stays in front, so nothing else would notice.
  void refreshLibrary();
  return result.count > 0;
}

/** Copies images into a folder that the person chooses. */
export async function exportScreenshots(db: Database, ids: readonly number[]): Promise<boolean> {
  const result = await exportImages((await listOriginals(db, ids)).map((row) => row.uri));
  if (result.count > 0 && result.skipped === 0) Alert.alert(`${images(result.count)} exported`);
  reportSkipped(result);
  return result.count > 0;
}
