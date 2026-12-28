import { toFtsQuery } from '@/db/search-query';
import type { Category } from '@/db/types';
import { readsDayFirst } from '@/features/detection/dates';
import { CATEGORY_LABELS } from '@/features/organize/categories';

import { findDatePhrase, type DateRange } from './date-phrases';

export interface Tag {
  id: number;
  name: string;
}

/** A part of the search that can be true in several ways: in the text, or by one of the others. */
export interface Alternative {
  match: string;
  category?: Category;
  tagIds?: number[];
  range?: DateRange;
}

export interface ParsedQuery {
  /** Full-text query for all words that can only appear in the text. */
  match: string | null;
  alternatives: Alternative[];
  /** Set by "last week" and similar. */
  range: DateRange | null;
  /** What was understood besides plain text, to show to the user. */
  understood: string[];
}

const CATEGORY_WORDS = new Map<string, Category>(
  Object.entries({
    shopping: 'shopping',
    payment: 'payments',
    payments: 'payments',
    receipts: 'payments',
    conversation: 'conversations',
    conversations: 'conversations',
    chat: 'conversations',
    chats: 'conversations',
    travel: 'travel',
    trips: 'travel',
    document: 'documents',
    documents: 'documents',
    docs: 'documents',
    social: 'social',
  } satisfies Record<string, Category>),
);

const simplify = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const toWords = (text: string) => text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

/**
 * Every word has to fit, but it may fit in different ways: "payments" is also a category, "work"
 * may be a tag, and "December 2026" is also a time. Words in quotes only match text.
 */
export function parseQuery(
  input: string,
  tags: readonly Tag[],
  now = new Date(),
  dayFirst = readsDayFirst(),
): ParsedQuery {
  const parsed: ParsedQuery = { match: null, alternatives: [], range: null, understood: [] };
  const textOnly: string[] = [];
  let open = input
    .normalize('NFC')
    .replace(/["\u201c\u201d]([^"\u201c\u201d]+)["\u201c\u201d]/g, (_all, quoted: string) => {
      textOnly.push(quoted);
      return ' ';
    });

  const phrase = findDatePhrase(open, now, dayFirst);
  if (phrase) {
    const match = toFtsQuery(open.slice(phrase.start, phrase.end));
    open = `${open.slice(0, phrase.start)} ${open.slice(phrase.end)}`;
    if (phrase.isRelative) parsed.range = phrase.range;
    else if (match) parsed.alternatives.push({ match, range: phrase.range });
    parsed.understood.push(phrase.range.label);
  }

  const tagWords = tags.map((tag) => ({ ...tag, words: toWords(simplify(tag.name)) }));
  for (const word of toWords(open)) {
    const simple = simplify(word);
    const category = CATEGORY_WORDS.get(simple);
    // One letter would fit nearly every tag.
    const matching = tagWords.filter(
      (tag) => simple.length > 1 && tag.words.some((part) => part.startsWith(simple)),
    );
    const match = toFtsQuery(word);
    if (match === null) continue;
    if (!category && matching.length === 0) {
      textOnly.push(word);
      continue;
    }
    parsed.alternatives.push({ match, category, tagIds: matching.map((tag) => tag.id) });
    if (category) parsed.understood.push(CATEGORY_LABELS[category]);
    for (const { name } of matching) parsed.understood.push(`#${name}`);
  }
  parsed.match = toFtsQuery(textOnly.join(' '));
  parsed.understood = Array.from(new Set(parsed.understood));
  return parsed;
}
