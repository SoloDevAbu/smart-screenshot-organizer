import type { Database, Reader, Writer } from '@/db/types';

/** Collections and tags work the same way: both are named groups of screenshots. */
export type GroupKind = 'collection' | 'tag';

const TABLES = {
  collection: { groups: 'collections', links: 'collection_items', key: 'collection_id' },
  tag: { groups: 'tags', links: 'screenshot_tags', key: 'tag_id' },
} as const;

export const MAX_NAME_LENGTH = 60;

export interface Group {
  id: number;
  name: string;
  is_pinned: 0 | 1;
  /** Screenshots in it that can be shown now. */
  count: number;
  /** The newest of them. */
  cover_uri: string | null;
  cover_version: number | null;
}

/** A problem that the person can solve by typing another name. */
export class NameError extends Error {}

/** Tags are shown with a "#", so people type it too. */
function cleanName(kind: GroupKind, input: string): string {
  const name = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  const cleaned = kind === 'tag' ? name.replace(/^[#\s]+/, '') : name;
  if (cleaned === '') throw new NameError('Please type a name.');
  return cleaned;
}

const findByName = (db: Reader, kind: GroupKind, name: string) =>
  db.getFirstAsync<{ id: number }>(
    `SELECT id FROM ${TABLES[kind].groups} WHERE name = ? COLLATE NOCASE`,
    [name],
  );

function selectGroups(kind: GroupKind, where = ''): string {
  const { groups, links, key } = TABLES[kind];
  const pinned = kind === 'collection' ? 'g.is_pinned' : '0';
  // In SQLite, columns next to a single MAX() come from the row that has the highest value.
  return `SELECT g.id, g.name, ${pinned} AS is_pinned, COUNT(s.id) AS count, s.uri AS cover_uri,
      s.modified_at AS cover_version, MAX(s.taken_at) AS newest
    FROM ${groups} g LEFT JOIN ${links} l ON l.${key} = g.id
      LEFT JOIN screenshots s ON s.id = l.screenshot_id AND s.is_available = 1
    ${where} GROUP BY g.id ORDER BY is_pinned DESC, g.name COLLATE NOCASE, g.id`;
}

/** Pinned ones first, then by name. */
export const listGroups = (db: Reader, kind: GroupKind) =>
  db.getAllAsync<Group>(selectGroups(kind), []);

export const getGroup = (db: Reader, kind: GroupKind, id: number) =>
  db.getFirstAsync<Group>(selectGroups(kind, 'WHERE g.id = ?'), [id]);

async function insertGroup(tx: Writer, kind: GroupKind, input: string): Promise<number> {
  const name = cleanName(kind, input);
  const existing = await findByName(tx, kind, name);
  if (existing) return existing.id;
  const { lastInsertRowId } =
    kind === 'tag'
      ? await tx.runAsync('INSERT INTO tags (name) VALUES (?)', [name])
      : await tx.runAsync('INSERT INTO collections (name, created_at) VALUES (?, ?)', [
          name,
          Date.now(),
        ]);
  return lastInsertRowId;
}

/** Resolves with the id. A name that exists already leads to the existing group. */
export const createGroup = (db: Database, kind: GroupKind, name: string) =>
  db.write((tx) => insertGroup(tx, kind, name));

export async function renameGroup(
  db: Database,
  kind: GroupKind,
  id: number,
  input: string,
): Promise<void> {
  const name = cleanName(kind, input);
  await db.write(async (tx) => {
    const existing = await findByName(tx, kind, name);
    if (existing && existing.id !== id)
      throw new NameError(`There already is a ${kind} “${name}”.`);
    await tx.runAsync(`UPDATE ${TABLES[kind].groups} SET name = ? WHERE id = ?`, [name, id]);
  });
}

/** The screenshots in it stay. */
export async function deleteGroup(db: Database, kind: GroupKind, id: number): Promise<void> {
  await db.write((tx) => tx.runAsync(`DELETE FROM ${TABLES[kind].groups} WHERE id = ?`, [id]));
}

export async function pinCollection(db: Database, id: number, isPinned: boolean): Promise<void> {
  await db.write((tx) =>
    tx.runAsync('UPDATE collections SET is_pinned = ? WHERE id = ?', [isPinned ? 1 : 0, id]),
  );
}

/** Condition for the rows in a JSON list of ids. Any number of them needs only one parameter. */
const IN_LIST = 'IN (SELECT value FROM json_each(?))';

async function link(tx: Writer, kind: GroupKind, groupId: number, ids: string): Promise<void> {
  // Screenshots that were deleted in the meantime are left out.
  if (kind === 'tag') {
    await tx.runAsync(
      `INSERT OR IGNORE INTO screenshot_tags (screenshot_id, tag_id)
       SELECT id, ? FROM screenshots WHERE id ${IN_LIST}`,
      [groupId, ids],
    );
  } else {
    await tx.runAsync(
      `INSERT OR IGNORE INTO collection_items (collection_id, screenshot_id, added_at)
       SELECT ?, id, ? FROM screenshots WHERE id ${IN_LIST}`,
      [groupId, Date.now(), ids],
    );
  }
}

async function unlink(tx: Writer, kind: GroupKind, groupId: number, ids: string): Promise<void> {
  const { links, key } = TABLES[kind];
  await tx.runAsync(`DELETE FROM ${links} WHERE ${key} = ? AND screenshot_id ${IN_LIST}`, [
    groupId,
    ids,
  ]);
}

/** Like every change here: all of the screenshots or none, also when the app is closed midway. */
export async function addToGroup(
  db: Database,
  kind: GroupKind,
  groupId: number,
  ids: readonly number[],
): Promise<void> {
  await db.write((tx) => link(tx, kind, groupId, JSON.stringify(ids)));
}

export async function addToNewGroup(
  db: Database,
  kind: GroupKind,
  name: string,
  ids: readonly number[],
): Promise<void> {
  await db.write(async (tx) =>
    link(tx, kind, await insertGroup(tx, kind, name), JSON.stringify(ids)),
  );
}

export async function removeFromGroup(
  db: Database,
  kind: GroupKind,
  groupId: number,
  ids: readonly number[],
): Promise<void> {
  await db.write((tx) => unlink(tx, kind, groupId, JSON.stringify(ids)));
}

export async function moveToCollection(
  db: Database,
  from: number,
  to: number,
  ids: readonly number[],
): Promise<void> {
  const list = JSON.stringify(ids);
  await db.write(async (tx) => {
    await link(tx, 'collection', to, list);
    if (from !== to) await unlink(tx, 'collection', from, list);
  });
}

export interface Membership {
  id: number;
  name: string;
  /** How many of the given screenshots are in it. */
  count: number;
}

/** Every group, with how many of `ids` it has. */
export function listMemberships(
  db: Reader,
  kind: GroupKind,
  ids: readonly number[],
): Promise<Membership[]> {
  const { groups, links, key } = TABLES[kind];
  const pinned = kind === 'collection' ? 'g.is_pinned DESC,' : '';
  return db.getAllAsync<Membership>(
    `SELECT g.id, g.name, COUNT(l.screenshot_id) AS count
     FROM ${groups} g LEFT JOIN ${links} l ON l.${key} = g.id AND l.screenshot_id ${IN_LIST}
     GROUP BY g.id ORDER BY ${pinned} g.name COLLATE NOCASE, g.id`,
    [JSON.stringify(ids)],
  );
}

export async function setFavorite(
  db: Database,
  ids: readonly number[],
  isFavorite: boolean,
): Promise<void> {
  await db.write((tx) =>
    tx.runAsync(`UPDATE screenshots SET is_favorite = ? WHERE id ${IN_LIST}`, [
      isFavorite ? 1 : 0,
      JSON.stringify(ids),
    ]),
  );
}
