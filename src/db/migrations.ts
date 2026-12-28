import type { Database } from './types';

/**
 * Schema history. Entry N upgrades version N to N + 1. Never edit an entry that has been merged:
 * add a new one, because installed apps have already run the old ones.
 */
export const MIGRATIONS: readonly string[] = [
  `
  -- AUTOINCREMENT: ids are never reused, because the native queue may still hold old ones.
  CREATE TABLE screenshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id TEXT UNIQUE,
    uri TEXT NOT NULL,
    taken_at INTEGER NOT NULL,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    byte_size INTEGER NOT NULL DEFAULT 0,
    phash TEXT,
    text TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'other',
    category_reason TEXT,
    category_is_manual INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 0,
    rules_version INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX screenshots_taken ON screenshots (taken_at DESC, id DESC);
  CREATE INDEX screenshots_category ON screenshots (category, taken_at DESC);
  CREATE INDEX screenshots_pending ON screenshots (id) WHERE status = 0;
  CREATE INDEX screenshots_favorite ON screenshots (taken_at DESC) WHERE is_favorite = 1;

  CREATE VIRTUAL TABLE screenshots_fts USING fts5 (
    text, content = 'screenshots', content_rowid = 'id', prefix = '2 3',
    tokenize = 'unicode61 remove_diacritics 2'
  );
  INSERT INTO screenshots_fts (screenshots_fts, rank) VALUES ('secure-delete', 1);
  CREATE TRIGGER screenshots_fts_insert AFTER INSERT ON screenshots BEGIN
    INSERT INTO screenshots_fts (rowid, text) VALUES (new.id, new.text);
  END;
  CREATE TRIGGER screenshots_fts_delete AFTER DELETE ON screenshots BEGIN
    INSERT INTO screenshots_fts (screenshots_fts, rowid, text) VALUES ('delete', old.id, old.text);
  END;
  CREATE TRIGGER screenshots_fts_update AFTER UPDATE OF text ON screenshots
  WHEN old.text <> new.text BEGIN
    INSERT INTO screenshots_fts (screenshots_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO screenshots_fts (rowid, text) VALUES (new.id, new.text);
  END;

  CREATE TABLE entities (
    id INTEGER PRIMARY KEY,
    screenshot_id INTEGER NOT NULL REFERENCES screenshots (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    value TEXT NOT NULL,
    label TEXT NOT NULL
  );
  CREATE INDEX entities_screenshot ON entities (screenshot_id);
  CREATE INDEX entities_kind ON entities (kind, value);

  CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
  CREATE TABLE screenshot_tags (
    screenshot_id INTEGER NOT NULL REFERENCES screenshots (id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
    PRIMARY KEY (screenshot_id, tag_id)
  ) WITHOUT ROWID;
  CREATE INDEX screenshot_tags_tag ON screenshot_tags (tag_id);

  CREATE TABLE collections (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE collection_items (
    collection_id INTEGER NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    screenshot_id INTEGER NOT NULL REFERENCES screenshots (id) ON DELETE CASCADE,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (collection_id, screenshot_id)
  ) WITHOUT ROWID;
  CREATE INDEX collection_items_screenshot ON collection_items (screenshot_id);

  CREATE TABLE reminders (
    id INTEGER PRIMARY KEY,
    screenshot_id INTEGER NOT NULL REFERENCES screenshots (id) ON DELETE CASCADE,
    fire_at INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    notification_id TEXT,
    is_done INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX reminders_screenshot ON reminders (screenshot_id);
  CREATE INDEX reminders_due ON reminders (fire_at) WHERE is_done = 0;

  CREATE TABLE cleanup_dismissals (
    screenshot_id INTEGER NOT NULL REFERENCES screenshots (id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    PRIMARY KEY (screenshot_id, reason)
  ) WITHOUT ROWID;

  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  `,
  `
  -- Finds texts that still have to be sorted without going through the whole library.
  CREATE INDEX screenshots_unsorted ON screenshots (rules_version) WHERE status = 1;
  `,
  `
  ALTER TABLE screenshots ADD COLUMN modified_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE screenshots ADD COLUMN is_available INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE screenshots ADD COLUMN volume TEXT NOT NULL DEFAULT '';
  CREATE INDEX screenshots_unavailable ON screenshots (id) WHERE is_available = 0;
  CREATE INDEX screenshots_only_in_cloud ON screenshots (id) WHERE status = 3;
  `,
];

export class DatabaseTooNewError extends Error {
  constructor(found: number, supported: number) {
    super(`Database version ${found} is newer than this app supports (${supported}).`);
    this.name = 'DatabaseTooNewError';
  }
}

/** Upgrades to the newest schema. Each step commits together with its version number, or not at all. */
export async function migrate(
  db: Database,
  migrations: readonly string[] = MIGRATIONS,
): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  const current = row?.user_version ?? 0;
  if (current > migrations.length) throw new DatabaseTooNewError(current, migrations.length);
  for (const [offset, sql] of migrations.slice(current).entries()) {
    await db.write(async (tx) => {
      await tx.execAsync(`${sql}\nPRAGMA user_version = ${current + offset + 1};`);
    });
  }
}
