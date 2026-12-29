import { formatBytes } from '@/lib/format';

import type { Amount } from './sections';

export const formatCount = (count: number): string =>
  `${count.toLocaleString('en')} ${count === 1 ? 'screenshot' : 'screenshots'}`;

/** Leaves out the size while it is not known. */
export const formatAmount = ({ count, bytes }: Amount): string =>
  bytes > 0 ? `${formatCount(count)}, ${formatBytes(bytes)}` : formatCount(count);
