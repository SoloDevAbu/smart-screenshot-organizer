import { AppState } from 'react-native';

import {
  cancelBackgroundWork,
  drainResults,
  hasQueuedWork,
  processPending,
  scheduleBackgroundWork,
  setQueue,
} from '@engine';
import { listPending, saveIndexResults, type Shown } from '@/db/screenshots';
import { getSetting, setSetting } from '@/db/settings';
import type { Database } from '@/db/types';
import { canSeePhotos, getPhotoAccess } from '@/features/library/access';
import { organizePending } from '@/features/organize/organize';
import { coalesce } from '@/lib/coalesce';

import { publishProgress } from './progress';

/** Small enough that new results become searchable while a long queue is still running. */
const BATCH = 20;

/** Waits before reading goes on by itself after a problem or a hot phone, in milliseconds. */
const RETRY_AFTER = [5_000, 15_000, 60_000, 120_000];

/** Setting: when images that were only in iCloud were last tried again. */
const LAST_CLOUD_TRY = 'cloud-try';
const DAY = 24 * 60 * 60 * 1000;

const isInBackground = () => AppState.currentState === 'background';

/** Without access to photos, trying to read them would only mark them as unreadable. */
const getReadable = async (): Promise<Shown> =>
  canSeePhotos(await getPhotoAccess()) ? 'all' : 'imported';

/** One at a time: two at once would both remove the same page of results. */
const save = coalesce(async (db: Database): Promise<void> => {
  const saved = await drainResults((results) => saveIndexResults(db, results));
  const sorted = await organizePending(db);
  if (saved > 0 || sorted > 0) await publishProgress(db, await getReadable());
});

/** Queues every screenshot that has not been read, the newest first. Resolves with how many. */
async function fillQueue(db: Database): Promise<number> {
  const shown = await getReadable();
  const items = await listPending(db, shown);
  if (items.length > 0) {
    await setQueue(items);
    await publishProgress(db, shown);
  }
  return items.length;
}

async function processQueue(db: Database): Promise<void> {
  let finished = 0;
  do {
    try {
      finished = await processPending(BATCH);
    } finally {
      // Also after 0 or an error: the background worker takes turns and may have finished some.
      await save(db);
    }
    // The system goes on instead. It waits while the battery is low.
  } while (finished > 0 && !isInBackground());
}

/** Whether the system may have work of this app waiting. Nobody knows right after a start. */
let isScheduled = true;

/**
 * Lets the system go on with reading while the app is away. Without anything left to read, it never
 * wakes the app.
 */
export async function continueInBackground(): Promise<void> {
  if (!(await hasQueuedWork())) return;
  isScheduled = true;
  await scheduleBackgroundWork();
}

async function stopBackgroundWork(): Promise<void> {
  if (!isScheduled) return;
  isScheduled = false;
  await cancelBackgroundWork();
}

let retry: ReturnType<typeof setTimeout> | undefined;

const work = coalesce(async (db: Database, tries: number): Promise<void> => {
  clearTimeout(retry);
  let isUnfinished = true;
  try {
    await save(db);
    // The queue can still hold photos from before the access was taken away.
    if ((await getReadable()) === 'imported') await setQueue(await listPending(db, 'imported'));
    await processQueue(db);
    // The database decides what is left. This also repairs a queue that a crash left incomplete. An
    // unfinished queue means that the phone is too hot to go on.
    if (!(await hasQueuedWork()) && (await fillQueue(db)) > 0) await processQueue(db);
    isUnfinished = await hasQueuedWork();
  } catch (error) {
    // Stays in the phone's own log. Without it, nobody could tell why reading stopped.
    // eslint-disable-next-line no-console
    console.error(
      'Reading screenshots stopped:',
      error instanceof Error ? error.message : 'unknown',
    );
    throw error;
  } finally {
    const pause = RETRY_AFTER[tries];
    // Otherwise the rest would wait until the person leaves the app and comes back.
    if (!isUnfinished) {
      await stopBackgroundWork().catch(() => undefined);
    } else if (isInBackground()) {
      await continueInBackground().catch(() => undefined);
    } else if (pause !== undefined) {
      retry = setTimeout(() => void work(db, tries + 1).catch(() => undefined), pause);
    }
  }
});

/**
 * Stores what the background worker finished, then does the rest of the queue now. Background work
 * is only a bonus on top of this, because the system may delay it or never run it.
 */
export const catchUp = (db: Database): Promise<void> => work(db, 0);

/** Puts new screenshots at the front of the queue and starts reading them. */
export async function indexNewScreenshots(db: Database): Promise<void> {
  await save(db);
  await fillQueue(db);
  await catchUp(db);
}

/**
 * iOS may have the images back that were only in iCloud. There can be thousands of them, so they are
 * not tried again at every start.
 */
async function retryFromCloud(db: Database): Promise<void> {
  const now = Date.now();
  const last = Number((await getSetting(db, LAST_CLOUD_TRY)) ?? 0);
  // A time that is still to come means that the clock was wrong.
  if (last <= now && now - last < DAY) return;
  const { changes } = await db.write((tx) =>
    tx.runAsync('UPDATE screenshots SET status = 0 WHERE status = 3', []),
  );
  if (changes > 0) await setSetting(db, LAST_CLOUD_TRY, String(now));
}

export async function startIndexing(db: Database): Promise<void> {
  await retryFromCloud(db);
  await publishProgress(db, await getReadable());
  await catchUp(db).catch(() => undefined);
}
