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
  /**
   * Moves everything out of the write-ahead log and cuts it to nothing, so that text deleted before
   * is in no file of the database any more.
   */
  emptyLog(): Promise<void>;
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

/**
 * `OnlyInCloud`: iOS did not hand over the image, usually because it moved it to iCloud. It is tried
 * again after each start of the app.
 */
export const ScreenshotStatus = { Pending: 0, Indexed: 1, Failed: 2, OnlyInCloud: 3 } as const;
export type ScreenshotStatus = (typeof ScreenshotStatus)[keyof typeof ScreenshotStatus];

export interface ScreenshotRow {
  id: number;
  /** Media library id. Null for images shared in from another app. */
  asset_id: string | null;
  uri: string;
  /** Milliseconds since 1970. */
  taken_at: number;
  modified_at: number;
  width: number;
  height: number;
  byte_size: number;
  /** 64-bit perceptual hash as 16 hex digits. */
  phash: string | null;
  text: string;
  category: Category;
  is_favorite: 0 | 1;
  status: ScreenshotStatus;
  /**
   * 0 when the app cannot see this image now, because the person limited photo access or took out the
   * memory card. Lists must leave such rows out. They are kept, so that tags and reminders are still
   * there when the image comes back.
   */
  is_available: 0 | 1;
}
