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

  const tagWords = tags.map((tag) => ({ ...tag, words: toWords(simplify(tag.name)) }));
  const addAlternative = (words: string, other: Pick<Alternative, 'category' | 'range'>) => {
    const match = toFtsQuery(words);
    if (match === null) return;
    // One letter would fit nearly every tag.
    const wanted = toWords(simplify(words));
    const matching = tagWords.filter((tag) =>
      wanted.every((word) => word.length > 1 && tag.words.some((part) => part.startsWith(word))),
    );
    if (!other.category && !other.range && matching.length === 0) {
      textOnly.push(words);
      return;
    }
    parsed.alternatives.push({ match, ...other, tagIds: matching.map((tag) => tag.id) });
    if (other.range) parsed.understood.push(other.range.label);
    if (other.category) parsed.understood.push(CATEGORY_LABELS[other.category]);
    for (const { name } of matching) parsed.understood.push(`#${name}`);
  };

  const phrase = findDatePhrase(open, now, dayFirst);
  if (phrase) {
    const words = open.slice(phrase.start, phrase.end);
    open = `${open.slice(0, phrase.start)} ${open.slice(phrase.end)}`;
    if (phrase.isRelative) {
      parsed.range = phrase.range;
      parsed.understood.push(phrase.range.label);
    } else {
      addAlternative(words, { range: phrase.range });
    }
  }
  for (const word of toWords(open)) {
    addAlternative(word, { category: CATEGORY_WORDS.get(simplify(word)) });
  }
  parsed.match = toFtsQuery(textOnly.join(' '));
  parsed.understood = Array.from(new Set(parsed.understood));
  return parsed;
}
