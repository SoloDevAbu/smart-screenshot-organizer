import { CATEGORIES, type Category, type Database, type Reader } from '@/db/types';

import { extrasOf, loadGroups, sum } from './review';
import { candidates, isFlat, measure, SECTIONS, type Amount, type Section } from './sections';

export interface Usage extends Amount {
  /** Screenshots whose size is not known yet: iPhones only tell it once the image is read. */
  unmeasured: number;
  /** Largest first. */
  categories: (Amount & { category: Category })[];
  /** The last 12 months, the oldest first. `start` is the first moment of the month. */
  months: (Amount & { start: number })[];
}

const MONTHS = 12;

export async function getUsage(db: Reader, now: number): Promise<Usage> {
  const categories = await db.getAllAsync<Amount & { category: Category; unmeasured: number }>(
    `SELECT category, count(*) AS count, sum(byte_size) AS bytes, sum(byte_size = 0) AS unmeasured
     FROM screenshots WHERE is_available = 1 GROUP BY category ORDER BY bytes DESC, count DESC`,
    [],
  );
  const today = new Date(now);
  const starts = Array.from({ length: MONTHS + 1 }, (_, index) =>
    new Date(today.getFullYear(), today.getMonth() - MONTHS + 1 + index, 1).getTime(),
  );
  const months = await db.getAllAsync<Amount & { start: number }>(
    `SELECT m.value AS start, count(s.id) AS count, COALESCE(sum(s.byte_size), 0) AS bytes
     FROM json_each(?) m LEFT JOIN screenshots s ON s.is_available = 1 AND s.taken_at >= m.value
       AND s.taken_at < json_extract(?, '$[' || (m.key + 1) || ']')
     GROUP BY m.key ORDER BY m.key`,
    [JSON.stringify(starts.slice(0, MONTHS)), JSON.stringify(starts)],
  );
  const total = (key: 'count' | 'bytes' | 'unmeasured') =>
    categories.reduce((all, row) => all + row[key], 0);
  return {
    count: total('count'),
    bytes: total('bytes'),
    unmeasured: total('unmeasured'),
    categories: categories.filter((row) => CATEGORIES.includes(row.category)),
    months,
  };
}

export interface Suggestions {
  /** Sections with something in them. For duplicates, only what could go is counted. */
  sections: (Amount & { section: Section })[];
  /** All sections together, with every screenshot counted once. */
  total: Amount;
  /** Screenshots that the person chose to keep. */
  kept: number;
}

export async function getSuggestions(db: Database, now: number): Promise<Suggestions> {
  const sections: Suggestions['sections'] = [];
  const extras: number[] = [];
  const conditions = ['s.id IN (SELECT value FROM json_each(?))'];
  const params: (string | number | null)[] = [];
  for (const section of SECTIONS) {
    let amount: Amount;
    if (isFlat(section)) {
      amount = await measure(db, section, now);
      const rule = candidates(section, now);
      conditions.push(`(${rule.where})`);
      params.push(...rule.params);
    } else {
      const items = (await loadGroups(db, section)).flatMap(extrasOf);
      amount = { count: items.length, bytes: sum(items) };
      for (const item of items) extras.push(item.id);
    }
    if (amount.count > 0) sections.push({ section, ...amount });
  }
  const total = await db.getFirstAsync<Amount>(
    `SELECT count(*) AS count, COALESCE(sum(s.byte_size), 0) AS bytes FROM screenshots s
     WHERE ${conditions.join(' OR ')}`,
    [JSON.stringify(extras), ...params],
  );
  const kept = await db.getFirstAsync<{ n: number }>(
    'SELECT count(DISTINCT screenshot_id) AS n FROM cleanup_dismissals',
    [],
  );
  return { sections, total: total ?? { count: 0, bytes: 0 }, kept: kept?.n ?? 0 };
}
