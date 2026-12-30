import { useEffect, useState } from 'react';

import { getDatabase } from '@/db/database';
import { getScreenshot } from '@/db/screenshots';
import type { ScreenshotRow } from '@/db/types';
import { useIndexProgress } from '@/features/indexing/progress';

import { useLibrary } from './library-store';

/**
 * One screenshot, kept up to date while its text is being read or the photo changes. `undefined`
 * while loading, `null` when it does not exist any more.
 */
export function useScreenshot(id: number): ScreenshotRow | null | undefined {
  const revision = useIndexProgress((state) => state.revision);
  const library = useLibrary((state) => state.revision);
  const [row, setRow] = useState<ScreenshotRow | null>();

  useEffect(() => {
    let isCurrent = true;
    getDatabase()
      .then((db) => getScreenshot(db, id))
      .catch(() => null)
      .then((found) => {
        if (isCurrent) setRow(found?.is_available ? found : null);
      });
    return () => {
      isCurrent = false;
    };
  }, [id, revision, library]);

  return row;
}
