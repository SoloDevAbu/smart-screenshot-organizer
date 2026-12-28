import { ENTITY_KINDS, type EntityKind } from '@/db/types';

import { findAddresses } from './addresses';
import { findDates, readsDayFirst } from './dates';
import { findEmails, findLinks, type Found } from './links';
import { findPhones } from './phones';
import { findPrices } from './prices';
import { blank, collapse } from './text';

/**
 * Something useful found in the text of a screenshot. `label` is what the screenshot shows and
 * `value` is what to act on:
 * - url: full address with http or https
 * - email: address in lower case
 * - phone: digits to dial, with "+" if the country code was written
 * - date: local "2026-12-28" or "2026-12-28T15:30"
 * - price: currency code and amount, "INR 1234.50"
 * - address: on one line
 */
export interface DetectedItem {
  kind: EntityKind;
  value: string;
  label: string;
}

/** Far more than a screen holds. Keeps very long scrolling screenshots cheap. */
const MAX_TEXT = 20_000;
const MAX_PER_KIND = 20;

/** Items grouped by kind, each kind in reading order and without repeats. */
export function detectItems(
  input: string,
  takenAt: number,
  dayFirst: boolean = readsDayFirst(),
): DetectedItem[] {
  const text = input.slice(0, MAX_TEXT);
  const byKind: Partial<Record<EntityKind, Found[]>> = {};
  // The order matters: what one step finds is hidden from the next ones.
  let rest = text;
  const take = (kind: EntityKind, find: (text: string) => Found[]) => {
    const found = find(rest);
    byKind[kind] = [...(byKind[kind] ?? []), ...found].sort((a, b) => a.start - b.start);
    rest = blank(rest, found);
  };
  take('url', (remaining) => findLinks(remaining, 'explicit'));
  take('email', findEmails);
  take('url', (remaining) => findLinks(remaining, 'bare'));
  take('date', (remaining) => findDates(remaining, takenAt, dayFirst));
  take('price', findPrices);
  take('phone', findPhones);
  take('address', findAddresses);

  return ENTITY_KINDS.flatMap((kind) => {
    const items = new Map<string, DetectedItem>();
    for (const { start, end, value } of byKind[kind] ?? []) {
      if (items.size === MAX_PER_KIND) break;
      if (!items.has(value)) {
        const label = kind === 'address' ? value : collapse(text.slice(start, end));
        items.set(value, { kind, value, label });
      }
    }
    return Array.from(items.values());
  });
}
