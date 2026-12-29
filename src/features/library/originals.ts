import { Asset } from 'expo-media-library';
import { Platform } from 'react-native';

import { findExisting } from '@engine';
import type { Original } from '@/db/screenshots';
import type { Database } from '@/db/types';

import { reloadLibrary } from './library-store';

/** Android refuses longer lists. */
const MOST_PER_QUESTION = 2000;

function assetIdOf(row: Original): string {
  if (row.asset_id === null) throw new Error('This image is not in the photo library.');
  return row.asset_id;
}

/**
 * Deletes screenshots from the phone and from the app. The system asks the person once for the whole
 * list, or once for every 2,000. Resolves with false when they decline. Only what they agreed to
 * before that is gone then.
 *
 * The photo library decides what counts as deleted, not the answer of the system: older Android
 * versions do not report files that could not be deleted.
 */
export async function deleteScreenshots(db: Database, rows: readonly Original[]): Promise<boolean> {
  for (let start = 0; start < rows.length; start += MOST_PER_QUESTION) {
    if (!(await deletePart(db, rows.slice(start, start + MOST_PER_QUESTION)))) return false;
  }
  return true;
}

async function deletePart(db: Database, rows: readonly Original[]): Promise<boolean> {
  const assetIds = rows.map(assetIdOf);
  let problem: unknown = null;
  try {
    await Asset.delete(rows.map((row) => new Asset(row.uri)));
  } catch (error) {
    problem = error;
  }
  const left = new Set(await findExisting(assetIds));
  const deleted = rows.filter((row) => !left.has(assetIdOf(row))).map((row) => row.id);
  if (deleted.length > 0) {
    await db.write((tx) =>
      tx.runAsync('DELETE FROM screenshots WHERE id IN (SELECT value FROM json_each(?))', [
        JSON.stringify(deleted),
      ]),
    );
    await reloadLibrary(db);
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
  if (Platform.OS !== 'ios' || row.asset_id === null) return row.uri;
  const asset = new Asset(row.uri);
  if (await asset.getIsInCloud()) throw new Error('This screenshot is only in iCloud.');
  return asset.getUri();
}
