import { eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import type { DatabaseConnection } from "../db/db.js";
import { authors, playlistAuthors, playlists, videoAuthors, videos } from "../db/schema.js";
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

const stringListSchema = z.array(z.string());

function stringList(value: string | null): string[] {
  return stringListSchema.parse(JSON.parse(value ?? "[]"));
}

/** Links the authors of a video or playlist to the column that identifies it in the outer query. */
export interface AuthorSource {
  relation: typeof videoAuthors | typeof playlistAuthors;
  key: SQLiteColumn;
  owner: SQLiteColumn;
}

export const authorsOfVideo: AuthorSource = {
  relation: videoAuthors,
  key: videoAuthors.video_id,
  owner: videos.id,
};

export const authorsOfVideoPlaylist: AuthorSource = {
  relation: playlistAuthors,
  key: playlistAuthors.playlist_id,
  owner: videos.playlist_id,
};

export const authorsOfPlaylist: AuthorSource = {
  relation: playlistAuthors,
  key: playlistAuthors.playlist_id,
  owner: playlists.id,
};

export function authorNamesJson({ relation, key, owner }: AuthorSource): SQL<string> {
  return sql`(
    SELECT json_group_array(name)
    FROM (
      SELECT ${authors.name}
      FROM ${relation}
      JOIN ${authors} ON ${authors.id} = ${relation.author_id}
      WHERE ${key} = ${owner}
      ORDER BY ${relation.sort_order}
    )
  )`;
}

export const libraryPosition = [
  isNotNull(videos.playlist_id),
  playlists.sort_order,
  videos.sort_order,
];

export function createLibraryCatalogRepository(
  database: DatabaseConnection,
): LibraryCatalogRepository {
  return {
    async listSearchEntries() {
      return database
        .select({
          id: videos.id,
          title: videos.title,
          description: videos.description,
          tags: videos.tags_json,
          authors: authorNamesJson(authorsOfVideo),
          playlistTitle: playlists.title,
          playlistDescription: playlists.description,
          playlistTags: playlists.tags_json,
          playlistAuthors: authorNamesJson(authorsOfVideoPlaylist),
        })
        .from(videos)
        .leftJoin(playlists, eq(playlists.id, videos.playlist_id))
        .orderBy(...libraryPosition)
        .all()
        .map((row) => ({
          id: row.id,
          title: row.title,
          document: {
            title: row.title,
            description: row.description,
            authors: [...stringList(row.authors), ...stringList(row.playlistAuthors)],
            playlistTitle: row.playlistTitle,
            playlistDescription: row.playlistDescription,
            tags: [...stringList(row.tags), ...stringList(row.playlistTags)],
          },
        }));
    },

    async countVideos() {
      return database.$count(videos);
    },

    async listAuthors(scope) {
      if (scope === "playlists") {
        return database.all<FilterCountRow>(sql`
          SELECT MIN(authors.name) AS name, COUNT(DISTINCT playlist_authors.playlist_id) AS count
          FROM playlist_authors
          JOIN authors ON authors.id = playlist_authors.author_id
          JOIN videos ON videos.playlist_id = playlist_authors.playlist_id
          GROUP BY authors.name COLLATE NOCASE
          ORDER BY authors.name COLLATE NOCASE
        `);
      }
      return database.all<FilterCountRow>(sql`
        SELECT MIN(name) AS name, COUNT(DISTINCT video_id) AS count
        FROM (
          SELECT authors.name, video_authors.video_id
          FROM video_authors
          JOIN authors ON authors.id = video_authors.author_id
          UNION ALL
          SELECT authors.name, videos.id AS video_id
          FROM playlist_authors
          JOIN authors ON authors.id = playlist_authors.author_id
          JOIN videos ON videos.playlist_id = playlist_authors.playlist_id
        )
        GROUP BY name COLLATE NOCASE
        ORDER BY name COLLATE NOCASE
      `);
    },

    async listTags(scope) {
      if (scope === "playlists") {
        return database.all<FilterCountRow>(sql`
          SELECT MIN(playlist_tag.value) AS name, COUNT(DISTINCT playlists.id) AS count
          FROM playlists
          JOIN videos ON videos.playlist_id = playlists.id
          JOIN json_each(playlists.tags_json) AS playlist_tag
          GROUP BY playlist_tag.value COLLATE NOCASE
          ORDER BY playlist_tag.value COLLATE NOCASE
        `);
      }
      return database.all<FilterCountRow>(sql`
        SELECT MIN(name) AS name, COUNT(DISTINCT video_id) AS count
        FROM (
          SELECT video_tag.value AS name, videos.id AS video_id
          FROM videos
          JOIN json_each(videos.tags_json) AS video_tag
          UNION ALL
          SELECT playlist_tag.value AS name, videos.id AS video_id
          FROM videos
          JOIN playlists ON playlists.id = videos.playlist_id
          JOIN json_each(playlists.tags_json) AS playlist_tag
        )
        GROUP BY name COLLATE NOCASE
        ORDER BY name COLLATE NOCASE
      `);
    },
  };
}
