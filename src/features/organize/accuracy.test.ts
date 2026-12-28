/** @jest-environment node */
import { ENTITY_KINDS } from '@/db/types';
import { detectItems } from '@/features/detection/detect';
import { HELD_OUT, SAMPLES_TAKEN_AT, TUNING, type Sample } from '@/test/samples';

import { categorize } from './categorize';

/** Compares every sample with its labels. `mistakes` makes a failure readable. */
function measure(samples: readonly Sample[]) {
  const mistakes: string[] = [];
  let categories = 0;
  let expected = 0;
  let found = 0;
  let correct = 0;
  for (const sample of samples) {
    const title = sample.text.split('\n').slice(0, 2).join(' / ');
    const items = detectItems(sample.text, SAMPLES_TAKEN_AT, true);
    const { category, reason } = categorize(sample.text, items);
    if (category === sample.category) categories += 1;
    else mistakes.push(`${title}: ${category} instead of ${sample.category}. ${reason}`);
    for (const kind of ENTITY_KINDS) {
      const want = new Set(sample.items[kind]);
      const got = new Set(items.filter((item) => item.kind === kind).map((item) => item.value));
      expected += want.size;
      found += got.size;
      for (const value of got) {
        if (want.has(value)) correct += 1;
        else mistakes.push(`${title}: wrong ${kind} ${value}`);
      }
      for (const value of want)
        if (!got.has(value)) mistakes.push(`${title}: missed ${kind} ${value}`);
    }
  }
  return {
    mistakes,
    category: categories / samples.length,
    /** Share of the labelled items that were found, and share of the found items that are right. */
    recall: correct / expected,
    precision: correct / found,
  };
}

it.each([
  ['tuning', TUNING],
  ['held-out', HELD_OUT],
])('sorts and detects the %s samples', (_name, samples) => {
  const { mistakes, ...scores } = measure(samples);
  // Printed only when a limit is missed.
  const details = mistakes.join('\n');
  expect({ ...scores, details }).toEqual({
    category: 1,
    recall: 1,
    precision: 1,
    details: '',
  });
});
