import { LIST_COLUMNS, type ScreenshotListItem } from '@/db/screenshots';
import type { Database, Reader } from '@/db/types';
import { refreshLibrary, useLibrary } from '@/features/library/library-store';
import { deleteScreenshots } from '@/features/library/originals';

import { findDuplicates } from './duplicates';
import { candidates, IS_IN_USE, isFlat, type Section } from './sections';

export interface ReviewItem extends ScreenshotListItem {
  /** In a collection, tagged, a favorite, or with an open reminder. */
  is_in_use: 0 | 1;
  /** The person chose to keep it when it was suggested before. */
  is_kept: 0 | 1;
}

const isWanted = (item: ReviewItem) => item.is_in_use === 1 || item.is_kept === 1;

export interface ReviewGroup {
  key: string;
  /** In a group of duplicates, the one that is best to keep is the first. */
  items: ReviewItem[];
}

export interface Review {
  section: Section;
  /** One group per set of duplicates, or a single one for the other sections. */
  groups: ReviewGroup[];
  /** Selected before the person does anything: only extra files that are proven to be exact copies. */
  preselected: ReadonlySet<number>;
  /** How many screenshots the section has. Can be more than in `groups`. */
  total: number;
}

/**
 * At most this many screenshots at once. Keeps memory low, and makes one question of the phone
 * about deleting them possible to judge. The rest follows after these are gone.
 */
export const REVIEW_LIMIT = 500;

/**
 * The one to keep comes first: something wanted, then the sharpest, then one in the photo library,
 * because images shared in from other apps go away with this app. Then the original.
 */
function byWorth(a: ReviewItem, b: ReviewItem): number {
  return (
    Number(isWanted(b)) - Number(isWanted(a)) ||
    b.is_in_use - a.is_in_use ||
    b.width * b.height - a.width * a.height ||
    Number(a.asset_id === null) - Number(b.asset_id === null) ||
    a.taken_at - b.taken_at ||
    a.id - b.id
  );
}

