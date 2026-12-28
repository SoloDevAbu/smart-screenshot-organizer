export type SqlValue = string | number | null;

export interface Reader {
  getAllAsync<T>(sql: string, params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: SqlValue[]): Promise<T | null>;
}

export interface Writer extends Reader {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqlValue[]): Promise<{ changes: number; lastInsertRowId: number }>;
}

/**
 * What features use. Changes are only possible inside `write`, which runs one transaction at a time
 * and commits all of it or nothing.
 */
export interface Database extends Reader {
  write<T>(task: (tx: Writer) => Promise<T>): Promise<T>;
}

export const CATEGORIES = [
  'shopping',
  'payments',
  'conversations',
  'travel',
  'documents',
  'social',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const ENTITY_KINDS = ['url', 'phone', 'email', 'date', 'price', 'address'] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const ScreenshotStatus = { Pending: 0, Indexed: 1, Failed: 2 } as const;
export type ScreenshotStatus = (typeof ScreenshotStatus)[keyof typeof ScreenshotStatus];

export interface ScreenshotRow {
  id: number;
  /** Media library id. Null for images shared in from another app. */
  asset_id: string | null;
  uri: string;
  /** Milliseconds since 1970. */
  taken_at: number;
  width: number;
  height: number;
  byte_size: number;
  /** 64-bit perceptual hash as 16 hex digits. */
  phash: string | null;
  text: string;
  category: Category;
  is_favorite: 0 | 1;
  status: ScreenshotStatus;
}
