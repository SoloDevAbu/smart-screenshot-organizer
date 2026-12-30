import { useEffect, useState } from 'react';
import { create } from 'zustand';

import { getDatabase } from '@/db/database';
import type { Reader } from '@/db/types';
import { useLibrary } from '@/features/library/library-store';

const useRevision = create(() => ({ revision: 0 }));

/** Call it after every change to collections and tags, so that open screens show it. */
export const announceChange = () =>
  useRevision.setState((state) => ({ revision: state.revision + 1 }));

/** For screens that keep their data in a store of their own. */
export const subscribeToChanges = (listener: () => void) => useRevision.subscribe(listener);

/** A value that is different whenever collections, tags or the library have changed. */
export function useChanges() {
  const revision = useRevision((state) => state.revision);
  const library = useLibrary((state) => state.revision);
  return { revision, library };
}

/**
 * The answer to a database query, kept up to date. `undefined` until the first answer. `load` has to
 * stay the same function between renders.
 */
export function useLive<T>(load: (db: Reader) => Promise<T>): T | undefined {
  const { revision, library } = useChanges();
  const [answer, setAnswer] = useState<T>();
  useEffect(() => {
    let isCurrent = true;
    getDatabase()
      .then(load)
      .then((loaded) => {
        if (isCurrent) setAnswer(loaded);
      })
      // What was shown before is more useful than nothing.
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [load, revision, library]);
  return answer;
}
