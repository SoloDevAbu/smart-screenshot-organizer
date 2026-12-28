import { create } from 'zustand';

import { getDatabase } from '@/db/database';
import { DatabaseTooNewError } from '@/db/migrations';
import { startIndexing } from '@/features/indexing/catch-up';

interface DatabaseStatus {
  status: 'opening' | 'ready' | 'failed' | 'too-new';
  start: () => Promise<void>;
}

/** Whether the library is usable. Nothing is shown before it is open and upgraded. */
export const useDatabaseStatus = create<DatabaseStatus>((set) => ({
  status: 'opening',
  start: async () => {
    try {
      const db = await getDatabase();
      set({ status: 'ready' });
      // Indexing problems must not block the library. The next start tries again.
      startIndexing(db).catch(() => undefined);
    } catch (error) {
      set({ status: error instanceof DatabaseTooNewError ? 'too-new' : 'failed' });
    }
  },
}));
