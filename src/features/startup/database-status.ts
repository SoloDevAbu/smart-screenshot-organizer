import { create } from 'zustand';

import { getDatabase } from '@/db/database';
import { DatabaseTooNewError } from '@/db/migrations';
import { catchUp, continueInBackground, startIndexing } from '@/features/indexing/catch-up';
import { refreshLibrary } from '@/features/library/library-store';

interface DatabaseStatus {
  status: 'opening' | 'ready' | 'failed' | 'too-new';
  start: () => Promise<void>;
  resume: () => Promise<void>;
  leave: () => Promise<void>;
}

/** Whether the library is usable. Nothing is shown before it is open and upgraded. */
export const useDatabaseStatus = create<DatabaseStatus>((set, get) => ({
  status: 'opening',
  start: async () => {
    try {
      const db = await getDatabase();
      set({ status: 'ready' });
      // Indexing problems must not block the library. Opening the app again retries.
      startIndexing(db).catch(() => undefined);
      void refreshLibrary();
    } catch (error) {
      set({ status: error instanceof DatabaseTooNewError ? 'too-new' : 'failed' });
    }
  },
  /** Picks up new screenshots, and what the background worker finished while the app was away. */
  resume: async () => {
    if (get().status !== 'ready') return;
    void refreshLibrary();
    await catchUp(await getDatabase()).catch(() => undefined);
  },
  /** Hands what is left to read over to the system. */
  leave: () => continueInBackground().catch(() => undefined),
}));
