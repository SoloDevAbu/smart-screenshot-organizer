import { drainResults, processPending, scheduleBackgroundWork } from '@engine';
import { saveIndexResults } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { organizePending } from '@/features/organize/organize';

/** Small enough that new results become searchable while a long queue is still running. */
const BATCH = 20;

let running: Promise<void> | null = null;

async function run(db: Database): Promise<void> {
  const save = async () => {
    await drainResults((results) => saveIndexResults(db, results));
    await organizePending(db);
  };
  await save();
  let finished = 0;
  do {
    try {
      finished = await processPending(BATCH);
    } finally {
      // Also after 0 or an error: the background worker takes turns and may have finished some.
      await save();
    }
  } while (finished > 0);
}

/**
 * Stores what the background worker finished, then does the rest of the queue now. Background work
 * is only a bonus on top of this, because the system may delay it or never run it.
 */
export function catchUp(db: Database): Promise<void> {
  running ??= run(db).finally(() => {
    running = null;
  });
  return running;
}

export async function startIndexing(db: Database): Promise<void> {
  await Promise.allSettled([scheduleBackgroundWork(), catchUp(db)]);
}