/** Sets of duplicates that were not kept on purpose. The set that frees the most comes first. */
export async function loadGroups(
  db: Reader,
  section: 'copies' | 'similar',
): Promise<ReviewGroup[]> {
  const groups = (await findDuplicates(db))[section];
  if (groups.length === 0) return [];
  const rows = await db.getAllAsync<ReviewItem>(
    `SELECT ${LIST_COLUMNS}, ${IS_IN_USE} AS is_in_use, EXISTS (
       SELECT 1 FROM cleanup_dismissals d WHERE d.screenshot_id = s.id AND d.reason = ?) AS is_kept
     FROM screenshots s
     WHERE s.is_available = 1 AND s.id IN (SELECT value FROM json_each(?))`,
    [section, JSON.stringify(groups.flat())],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return groups
    .map((ids) => ids.flatMap((id) => byId.get(id) ?? []).sort(byWorth))
    .filter((items) => items.length > 1 && items.some((item) => item.is_kept === 0))
    .map((items) => ({ key: String(items[0]?.id), items }))
    .sort((a, b) => sum(extrasOf(b)) - sum(extrasOf(a)));
}

/** Everything in a set of duplicates that could go. */
export const extrasOf = (group: ReviewGroup): ReviewItem[] =>
  group.items.slice(1).filter((item) => !isWanted(item));

export const sum = (items: readonly { byte_size: number }[]): number =>
  items.reduce((bytes, item) => bytes + item.byte_size, 0);

export async function loadReview(db: Reader, section: Section, now: number): Promise<Review> {
  if (isFlat(section)) {
    const { where, params, order } = candidates(section, now);
    const [items, row] = await Promise.all([
      db.getAllAsync<ReviewItem>(
        `SELECT ${LIST_COLUMNS}, 0 AS is_in_use, 0 AS is_kept FROM screenshots s WHERE ${where}
         ORDER BY ${order} LIMIT ${REVIEW_LIMIT}`,
        params,
      ),
      db.getFirstAsync<{ n: number }>(
        `SELECT count(*) AS n FROM screenshots s WHERE ${where}`,
        params,
      ),
    ]);
    const groups = items.length > 0 ? [{ key: section, items }] : [];
    return { section, groups, preselected: new Set(), total: row?.n ?? 0 };
  }
  const all = await loadGroups(db, section);
  const groups: ReviewGroup[] = [];
  let shown = 0;
  for (const group of all) {
    if (shown >= REVIEW_LIMIT) break;
    // A very large set is cut too. What is left of it comes up again afterwards.
    groups.push({ ...group, items: group.items.slice(0, Math.max(2, REVIEW_LIMIT - shown)) });
    shown += group.items.length;
  }
  return {
    section,
    groups,
    preselected: new Set(
      section === 'copies' ? groups.flatMap(extrasOf).map((item) => item.id) : [],
    ),
    total: all.reduce((count, group) => count + group.items.length, 0),
  };
}

export class LibraryChangedError extends Error {
  constructor() {
    super('Your library has changed. Please look at the list again.');
    this.name = 'LibraryChangedError';
  }
}

export class LibraryUncheckedError extends Error {
  constructor() {
    super('Your photo library could not be checked, so nothing was deleted. Please try again.');
    this.name = 'LibraryUncheckedError';
  }
}

/** Sets of duplicates of which nothing would be left. */
export const emptiedGroups = (review: Review, selected: ReadonlySet<number>): ReviewGroup[] =>
  isFlat(review.section)
    ? []
    : review.groups.filter((group) => group.items.every((item) => selected.has(item.id)));

/**
 * Deletes the selected screenshots after the person was asked, by the phone or by the app. Resolves
 * with false when they decline. `isConfirmed` if they have already agreed to a question of the app.
 *
 * What was reviewed must still be true: another app can have deleted or edited the very copy that
 * was meant to stay. Nothing is deleted then.
 */
export async function deleteSelected(
  db: Database,
  review: Review,
  selected: ReadonlySet<number>,
  { isConfirmed = false } = {},
): Promise<boolean> {
  await refreshLibrary();
  const { access, hasFailed } = useLibrary.getState();
  if (hasFailed || access === 'ask' || access === 'off') throw new LibraryUncheckedError();

  // In sets of duplicates, everything in a touched set counts, also what stays.
  const touched = isFlat(review.section)
    ? review.groups.flatMap((group) => group.items.filter((item) => selected.has(item.id)))
    : review.groups
        .filter((group) => group.items.some((item) => selected.has(item.id)))
        .flatMap((group) => group.items);
  const unchanged = await db.getFirstAsync<{ n: number }>(
    `SELECT count(*) AS n FROM json_each(?) reviewed
     JOIN screenshots s ON s.id = reviewed.value ->> 0 AND s.modified_at = reviewed.value ->> 1
     WHERE s.is_available = 1`,
    [JSON.stringify(touched.map((item) => [item.id, item.modified_at]))],
  );
  if (unchanged?.n !== touched.length) throw new LibraryChangedError();
  return deleteScreenshots(
    db,
    touched.filter((item) => selected.has(item.id)),
    { isConfirmed },
  );
}

/** Never suggests these again for this reason. */
export async function keep(db: Database, section: Section, ids: readonly number[]): Promise<void> {
  await db.write((tx) =>
    tx.runAsync(
      `INSERT OR IGNORE INTO cleanup_dismissals (screenshot_id, reason)
       SELECT s.id, ? FROM screenshots s WHERE s.id IN (SELECT value FROM json_each(?))`,
      [section, JSON.stringify(ids)],
    ),
  );
}

/** Suggests everything again that was kept before. */
export const forgetKept = (db: Database): Promise<unknown> =>
  db.write((tx) => tx.runAsync('DELETE FROM cleanup_dismissals', []));
