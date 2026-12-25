import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const playlists = sqliteTable(
  "playlists",
  {
    id: text().primaryKey(),
    path: text().notNull().unique(),
    title: text().notNull(),
    description: text().notNull().default(""),
    tags_json: text().notNull().default("[]"),
    cover_path: text(),
    source_provider: text(),
    source_url: text(),
    sort_order: integer().notNull(),
  },
  (table) => [
    check(
      "playlists_source_check",
      sql`(${table.source_provider} IS NULL) = (${table.source_url} IS NULL)`,
    ),
  ],
);

export const playlistSections = sqliteTable(
  "playlist_sections",
  {
    id: text().primaryKey(),
    playlist_id: text()
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    path: text().notNull().unique(),
    title: text().notNull(),
    sort_order: integer().notNull(),
  },
  (table) => [
    unique("playlist_sections_id_playlist_unique").on(table.id, table.playlist_id),
    index("playlist_sections_sort_idx").on(table.playlist_id, table.sort_order),
  ],
);

export const videos = sqliteTable(
  "videos",
  {
    id: text().primaryKey(),
    path: text().notNull().unique(),
    playlist_id: text().references(() => playlists.id, { onDelete: "cascade" }),
    playlist_section_id: text(),
    title: text().notNull(),
    description: text().notNull().default(""),
    tags_json: text().notNull().default("[]"),
    source_provider: text(),
    source_url: text(),
    sort_order: integer().notNull(),
    duration_seconds: real().notNull(),
    size_bytes: integer().notNull(),
    container: text().notNull(),
    video_codec: text().notNull(),
    audio_codec: text(),
    browser_compatible: integer({ mode: "boolean" }).notNull().default(false),
    modified_at: text().notNull(),
  },
  (table) => [
    foreignKey({
      name: "videos_playlist_section_fk",
      columns: [table.playlist_section_id, table.playlist_id],
      foreignColumns: [playlistSections.id, playlistSections.playlist_id],
    }).onDelete("cascade"),
    check(
      "videos_section_playlist_check",
      sql`${table.playlist_section_id} IS NULL OR ${table.playlist_id} IS NOT NULL`,
    ),
    check(
      "videos_source_check",
      sql`(${table.source_provider} IS NULL) = (${table.source_url} IS NULL)`,
    ),
    index("videos_playlist_sort_idx").on(table.playlist_id, table.sort_order),
  ],
);

export const authors = sqliteTable("authors", {
  id: text().primaryKey(),
  name: text().notNull(),
  normalized_name: text().notNull().unique(),
});

export const playlistAuthors = sqliteTable(
  "playlist_authors",
  {
    playlist_id: text()
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    author_id: text()
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    sort_order: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.playlist_id, table.author_id] })],
);

export const videoAuthors = sqliteTable(
  "video_authors",
  {
    video_id: text()
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    author_id: text()
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    sort_order: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.video_id, table.author_id] })],
);

export const chapters = sqliteTable(
  "chapters",
  {
    id: text().primaryKey(),
    video_id: text()
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    title: text().notNull(),
    start_seconds: integer().notNull(),
    sort_order: integer().notNull(),
  },
  (table) => [
    unique("chapters_video_start_unique").on(table.video_id, table.start_seconds),
    index("chapters_video_sort_idx").on(table.video_id, table.sort_order),
  ],
);

export const profiles = sqliteTable(
  "profiles",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    role: text({ enum: ["admin", "member"] })
      .notNull()
      .default("member"),
    password_hash: text(),
    sort_order: integer().notNull(),
    created_at: text().notNull(),
    updated_at: text().notNull(),
  },
  (table) => [
    check("profiles_role_check", sql`${table.role} IN ('admin', 'member')`),
    check(
      "profiles_admin_password_check",
      sql`${table.role} != 'admin' OR ${table.password_hash} IS NOT NULL`,
    ),
    uniqueIndex("profiles_single_admin")
      .on(table.role)
      .where(sql`${table.role} = 'admin'`),
  ],
);

export const progress = sqliteTable(
  "progress",
  {
    profile_id: text()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    video_id: text()
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    position_seconds: real().notNull().default(0),
    completed: integer({ mode: "boolean" }).notNull().default(false),
    updated_at: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.profile_id, table.video_id] }),
    index("progress_updated_idx").on(table.profile_id, table.updated_at),
  ],
);

export const conversions = sqliteTable(
  "conversions",
  {
    video_id: text()
      .primaryKey()
      .references(() => videos.id, { onDelete: "cascade" }),
    status: text({ enum: ["queued", "converting", "ready", "failed"] }).notNull(),
    progress: real().notNull().default(0),
    error: text(),
  },
  (table) => [
    check(
      "conversions_status_check",
      sql`${table.status} IN ('queued', 'converting', 'ready', 'failed')`,
    ),
    index("conversions_status_idx").on(table.status),
  ],
);

export const profileSettings = sqliteTable(
  "profile_settings",
  {
    profile_id: text()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    key: text().notNull(),
    value: text().notNull(),
    updated_at: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.profile_id, table.key] })],
);

export const authCredentials = sqliteTable(
  "auth_credentials",
  {
    id: integer().primaryKey(),
    password_hash: text().notNull(),
  },
  (table) => [check("auth_credentials_single_row_check", sql`${table.id} = 1`)],
);

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    session_key: text().primaryKey(),
    profile_id: text().references(() => profiles.id, { onDelete: "set null" }),
    profile_selection_key: text(),
    created_at: integer().notNull(),
    active_at: integer().notNull(),
  },
  (table) => [
    index("auth_sessions_profile_idx").on(table.profile_id),
    index("auth_sessions_created_at_idx").on(table.created_at),
    index("auth_sessions_active_at_idx").on(table.active_at),
  ],
);

export const authLoginAttempts = sqliteTable(
  "auth_login_attempts",
  {
    client_key: text().primaryKey(),
    failures: integer().notNull(),
    reset_at: integer().notNull(),
  },
  (table) => [index("auth_login_attempts_reset_at_idx").on(table.reset_at)],
);

export const profileUnlockAttempts = sqliteTable(
  "profile_unlock_attempts",
  {
    profile_id: text()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    client_key: text().notNull(),
    failures: integer().notNull(),
    reset_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.profile_id, table.client_key] }),
    index("profile_unlock_attempts_reset_idx").on(table.reset_at),
  ],
);
