import { drainResults, processPending, scheduleBackgroundWork } from '@engine';
import { saveIndexResults } from '@/db/screenshots';
import type { Database } from '@/db/types';

/** Small enough that new results become searchable while a long queue is still running. */
const BATCH = 20;

let running: Promise<void> | null = null;

async function run(db: Database): Promise<void> {
  const save = () => drainResults((results) => saveIndexResults(db, results));
  await save();
  while ((await processPending(BATCH)) > 0) await save();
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
