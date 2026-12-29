import { Asset } from 'expo-media-library';

import { findExisting } from '@engine';
import { getScreenshot } from '@/db/screenshots';
import { ScreenshotStatus, type Database, type ScreenshotRow } from '@/db/types';
import { reloadLibrary } from '@/features/library/library-store';
import { deleteScreenshots, getOriginalUri } from '@/features/library/originals';
import { addToVault, getVaultStatus, lockVault, undoAdd, unlockVault, VaultError } from '@vault';

import { errorCode } from './vault-store';

export type MoveResult =
  | 'moved'
  /** The person closed the lock prompt or kept the original. Nothing has changed. */
  | 'cancelled'
  /** The vault needs its own screen first: to set it up, save its code or enter that code. */
  | 'not-ready';

type Original = Pick<ScreenshotRow, 'id' | 'asset_id' | 'uri' | 'taken_at'>;

const UNSURE =
  'The vault has a copy, but this screenshot may not be completely removed. Please check your library.';

/** Finishes the move if the photo is gone. Resolves with false if it is still there. */
async function forgetIfGone(db: Database, { id, asset_id }: Original): Promise<boolean> {
  if (asset_id === null || (await findExisting([asset_id])).includes(asset_id)) return false;
  await db.write((tx) => tx.runAsync('DELETE FROM screenshots WHERE id = ?', [id]));
  await reloadLibrary(db).catch(() => undefined);
  return true;
}

/**
 * Encrypts a screenshot into the vault, then deletes the original and everything the app knew about
 * it. The copy is checked before the original goes, and is taken back if the original stays.
 */
export async function moveToVault(db: Database, row: Original): Promise<MoveResult> {
  const { exists, isOpen, isCodeSeen, canAuthenticate } = await getVaultStatus();
  if (!exists || !isCodeSeen || !canAuthenticate) return 'not-ready';
  let copy: string;
  try {
    if (!isOpen) await unlockVault('Move this screenshot to your private vault');
    const name = await new Asset(row.uri).getFilename();
    copy = await addToVault(await getOriginalUri(row), name, row.taken_at);
  } catch (error) {
    const code = errorCode(error);
    if (code === VaultError.KeyLost) return 'not-ready';
    if (code === VaultError.Cancelled) return 'cancelled';
    throw error;
  } finally {
    await lockVault();
  }

  // The photo may have changed since the screen showed it, and is then being read again. That text
  // would arrive after the move, and stay on the phone unencrypted.
  if ((await getScreenshot(db, row.id))?.status === ScreenshotStatus.Pending) {
    await undoAdd([copy]);
    throw new Error('This screenshot is still being read. Please try again in a moment.');
  }
  try {
    return await removeOriginal(db, row, copy);
  } finally {
    // Its text is out of the database, but older versions of those pages may still be in the log. If
    // this fails, the next start of the app does it.
    await db.emptyLog().catch(() => undefined);
  }
}

async function removeOriginal(db: Database, row: Original, copy: string): Promise<MoveResult> {
  let isMoved: boolean;
  try {
    isMoved = await deleteScreenshots(db, [row], { isConfirmed: true });
  } catch (error) {
    // Without an answer the copy stays: two copies are better than none.
    isMoved = await forgetIfGone(db, row).catch(() => {
      throw new Error(UNSURE);
    });
    if (!isMoved) {
      await undoAdd([copy]);
      throw error;
    }
  }
  if (isMoved) return 'moved';
  await undoAdd([copy]);
  return 'cancelled';
}
