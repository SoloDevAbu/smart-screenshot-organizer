import { digestFile } from '@engine';
import { ScreenshotStatus, type Reader } from '@/db/types';

import { areSimilar, signatureOf, type Signature } from './signature';

/** Ids of screenshots that belong together, in no special order. */
export type Group = number[];

export interface Duplicates {
  /** The files are the same, byte for byte. */
  copies: Group[];
  /** They look alike and have almost the same text. Has only one of each set of copies. */
  similar: Group[];
}

/** Few enough texts in memory at a time, and short enough steps that the screen stays responsive. */
const PAGE = 200;

/** After a file could not be read, the answer is only used for this long, in milliseconds. */
const RETRY_AFTER = 60_000;

const READ = `is_available = 1 AND status = ${ScreenshotStatus.Indexed}`;

/** Digests of this run of the app, by id and version. Only files that may be copies are in it. */
const digests = new Map<string, string>();

async function digestOf(row: { id: number; modified_at: number; uri: string }) {
  const key = `${row.id}@${row.modified_at}`;
  const known = digests.get(key);
  if (known !== undefined) return known;
  try {
    const digest = await digestFile(row.uri);
    digests.set(key, digest);
    return digest;
  } catch {
    return null; // Deleted a moment ago, or only in iCloud. Not a proven copy, then.
  }
}

/** Reads only files that have the same size and the same perceptual hash as another one. */
async function findCopies(db: Reader): Promise<{ copies: Group[]; isComplete: boolean }> {
  const rows = await db.getAllAsync<{ id: number; modified_at: number; uri: string }>(
    `SELECT s.id, s.modified_at, s.uri FROM screenshots s JOIN (
       SELECT byte_size, phash FROM screenshots WHERE ${READ} AND byte_size > 0
       GROUP BY byte_size, phash HAVING count(*) > 1
     ) same ON same.byte_size = s.byte_size AND same.phash = s.phash
     WHERE s.is_available = 1 AND s.status = ${ScreenshotStatus.Indexed} ORDER BY s.id`,
    [],
  );
  const byDigest = new Map<string, Group>();
  let isComplete = true;
  for (const row of rows) {
    const digest = await digestOf(row);
    if (digest === null) {
      isComplete = false;
      continue;
    }
    const group = byDigest.get(digest);
    if (group) group.push(row.id);
    else byDigest.set(digest, [row.id]);
  }
  const copies = [...byDigest.values()].filter((group) => group.length > 1);
  return { copies, isComplete };
}

/**
 * Every member of a group is similar to its first one. Comparing with the first only, instead of
 * with any member, keeps small differences from adding up to a chain of unlike screenshots.
 */
async function findSimilar(db: Reader, skipped: ReadonlySet<number>): Promise<Group[]> {
  interface First {
    signature: Signature;
    group: Group;
  }
  const byKey = new Map<string, First[]>();
  const groups: Group[] = [];
  let after = 0;
  for (;;) {
    const rows = await db.getAllAsync<{
      id: number;
      phash: string;
      text: string;
      width: number;
      height: number;
    }>(
      `SELECT id, phash, text, width, height FROM screenshots
       WHERE id > ? AND ${READ} AND phash IS NOT NULL ORDER BY id LIMIT ${PAGE}`,
      [after],
    );
    for (const row of rows) {
      after = row.id;
      const signature = skipped.has(row.id) ? null : signatureOf(row);
      if (signature === null) continue;
      let match: First | undefined;
      for (const key of signature.keys) {
        match = byKey.get(key)?.find((first) => areSimilar(first.signature, signature));
        if (match) break;
      }
      if (match) {
        if (match.group.length === 1) groups.push(match.group);
        match.group.push(row.id);
        continue;
      }
      const first = { signature, group: [row.id] };
      for (const key of signature.keys) {
        const others = byKey.get(key);
        if (others) others.push(first);
        else byKey.set(key, [first]);
      }
    }
    if (rows.length < PAGE) return groups;
  }
}

let last: { state: string; validUntil: number; result: Promise<Duplicates> } | null = null;

/**
 * All duplicates in the library. Remembers the answer until a screenshot is added, read, changed or
 * removed. Nothing is stored, because finding them again is quick.
 */
export async function findDuplicates(db: Reader): Promise<Duplicates> {
  const row = await db.getFirstAsync<{ state: string }>(
    `SELECT count(*) || ' ' || sum(id) || ' ' || sum(modified_at) AS state
     FROM screenshots WHERE ${READ}`,
    [],
  );
  const state = row?.state ?? '';
  if (last?.state !== state || Date.now() > last.validUntil) {
    const search = async () => {
      const { copies, isComplete } = await findCopies(db);
      const similar = await findSimilar(db, new Set(copies.flatMap((group) => group.slice(1))));
      if (!isComplete) current.validUntil = Date.now() + RETRY_AFTER;
      return { copies, similar };
    };
    const current = { state, validUntil: Infinity, result: search() };
    last = current;
    current.result.catch(() => {
      if (last === current) last = null;
    });
  }
  return last.result;
}
