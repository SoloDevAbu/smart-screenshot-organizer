import { LIST_COLUMNS, type ScreenshotListItem } from '@/db/screenshots';
import { ScreenshotStatus, type Category, type Reader, type SqlValue } from '@/db/types';

import { parseQuery, type Tag } from './parse-query';

export const PERIODS = ['any', 'week', 'month', 'year'] as const;
export type Period = (typeof PERIODS)[number];

export interface SearchRequest {
  text: string;
  category: Category | null;
  period: Period;
  tagId: number | null;
}

export const EMPTY_REQUEST: SearchRequest = {
  text: '',
  category: null,
  period: 'any',
  tagId: null,
};

export const isEmptyRequest = (request: SearchRequest) =>
  request.text.trim() === '' &&
  request.category === null &&
  request.period === 'any' &&
  request.tagId === null;

export interface SearchPage {
  items: ScreenshotListItem[];
  /** What was understood besides plain text, such as "Payments" or "last week". */
  understood: string[];
  hasMore: boolean;
}

export const PAGE_SIZE = 60;

/** The first moment of a period that ends now: the last 7 or 30 days, or this calendar year. */
function periodStart(period: Exclude<Period, 'any'>, now: Date): number {
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  if (period === 'year') return new Date(year, 0, 1).getTime();
  return new Date(year, month, day - (period === 'week' ? 6 : 29)).getTime();
}

export const listTags = (db: Reader) =>
  db.getAllAsync<Tag>('SELECT id, name FROM tags ORDER BY name', []);

/** Screenshots that were not read yet have no real category, unless the person chose one. */
const HAS_CATEGORY = `(s.status <> ${ScreenshotStatus.Pending} OR s.category_is_manual = 1)`;

const IN_TEXT = 's.id IN (SELECT rowid FROM screenshots_fts WHERE screenshots_fts MATCH ?)';

/** Best text matches first, otherwise newest first. */
export async function search(
  db: Reader,
  request: SearchRequest,
  { offset = 0, limit = PAGE_SIZE, now = new Date() } = {},
): Promise<SearchPage> {
  const query = parseQuery(request.text, await listTags(db), now);
  const typed = request.text.trim() !== '';
  if (typed && !query.match && !query.range && query.alternatives.length === 0) {
    // Only punctuation was typed.
    return { items: [], understood: [], hasMore: false };
  }
  // Hidden ones are on a memory card that was taken out, or are no longer shared with the app.
  const where = ['s.is_available = 1'];
  const params: SqlValue[] = [];
  const add = (condition: string, ...values: SqlValue[]) => {
    where.push(condition);
    params.push(...values);
  };

  if (query.match) add('screenshots_fts MATCH ?', query.match);
  for (const { match, category, tagIds = [], range } of query.alternatives) {
    const ways = [IN_TEXT];
    const values: SqlValue[] = [match];
    if (category) {
      ways.push('s.category = ?');
      values.push(category);
    }
    if (tagIds.length > 0) {
      ways.push(
        `s.id IN (SELECT screenshot_id FROM screenshot_tags
           WHERE tag_id IN (SELECT value FROM json_each(?)))`,
      );
      values.push(JSON.stringify(tagIds));
    }
    if (range) {
      ways.push('(s.taken_at >= ? AND s.taken_at < ?)');
      values.push(range.from, range.to);
    }
    add(`(${ways.join(' OR ')})`, ...values);
  }
  if (query.range) add('s.taken_at >= ? AND s.taken_at < ?', query.range.from, query.range.to);
  if (request.period !== 'any') add('s.taken_at >= ?', periodStart(request.period, now));
  if (request.category) {
    add(`s.category = ? AND ${HAS_CATEGORY}`, request.category);
  }
  if (request.tagId !== null) {
    add('s.id IN (SELECT screenshot_id FROM screenshot_tags WHERE tag_id = ?)', request.tagId);
  }

  const from = query.match
    ? 'screenshots_fts f JOIN screenshots s ON s.id = f.rowid'
    : 'screenshots s';
  const rows = await db.getAllAsync<ScreenshotListItem>(
    `SELECT ${LIST_COLUMNS} FROM ${from} WHERE ${where.join(' AND ')}
     ORDER BY ${query.match ? 'f.rank, ' : ''}s.taken_at DESC, s.id DESC LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset],
  );
  return {
    items: rows.slice(0, limit),
    understood: query.understood,
    hasMore: rows.length > limit,
  };
}

export async function countByCategory(db: Reader): Promise<Partial<Record<Category, number>>> {
  const rows = await db.getAllAsync<{ category: Category; n: number }>(
    `SELECT s.category, COUNT(*) AS n FROM screenshots s
     WHERE s.is_available = 1 AND ${HAS_CATEGORY} GROUP BY s.category`,
    [],
  );
  return Object.fromEntries(rows.map((row) => [row.category, row.n]));
}
