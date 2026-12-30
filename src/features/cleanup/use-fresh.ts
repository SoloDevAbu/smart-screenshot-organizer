import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/database';
import type { Database } from '@/db/types';
import { useIndexProgress } from '@/features/indexing/progress';
import { useLibrary } from '@/features/library/library-store';

interface Fresh<T> {
  /** Null until it was loaded for the first time. */
  value: T | null;
  hasFailed: boolean;
  reload: () => Promise<void>;
}

/**
 * Loads something about the whole library while the screen is in front, and again after the library
 * changed. While text is being read, that would be every few seconds, so it waits until the end.
 */
export function useFresh<T>(load: (db: Database) => Promise<T>): Fresh<T> {
  const library = useLibrary((state) => state.revision);
  const isReading = useIndexProgress((state) => state.remaining > 0);
  const [value, setValue] = useState<T | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    latest.current += 1;
    const run = latest.current;
    try {
      const loaded = await load(await getDatabase());
      if (run !== latest.current) return;
      // The same object as long as nothing is different. Screens tie a selection to it, which must
      // not be lost when the person only opened a screenshot and came back.
      setValue((shown) => (JSON.stringify(shown) === JSON.stringify(loaded) ? shown : loaded));
      setHasFailed(false);
    } catch {
      if (run === latest.current) setHasFailed(true);
    }
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      return () => {
        latest.current += 1;
      };
      // Not used inside: a change of these means that the library is different now.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reload, library, isReading]),
  );

  return { value, hasFailed, reload };
}
