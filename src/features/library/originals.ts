import { Asset } from 'expo-media-library';
import { Alert, Platform } from 'react-native';

import { deleteImported, findExisting, getImportedFile, listImported } from '@engine';
import { removeScreenshots } from '@/db/remove-screenshots';
import type { Original } from '@/db/screenshots';
import type { Database } from '@/db/types';

import { reloadLibrary, withImported } from './library-store';

/** Android refuses longer lists. */
const MOST_PER_QUESTION = 2000;

type Photo<T = Original> = T & { asset_id: string };
/** The others were shared in from another app, and are files of this app. */
const isPhoto = <T extends Original>(row: T): row is Photo<T> => row.asset_id !== null;

/** Those of `rows` whose image still exists. */
export async function findLeft<T extends Original>(rows: readonly T[]): Promise<T[]> {
  const photos = rows.filter(isPhoto).map((row) => row.asset_id);
  const left = new Set(photos.length > 0 ? await findExisting(photos) : []);
  if (photos.length < rows.length) {
    for (const [uri] of JSON.parse(await listImported()) as [string][]) left.add(uri);
  }
  return rows.filter((row) => left.has(row.asset_id ?? row.uri));
}

/** The name of the file, as other apps show it. */
export async function getFilename(row: Original): Promise<string> {
  if (isPhoto(row)) return new Asset(row.uri).getFilename();
  return row.uri.split('/').at(-1) ?? 'Shared image';
}

/** Before version 11, Android lets apps delete photos without a question. */
const systemAsks = () => Platform.OS !== 'android' || Number(Platform.Version) >= 30;

function confirmDelete(count: number, hasImported: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      count === 1 ? 'Delete this screenshot?' : `Delete ${count.toLocaleString('en')} screenshots?`,
      hasImported
        ? 'Images that you shared from other apps cannot be brought back.'
        : 'They are deleted from your phone. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/**
 * Deletes screenshots from the phone and from the app. The system asks the person once for the whole
 * list, or once for every 2,000. Resolves with false when they decline. Only what they agreed to
 * before that is gone then.
 *
 * Where the system does not ask, the app does, unless the person has agreed already (`isConfirmed`).
 * It never asks about images that were shared in, because they are not in the photo library.
 *
 * The photo library decides what counts as deleted, not the answer of the system: older Android
 * versions do not report files that could not be deleted.
 */
export async function deleteScreenshots(
  db: Database,
  rows: readonly Original[],
  { isConfirmed = false } = {},
): Promise<boolean> {
  if (rows.length === 0) return true;
  const photos = rows.filter(isPhoto);
  const imported = rows.filter((row) => !isPhoto(row));
  if (
    !isConfirmed &&
    (imported.length > 0 || !systemAsks()) &&
    !(await confirmDelete(rows.length, imported.length > 0))
  )
    return false;
  for (let start = 0; start < photos.length; start += MOST_PER_QUESTION) {
    if (!(await deletePart(db, photos.slice(start, start + MOST_PER_QUESTION)))) return false;
  }
  // Last, because nothing brings them back if the person declines the system's question.
  if (imported.length > 0) {
    await withImported(async () => {
      await deleteImported(imported.map((row) => row.uri));
      await forget(db, imported);
    });
  }
  return true;
}

/** Removes everything the app knows about images that are gone. */
async function forget(db: Database, rows: readonly Original[]): Promise<void> {
  await db.write((tx) =>
    removeScreenshots(tx, 'id IN (SELECT value FROM json_each(?))', [
      JSON.stringify(rows.map((row) => row.id)),
    ]),
  );
  await reloadLibrary(db);
}

async function deletePart(db: Database, rows: readonly Photo[]): Promise<boolean> {
  let problem: unknown = null;
  try {
    await Asset.delete(rows.map((row) => new Asset(row.uri)));
  } catch (error) {
    problem = error;
  }
  const left = new Set(await findExisting(rows.map((row) => row.asset_id)));
  const deleted = rows.filter((row) => !left.has(row.asset_id));
  if (deleted.length > 0) {
    await forget(db, deleted);
  }
  if (left.size === 0) return true;
  if (deleted.length === 0 && problem !== null && isRefusal(problem)) return false;
  throw problem ?? new Error('Some screenshots could not be deleted.');
}

function isRefusal(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  // iOS: PHPhotosError.userCancelled. Android: the answer of its own delete dialog.
  return Platform.OS === 'ios' ? text.includes('3072') : /did not grant|didn't grant/i.test(text);
}

/**
 * An address with the original file, for reading. `content://` on Android and `file://` on iOS.
 * Throws when the image is only in iCloud, because the app never starts a download by itself.
 */
export async function getOriginalUri(row: Original): Promise<string> {
  if (!isPhoto(row)) return getImportedFile(row.uri);
  if (Platform.OS !== 'ios') return row.uri;
  const asset = new Asset(row.uri);
  if (await asset.getIsInCloud()) throw new Error('This screenshot is only in iCloud.');
  return asset.getUri();
}
