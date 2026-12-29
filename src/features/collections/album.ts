import { createStore } from 'zustand/vanilla';

import { getDatabase } from '@/db/database';
import { LIST_COLUMNS, type ScreenshotListItem } from '@/db/screenshots';
import type { Reader, SqlValue } from '@/db/types';
import { coalesce } from '@/lib/coalesce';

import type { GroupKind } from './groups';

/** What a page of screenshots shows. */
export type AlbumSource = { kind: 'favorites' } | { kind: GroupKind; id: number };

const PAGE = 120;

function condition(source: AlbumSource): [sql: string, params: SqlValue[]] {
  switch (source.kind) {
    case 'favorites':
      return ['s.is_favorite = 1', []];
    case 'collection':
      return [
        's.id IN (SELECT screenshot_id FROM collection_items WHERE collection_id = ?)',
        [source.id],
      ];
    case 'tag':
      return ['s.id IN (SELECT screenshot_id FROM screenshot_tags WHERE tag_id = ?)', [source.id]];
  }
}

/** Newest first. Pass the last item of the previous page to get the next one. */
export function listAlbum(
  db: Reader,
  source: AlbumSource,
  limit: number,
  after?: Pick<ScreenshotListItem, 'id' | 'taken_at'>,
): Promise<ScreenshotListItem[]> {
  const [sql, params] = condition(source);
  return db.getAllAsync<ScreenshotListItem>(
    `SELECT ${LIST_COLUMNS} FROM screenshots s
     WHERE ${sql} AND s.is_available = 1 AND (s.taken_at, s.id) < (?, ?)
     ORDER BY s.taken_at DESC, s.id DESC LIMIT ?`,
    [...params, after?.taken_at ?? Number.MAX_SAFE_INTEGER, after?.id ?? 0, limit],
  );
}

export async function listAlbumIds(db: Reader, source: AlbumSource): Promise<number[]> {
  const [sql, params] = condition(source);
  const rows = await db.getAllAsync<{ id: number }>(
    `SELECT s.id FROM screenshots s WHERE ${sql} AND s.is_available = 1`,
    params,
  );
  return rows.map((row) => row.id);
}

export async function countFavorites(db: Reader): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM screenshots WHERE is_favorite = 1 AND is_available = 1',
    [],
  );
  return row?.n ?? 0;
}

interface Album {
  items: ScreenshotListItem[];
  /** False until the first page has arrived. */
  isLoaded: boolean;
  hasFailed: boolean;
  /** Loads again as many as are shown now, so that the scroll position stays valid. */
  reload: () => Promise<void>;
  loadMore: () => Promise<void>;
}

/** The screenshots of one open page. They are gone from memory when the page closes. */
export const createAlbum = (source: AlbumSource) =>
  createStore<Album>((set, get) => ({
    items: [],
    isLoaded: false,
    hasFailed: false,
    reload: coalesce(async () => {
      try {
        const limit = Math.max(PAGE, get().items.length);
        const items = await listAlbum(await getDatabase(), source, limit);
        set({ items, isLoaded: true, hasFailed: false });
      } catch {
        set({ isLoaded: true, hasFailed: true });
      }
    }),
    loadMore: coalesce(async () => {
      const last = get().items.at(-1);
      if (!last) return;
      try {
        const next = await listAlbum(await getDatabase(), source, PAGE, last);
        set(({ items }) =>
          // A reload in between has changed what comes next. Scrolling asks again.
          next.length > 0 && items.at(-1) === last ? { items: [...items, ...next] } : {},
        );
      } catch {
        // Scrolling further tries again.
      }
    }),
  }));
