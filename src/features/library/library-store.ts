import { addListener } from 'expo-media-library';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { getLibraryState, listImported, listScreenshots as listOnPhone } from '@engine';
import { getDatabase } from '@/db/database';
import { syncImported } from '@/db/imported-sync';
import { syncLibrary } from '@/db/library-sync';
import { listScreenshots, type ScreenshotListItem, type Shown } from '@/db/screenshots';
import { getSetting, setSetting } from '@/db/settings';
import type { Database } from '@/db/types';
import { indexNewScreenshots } from '@/features/indexing/catch-up';
import { coalesce } from '@/lib/coalesce';
import { createLock } from '@/lib/lock';

import {
  canSeePhotos,
  choosePhotos,
  getPhotoAccess,
  requestPhotoAccess,
  type PhotoAccess,
} from './access';

const PAGE = 120;
const URI_PREFIX = Platform.OS === 'ios' ? 'ph://' : 'content://media/external/images/media/';
/** Setting: the state of the phone's photo library at the last complete sync. */
const LAST_STATE = 'library-state';

interface Library {
  /** `null` until it is known. */
  access: PhotoAccess | null;
  items: ScreenshotListItem[];
  /**
   * Goes up when the library itself has changed. Watch this and not `items` to load something again:
   * `items` also changes with every page while the person scrolls.
   */
  revision: number;
  /** False until the phone's photos were compared with the library for the first time. */
  isReady: boolean;
  hasFailed: boolean;
}

/** The screenshots in the library screen, newest first. */
export const useLibrary = create<Library>(() => ({
  access: null,
  items: [],
  revision: 0,
  isReady: false,
  hasFailed: false,
}));

/** What the library shows with the present access to photos. */
export const getShown = (): Shown =>
  canSeePhotos(useLibrary.getState().access) ? 'all' : 'imported';

/** Loads again as many as are shown now, so that the scroll position stays valid. */
export async function reloadLibrary(db: Database): Promise<void> {
  const limit = Math.max(PAGE, useLibrary.getState().items.length);
  const items = await listScreenshots(db, limit, undefined, getShown());
  useLibrary.setState(({ revision }) => ({ items, revision: revision + 1 }));
}

export const loadMore = coalesce(async () => {
  const last = useLibrary.getState().items.at(-1);
  if (!last) return;
  const next = await listScreenshots(await getDatabase(), PAGE, last, getShown());
  useLibrary.setState(({ items }) =>
    // A reload in between has changed what comes next. Scrolling asks again.
    next.length > 0 && items.at(-1) === last ? { items: [...items, ...next] } : {},
  );
});

/** Compares the phone's photos with the library, unless nothing changed since the last time. */
async function sync(db: Database, access: PhotoAccess): Promise<boolean> {
  const isEverythingShared = access === 'all';
  // After a problem, what is shown and queued can be older than what is stored.
  const { hasFailed } = useLibrary.getState();
  // Read before the photos, so that a change in between is noticed the next time. A changed
  // selection of photos does not change this value.
  const state = isEverythingShared ? await getLibraryState() : null;
  if (!hasFailed && state !== null && state === (await getSetting(db, LAST_STATE))) return false;
  const result = await syncLibrary(db, {
    ...(await listOnPhone()),
    uriPrefix: URI_PREFIX,
    isEverythingShared,
  });
  if (result.hasChanged || hasFailed) await reloadLibrary(db);
  await setSetting(db, LAST_STATE, state);
  return result.needsIndexing || hasFailed;
}

/** One new photo is reported several times within a moment. */
const CHANGE_PAUSE_MS = 1000;
let changeTimer: ReturnType<typeof setTimeout> | undefined;

/** Looks again soon. While the app is away it does nothing: coming back looks again anyway. */
function onPhotosChanged(): void {
  if (AppState.currentState === 'background') return;
  changeTimer ??= setTimeout(() => {
    changeTimer = undefined;
    void refreshLibrary();
  }, CHANGE_PAUSE_MS);
}

let isListening = false;

/**
 * For everything that changes both the files of shared-in images and their rows. Otherwise a list of
 * files from before a deletion could bring a deleted row back.
 */
export const withImported = createLock();

/** Takes over images from other apps. This works without access to photos. */
async function receiveImported(db: Database): Promise<void> {
  const { added, removed } = await withImported(async () => syncImported(db, await listImported()));
  if (added + removed > 0) await reloadLibrary(db);
  if (added > 0) indexNewScreenshots(db).catch(() => undefined);
}

/** Brings the library up to date with the phone. Cheap when nothing changed, so call it freely. */
export const refreshLibrary = coalesce(async () => {
  try {
    const access = await getPhotoAccess();
    const db = await getDatabase();
    const before = useLibrary.getState();
    // After a problem, what is shown can be older than what is stored.
    const isSameView =
      !before.hasFailed &&
      before.access !== null &&
      canSeePhotos(before.access) === canSeePhotos(access);
    // Together with the access, so that the screen never shows photos it may not see any more.
    const items =
      isSameView && before.items.length > 0
        ? before.items
        : await listScreenshots(db, PAGE, undefined, canSeePhotos(access) ? 'all' : 'imported');
    const isDifferent = !isSameView || items.length !== before.items.length;
    useLibrary.setState(({ revision }) => ({
      access,
      items,
      revision: isDifferent ? revision + 1 : revision,
    }));
    // A problem with these must not keep the photos away. It is reported at the end.
    const problem = await receiveImported(db).then(
      () => null,
      (error: unknown) => ({ error }),
    );
    if (!canSeePhotos(access)) {
      if (problem) throw problem.error;
      useLibrary.setState({ isReady: true, hasFailed: false });
      return;
    }
    if (!isListening) {
      isListening = true;
      addListener(onPhotosChanged);
    }
    const needsIndexing = await sync(db, access);
    useLibrary.setState({ isReady: true, hasFailed: problem !== null });
    // Without access, the photos were not in line. Not awaited: reading can take long. The next start continues after a problem.
    if (needsIndexing || (before.access !== null && !isSameView))
      indexNewScreenshots(db).catch(() => undefined);
  } catch {
    useLibrary.setState({ isReady: true, hasFailed: true });
  }
});

export async function askForAccess(): Promise<void> {
  await requestPhotoAccess().catch(() => undefined);
  await refreshLibrary();
}

export async function changeSelection(): Promise<void> {
  await choosePhotos().catch(() => undefined);
  await refreshLibrary();
}
