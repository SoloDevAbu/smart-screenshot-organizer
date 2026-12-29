import { create } from 'zustand';

import { getDatabase } from '@/db/database';
import type { ScreenshotListItem } from '@/db/screenshots';
import type { Category } from '@/db/types';

import type { Tag } from './parse-query';
import {
  countByCategory,
  EMPTY_REQUEST,
  isEmptyRequest,
  listTags,
  PAGE_SIZE,
  search,
  type SearchRequest,
} from './search';

/** Short enough to feel instant, long enough to skip most half-typed words. */
const TYPING_PAUSE_MS = 120;

interface SearchState {
  request: SearchRequest;
  /** The request that `items` answers. It lags behind `request` while typing. */
  answered: SearchRequest;
  items: ScreenshotListItem[];
  understood: string[];
  hasMore: boolean;
  failed: boolean;
  counts: Partial<Record<Category, number>>;
  tags: Tag[];
  update: (change: Partial<SearchRequest>) => void;
  /** Loads everything shown again, for example because new screenshots were read. */
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
}

export const useSearch = create<SearchState>((set, get) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Raised by every new request, so that late answers to older ones are dropped. */
  let latest = 0;
  let isLoadingMore = false;

  async function load(limit: number): Promise<void> {
    clearTimeout(timer);
    latest += 1;
    const turn = latest;
    const { request } = get();
    if (isEmptyRequest(request)) {
      set({ answered: request, items: [], understood: [], hasMore: false, failed: false });
      return;
    }
    try {
      const page = await search(await getDatabase(), request, { limit });
      if (turn === latest) set({ ...page, answered: request, failed: false });
    } catch {
      if (turn === latest) {
        set({ answered: request, items: [], understood: [], hasMore: false, failed: true });
      }
    }
  }

  /** The load that is under way, or the last one. */
  let running = Promise.resolve();
  const run = (limit = PAGE_SIZE) => (running = load(limit));

  return {
    request: EMPTY_REQUEST,
    answered: EMPTY_REQUEST,
    items: [],
    understood: [],
    hasMore: false,
    failed: false,
    counts: {},
    tags: [],
    update: (change) => {
      const request = { ...get().request, ...change };
      set({ request });
      clearTimeout(timer);
      const isTyping = change.text !== undefined && change.text !== '';
      if (isTyping) timer = setTimeout(() => void run(), TYPING_PAUSE_MS);
      else void run();
    },
    refresh: async () => {
      try {
        const db = await getDatabase();
        const [counts, tags] = await Promise.all([countByCategory(db), listTags(db)]);
        const { request } = get();
        const tagIsGone = request.tagId !== null && !tags.some((tag) => tag.id === request.tagId);
        set({ counts, tags, request: tagIsGone ? { ...request, tagId: null } : request });
      } catch {
        // The search below reports the problem.
      }
      await run(Math.max(PAGE_SIZE, get().items.length));
    },
    loadMore: async () => {
      if (isLoadingMore) return;
      isLoadingMore = true;
      try {
        for (;;) {
          // Otherwise a refresh that is under way would replace the longer list with a shorter one.
          await running;
          const { hasMore, items, answered, request } = get();
          if (!hasMore || answered !== request) return;
          const turn = latest;
          const page = await search(await getDatabase(), request, { offset: items.length });
          // A refresh started in the meantime. Its list may differ, so ask again after it.
          if (turn !== latest) continue;
          // A screenshot added in the meantime moves the others down by one.
          const known = new Set(items.map((item) => item.id));
          const added = page.items.filter((item) => !known.has(item.id));
          set({ items: [...items, ...added], hasMore: page.hasMore });
          return;
        }
      } catch {
        // Scrolling further tries again.
      } finally {
        isLoadingMore = false;
      }
    },
  };
});
