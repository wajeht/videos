import type { Knex } from "knex";
import { z } from "zod";

import type { VideoSearchEntry } from "./video-search.js";

export interface FilterCountRow {
  name: string;
  count: number;
}

export type LibraryFacetScope = "videos" | "playlists";

export interface LibraryCatalogRepository {
  listSearchEntries(): Promise<VideoSearchEntry[]>;
  countVideos(): Promise<number>;
  listAuthors(scope: LibraryFacetScope): Promise<FilterCountRow[]>;
  listTags(scope: LibraryFacetScope): Promise<FilterCountRow[]>;
}

interface SearchEntryRow {
  id: string;
  title: string;
  description: string;
  tags_json: string;
  authors_json: string;
  playlist_title: string | null;
  playlist_description: string | null;
  playlist_tags_json: string | null;
  playlist_authors_json: string;
}

const stringListSchema = z.array(z.string());

function stringList(value: string | null): string[] {
  return stringListSchema.parse(JSON.parse(value ?? "[]"));
}

export function authorNamesSql(
  table: "video_authors" | "playlist_authors",
  key: "video_id" | "playlist_id",
  owner: "videos.id" | "videos.playlist_id" | "playlists.id",
): string {
  return `
    (
      SELECT json_group_array(name)
      FROM (
        SELECT authors.name
        FROM ${table}
        JOIN authors ON authors.id = ${table}.author_id
        WHERE ${table}.${key} = ${owner}
        ORDER BY ${table}.sort_order
      )
    )
  `;
}

export function orderByLibraryPosition(queryBuilder: Knex.QueryBuilder): void {
  queryBuilder
    .orderByRaw("videos.playlist_id IS NOT NULL")
    .orderBy("playlists.sort_order")
    .orderBy("videos.sort_order");
}

export function createLibraryCatalogRepository(database: Knex): LibraryCatalogRepository {
  return {
    async listSearchEntries() {
      const queryBuilder = database("videos")
        .leftJoin("playlists", "playlists.id", "videos.playlist_id")
        .select<SearchEntryRow[]>(
          "videos.id",
          "videos.title",
          "videos.description",
          "videos.tags_json",
          "playlists.title as playlist_title",
          "playlists.description as playlist_description",
          "playlists.tags_json as playlist_tags_json",
          database.raw(
            `${authorNamesSql("video_authors", "video_id", "videos.id")} AS authors_json`,
          ),
          database.raw(
            `${authorNamesSql("playlist_authors", "playlist_id", "videos.playlist_id")} AS playlist_authors_json`,
          ),
        );
      orderByLibraryPosition(queryBuilder);
      const rows: SearchEntryRow[] = await queryBuilder;
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        document: {
          title: row.title,
          description: row.description,
          authors: [...stringList(row.authors_json), ...stringList(row.playlist_authors_json)],
          playlistTitle: row.playlist_title,
          playlistDescription: row.playlist_description,
          tags: [...stringList(row.tags_json), ...stringList(row.playlist_tags_json)],
        },
      }));
    },

    async countVideos() {
      const row = await database("videos")
        .count({ video_count: "id" })
        .first<{ video_count?: number | string }>();
      return Number(row?.video_count ?? 0);
    },

    async listAuthors(scope) {
      if (scope === "playlists") {
        return database("playlist_authors")
          .join("authors", "authors.id", "playlist_authors.author_id")
          .join("videos", "videos.playlist_id", "playlist_authors.playlist_id")
          .select<FilterCountRow[]>(database.raw("MIN(authors.name) as name"))
          .countDistinct("playlist_authors.playlist_id as count")
          .groupByRaw("authors.name COLLATE NOCASE")
          .orderByRaw("authors.name COLLATE NOCASE");
      }
      return database
        .from(
          database
            .select("authors.name", "video_authors.video_id")
            .from("video_authors")
            .join("authors", "authors.id", "video_authors.author_id")
            .unionAll(
              database
                .select("authors.name", "videos.id as video_id")
                .from("playlist_authors")
                .join("authors", "authors.id", "playlist_authors.author_id")
                .join("videos", "videos.playlist_id", "playlist_authors.playlist_id"),
            )
            .as("effective_authors"),
        )
        .select<FilterCountRow[]>(database.raw("MIN(name) as name"))
        .countDistinct("video_id as count")
        .groupByRaw("name COLLATE NOCASE")
        .orderByRaw("name COLLATE NOCASE");
    },

    async listTags(scope) {
      if (scope === "playlists") {
        return database("playlists")
          .join("videos", "videos.playlist_id", "playlists.id")
          .joinRaw("JOIN json_each(playlists.tags_json) AS playlist_tag")
          .select<FilterCountRow[]>(database.raw("MIN(playlist_tag.value) as name"))
          .countDistinct("playlists.id as count")
          .groupByRaw("playlist_tag.value COLLATE NOCASE")
          .orderByRaw("playlist_tag.value COLLATE NOCASE");
      }
      return database
        .from(
          database
            .select("video_tag.value as name", "videos.id as video_id")
            .from("videos")
            .joinRaw("JOIN json_each(videos.tags_json) AS video_tag")
            .unionAll(
              database
                .select("playlist_tag.value as name", "videos.id as video_id")
                .from("videos")
                .join("playlists", "playlists.id", "videos.playlist_id")
                .joinRaw("JOIN json_each(playlists.tags_json) AS playlist_tag"),
            )
            .as("effective_tags"),
        )
        .select<FilterCountRow[]>(database.raw("MIN(name) as name"))
        .countDistinct("video_id as count")
        .groupByRaw("name COLLATE NOCASE")
        .orderByRaw("name COLLATE NOCASE");
    },
  };
}
