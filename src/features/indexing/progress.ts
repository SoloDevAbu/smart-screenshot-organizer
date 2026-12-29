import { create } from 'zustand';

import { isShown, type Shown } from '@/db/screenshots';
import type { Reader } from '@/db/types';

interface IndexProgress {
  /** Screenshots whose text has not been read yet. */
  remaining: number;
  /** Goes up whenever new text was saved. Screens reload what they show when it changes. */
  revision: number;
}

export const useIndexProgress = create<IndexProgress>(() => ({ remaining: 0, revision: 0 }));

export async function publishProgress(db: Reader, shown: Shown = 'all'): Promise<void> {
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM screenshots WHERE status = 0 AND ${isShown(shown)}`,
    [],
  );
  useIndexProgress.setState((state) => ({
    remaining: row?.n ?? 0,
    revision: state.revision + 1,
  }));
}
