import { describe, expect, it } from "bun:test";
import { sql } from "drizzle-orm";

import { createTestDatabase } from "../test/resources.js";
import { authors, playlists, playlistSections, profiles, videos } from "./schema.js";

describe("database schema", () => {
  it("creates only the application tables", async () => {
    const database = await createTestDatabase();

    const tables = database.orm
      .all<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
      .map(({ name }) => name)
      .filter((name) => !name.startsWith("__drizzle") && name !== "sqlite_sequence");
    expect(tables).toEqual([
      "auth_credentials",
      "auth_login_attempts",
      "auth_sessions",
      "authors",
      "chapters",
      "conversions",
      "playlist_authors",
      "playlist_sections",
      "playlists",
      "profile_settings",
      "profile_unlock_attempts",
      "profiles",
      "progress",
      "video_authors",
      "videos",
    ]);
  });

  it("keeps playlist sections and normalized authors consistent", async () => {
    const database = await createTestDatabase();
    const { orm } = database;
    orm
      .insert(playlists)
      .values([
        { id: "playlist-a", path: "A", title: "A", sort_order: 0 },
        { id: "playlist-b", path: "B", title: "B", sort_order: 1 },
      ])
      .run();
    orm
      .insert(playlistSections)
      .values({
        id: "section-a",
        playlist_id: "playlist-a",
        path: "A/Section",
        title: "Section",
        sort_order: 0,
      })
      .run();

    const video = {
      id: "video-a",
      path: "B/Video.mp4",
      playlist_id: "playlist-b",
      playlist_section_id: "section-a",
      title: "Video",
      sort_order: 0,
      duration_seconds: 60,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    };

    expect(() => orm.insert(videos).values(video).run()).toThrow("FOREIGN KEY");

    orm
      .insert(authors)
      .values({ id: "author-a", name: "Example Author", normalized_name: "example author" })
      .run();
    expect(() =>
      orm
        .insert(authors)
        .values({ id: "author-b", name: "EXAMPLE AUTHOR", normalized_name: "example author" })
        .run(),
    ).toThrow("UNIQUE");
  });

  it("allows one admin profile and requires its password", async () => {
    const { orm } = await createTestDatabase();
    const now = new Date().toISOString();
    const admin = {
      name: "Admin",
      role: "admin" as const,
      sort_order: 0,
      created_at: now,
      updated_at: now,
    };

    expect(() =>
      orm
        .insert(profiles)
        .values({ ...admin, id: "a" })
        .run(),
    ).toThrow("CHECK");
    orm
      .insert(profiles)
      .values({ ...admin, id: "a", password_hash: "hash" })
      .run();
    expect(() =>
      orm
        .insert(profiles)
        .values({ ...admin, id: "b", password_hash: "hash" })
        .run(),
    ).toThrow("UNIQUE");
  });
});
