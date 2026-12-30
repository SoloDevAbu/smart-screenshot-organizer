import type { Reader, SqlValue } from '@/db/types';

/** Reasons to clean up, in the order in which they are shown. Also stored in `cleanup_dismissals`. */
export const SECTIONS = ['copies', 'similar', 'codes', 'trips', 'old', 'large'] as const;
export type Section = (typeof SECTIONS)[number];

export const isSection = (value: unknown): value is Section => SECTIONS.includes(value as Section);

/** What the person reads about each reason. */
export const SECTION_TEXTS: Record<Section, { title: string; reason: string }> = {
  copies: {
    title: 'Exact copies',
    reason:
      'These files are the same, byte for byte. The extra ones are already selected, and one of each stays.',
  },
  similar: {
    title: 'Similar screenshots',
    reason:
      'These look alike and have almost the same text. Small differences can matter, so nothing is selected for you.',
  },
  codes: {
    title: 'Used login codes',
    reason: 'One-time codes stop working within minutes. These are more than a day old.',
  },
  trips: {
    title: 'Past trips',
    reason: 'Tickets and bookings. The last date in each of them was more than a week ago.',
  },
  old: {
    title: 'Older than a year',
    reason: 'You took these more than a year ago.',
  },
  large: {
    title: 'Large files',
    reason: 'Each of these takes up 5 MB or more.',
  },
};

export type FlatSection = Exclude<Section, 'copies' | 'similar'>;
export const isFlat = (section: Section): section is FlatSection =>
  section !== 'copies' && section !== 'similar';

const DAY = 24 * 60 * 60 * 1000;
const LARGE = 5_000_000;
/** Longer texts only mention a code, such as an article about them. */
const LONGEST_CODE_TEXT = 600;

/** Codes for getting back into an account stay valid, so they must not be suggested. */
const CODE_WORDS =
  '("verification code" OR "one time password" OR "one time passcode" OR "one time code" OR otp' +
  ' OR "login code" OR "sign in code") NOT (recovery OR backup OR "back up" OR recover OR emergency)';

/**
 * Something that the person has sorted by hand or wants to be reminded of is in use. It is never
 * suggested, and of several copies it is the one that stays.
 */
export const IS_IN_USE = `(s.is_favorite = 1 OR s.category_is_manual = 1
  OR EXISTS (SELECT 1 FROM collection_items c WHERE c.screenshot_id = s.id)
  OR EXISTS (SELECT 1 FROM screenshot_tags t WHERE t.screenshot_id = s.id)
  OR EXISTS (SELECT 1 FROM reminders r WHERE r.screenshot_id = s.id AND r.is_done = 0))`;

function localDay(time: number): string {
  const date = new Date(time);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

interface Rule {
  where: string;
  params: SqlValue[];
  /** The best candidates first. */
  order: string;
}

function ruleOf(section: FlatSection, now: number): Rule {
  switch (section) {
    case 'codes':
      return {
        where: `s.id IN (SELECT rowid FROM screenshots_fts WHERE screenshots_fts MATCH ?)
          AND s.taken_at < ? AND length(s.text) < ${LONGEST_CODE_TEXT}
          AND s.text GLOB '*[0-9][0-9][0-9][0-9]*'`,
        params: [CODE_WORDS, now - DAY],
        order: 's.taken_at DESC, s.id DESC',
      };
    case 'trips':
      return {
        // A date without a year can be one that is still to come, if it seems to be older than the
        // screenshot. Nobody can tell then. The "+" keeps SQLite from going through every date of
        // the whole library for each ticket, instead of the few dates in it.
        where: `s.category = 'travel' AND s.taken_at < ?
          AND (SELECT max(e.value) FROM entities e WHERE e.screenshot_id = s.id AND +e.kind = 'date')
            BETWEEN strftime('%Y-%m-%d', s.taken_at / 1000, 'unixepoch', 'localtime') AND ?`,
        params: [now - 7 * DAY, localDay(now - 7 * DAY)],
        order: 's.taken_at DESC, s.id DESC',
      };
    case 'old':
      return {
        where: 's.taken_at < ?',
        params: [now - 365 * DAY],
        order: 's.taken_at, s.id',
      };
    case 'large':
      return { where: `s.byte_size >= ${LARGE}`, params: [], order: 's.byte_size DESC, s.id' };
  }
}

/** The complete condition for a section, for a query on `screenshots s`. */
export function candidates(section: FlatSection, now: number): Rule {
  const { where, params, order } = ruleOf(section, now);
  return {
    where: `s.is_available = 1 AND ${where} AND NOT ${IS_IN_USE} AND NOT EXISTS (
      SELECT 1 FROM cleanup_dismissals d WHERE d.screenshot_id = s.id AND d.reason = '${section}')`,
    params,
    order,
  };
}

export interface Amount {
  count: number;
  bytes: number;
}

export async function measure(db: Reader, section: FlatSection, now: number): Promise<Amount> {
  const { where, params } = candidates(section, now);
  const row = await db.getFirstAsync<Amount>(
    `SELECT count(*) AS count, COALESCE(sum(s.byte_size), 0) AS bytes FROM screenshots s WHERE ${where}`,
    params,
  );
  return row ?? { count: 0, bytes: 0 };
}
