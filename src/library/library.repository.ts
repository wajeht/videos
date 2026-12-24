import type { Knex } from "knex";

import { createLibraryCatalog, type LibraryCatalog } from "./library-catalog.js";
import {
  authorNamesSql,
  createLibraryCatalogRepository,
  orderByLibraryPosition,
  type FilterCountRow,
  type LibraryFacetScope,
} from "./library-catalog.repository.js";

export interface PlaylistRow {
  id: string;
  title: string;
  description: string;
  tags_json: string;
  cover_path: string | null;
  source_provider: string | null;
  source_url: string | null;
  authors_json: string;
  video_count: number;
  completed_count: number;
  total_duration: number;
  next_video_id: string;
  first_video_id: string | null;
}

export interface VideoRow {
  id: string;
  path: string;
  playlist_id: string | null;
  playlist_title: string | null;
  playlist_description: string | null;
  playlist_tags_json: string | null;
  playlist_authors_json: string;
  playlist_section_id: string | null;
  playlist_section_title: string | null;
  title: string;
  description: string;
  tags_json: string;
  authors_json: string;
  source_provider: string | null;
  source_url: string | null;
  duration_seconds: number;
  browser_compatible: number;
  video_codec: string;
  audio_codec: string | null;
  container: string;
  position_seconds: number | null;
  completed: number | null;
  progress_updated_at: string | null;
  sort_order: number;
  playlist_section_sort_order: number | null;
}

export type PlaylistVideoRow = Pick<
  VideoRow,
  | "id"
  | "playlist_id"
  | "playlist_section_id"
  | "playlist_section_title"
  | "title"
  | "duration_seconds"
  | "position_seconds"
  | "completed"
>;

export interface ChapterRow {
  id: string;
  video_id: string;
  title: string;
  start_seconds: number;
  sort_order: number;
}

export interface VideoFilters {
  query?: string;
  author?: string[];
  tag?: string[];
}

export interface VideoPagination {
  limit: number;
  offset: number;
}

export interface VideoSearchPage {
  videos: VideoRow[];
  total: number;
}

export interface LibraryRepository {
  listVideos(filters?: VideoFilters, pagination?: VideoPagination): Promise<VideoRow[]>;
  searchVideos(
    filters: VideoFilters & { query: string },
    pagination: VideoPagination,
  ): Promise<VideoSearchPage>;
  countVideos(filters?: VideoFilters): Promise<number>;
  listPlaylists(filters?: VideoFilters): Promise<PlaylistRow[]>;
  listAuthors(scope?: LibraryFacetScope): Promise<readonly FilterCountRow[]>;
  listTags(scope?: LibraryFacetScope): Promise<readonly FilterCountRow[]>;
  listContinueWatching(): Promise<VideoRow[]>;
  findPlaylist(playlistId: string): Promise<PlaylistRow | undefined>;
  listPlaylistVideos(playlistId: string): Promise<PlaylistVideoRow[]>;
  findVideo(videoId: string): Promise<VideoRow | undefined>;
  listVideoChapters(videoId: string): Promise<ChapterRow[]>;
}

const videoSelect = [
  "videos.id",
  "videos.path",
  "videos.playlist_id",
  "playlists.title as playlist_title",
  "playlists.description as playlist_description",
  "playlists.tags_json as playlist_tags_json",
  "videos.playlist_section_id",
  "playlist_sections.title as playlist_section_title",
  "videos.title",
  "videos.description",
  "videos.tags_json",
  "videos.source_provider",
  "videos.source_url",
  "videos.duration_seconds",
  "videos.browser_compatible",
  "videos.video_codec",
  "videos.audio_codec",
  "videos.container",
  "progress.position_seconds",
  "progress.completed",
  "progress.updated_at as progress_updated_at",
  "videos.sort_order",
  "playlist_sections.sort_order as playlist_section_sort_order",
];

function hasVideoFilters({ author, tag }: VideoFilters): boolean {
  return Boolean(author?.length || tag?.length);
}

export function createLibraryApiRepository(
  database: Knex,
  profileId: string,
  catalog: LibraryCatalog = createLibraryCatalog(createLibraryCatalogRepository(database)),
): LibraryRepository {
  const videoAuthorsJson = database.raw(
    `${authorNamesSql("video_authors", "video_id", "videos.id")} AS authors_json`,
  );
  const playlistAuthorsJson = database.raw(
    `${authorNamesSql("playlist_authors", "playlist_id", "videos.playlist_id")} AS playlist_authors_json`,
  );

  function createVideosQuery() {
    return database<VideoRow>("videos")
      .leftJoin("playlists", "playlists.id", "videos.playlist_id")
      .leftJoin("playlist_sections", "playlist_sections.id", "videos.playlist_section_id")
      .leftJoin("progress", (join) => {
        join.on("progress.video_id", "videos.id").andOnVal("progress.profile_id", profileId);
      })
      .select([...videoSelect, videoAuthorsJson, playlistAuthorsJson]);
  }

  function createPlaylistsQuery() {
    return database<PlaylistRow>("playlists")
      .leftJoin("videos", "videos.playlist_id", "playlists.id")
      .leftJoin("progress", (join) => {
        join.on("progress.video_id", "videos.id").andOnVal("progress.profile_id", profileId);
      })
      .select(
        "playlists.id",
        "playlists.title",
        "playlists.description",
        "playlists.tags_json",
        "playlists.cover_path",
        "playlists.source_provider",
        "playlists.source_url",
        database.raw(
          `${authorNamesSql("playlist_authors", "playlist_id", "playlists.id")} AS authors_json`,
        ),
        // The progress join matches at most one row per video, so plain counts are exact.
        database.raw("COUNT(videos.id) as video_count"),
        database.raw(
          "COUNT(CASE WHEN progress.completed = 1 THEN videos.id END) as completed_count",
        ),
        database.raw("COALESCE(SUM(videos.duration_seconds), 0) as total_duration"),
        database.raw(
          `
          COALESCE(
            (
              SELECT candidate.id
              FROM videos AS candidate
              LEFT JOIN progress AS candidate_progress ON candidate_progress.video_id = candidate.id
                AND candidate_progress.profile_id = ?
              WHERE candidate.playlist_id = playlists.id
                AND COALESCE(candidate_progress.completed, 0) = 0
              ORDER BY candidate.sort_order
              LIMIT 1
            ),
            (
              SELECT candidate.id
              FROM videos AS candidate
              WHERE candidate.playlist_id = playlists.id
              ORDER BY candidate.sort_order
              LIMIT 1
            )
          ) AS next_video_id
        `,
          [profileId],
        ),
        database.raw(`
          (
            SELECT candidate.id
            FROM videos AS candidate
            WHERE candidate.playlist_id = playlists.id
            ORDER BY candidate.sort_order
            LIMIT 1
          ) AS first_video_id
        `),
      )
      .groupBy("playlists.id")
      .havingRaw("COUNT(videos.id) > 0");
  }

  function applyVideoFilters(
    queryBuilder: Knex.QueryBuilder,
    { query, author, tag }: VideoFilters = {},
  ): void {
    if (author?.length) {
      const placeholders = author.map(() => "?").join(", ");
      queryBuilder.where((where) => {
        where
          .whereExists(
            database("video_authors")
              .join("authors", "authors.id", "video_authors.author_id")
              .select(database.raw("1"))
              .whereRaw("video_authors.video_id = videos.id")
              .whereRaw(`authors.name COLLATE NOCASE IN (${placeholders})`, author),
          )
          .orWhereExists(
            database("playlist_authors")
              .join("authors", "authors.id", "playlist_authors.author_id")
              .select(database.raw("1"))
              .whereRaw("playlist_authors.playlist_id = videos.playlist_id")
              .whereRaw(`authors.name COLLATE NOCASE IN (${placeholders})`, author),
          );
      });
    }
    if (tag?.length) {
      const placeholders = tag.map(() => "?").join(", ");
      queryBuilder.where((where) => {
        where
          .whereRaw(
            `EXISTS (SELECT 1 FROM json_each(videos.tags_json) WHERE value COLLATE NOCASE IN (${placeholders}))`,
            tag,
          )
          .orWhereRaw(
            `EXISTS (SELECT 1 FROM json_each(playlists.tags_json) WHERE value COLLATE NOCASE IN (${placeholders}))`,
            tag,
          );
      });
    }
    if (query) {
      const search = `%${query}%`;
      queryBuilder.where((where) => {
        where
          .whereLike("videos.title", search)
          .orWhereLike("videos.description", search)
          .orWhereLike("videos.tags_json", search)
          .orWhereLike("playlists.title", search)
          .orWhereLike("playlists.description", search)
          .orWhereLike("playlists.tags_json", search)
          .orWhereExists(
            database("video_authors")
              .join("authors", "authors.id", "video_authors.author_id")
              .select(database.raw("1"))
              .whereRaw("video_authors.video_id = videos.id")
              .whereLike("authors.name", search),
          )
          .orWhereExists(
            database("playlist_authors")
              .join("authors", "authors.id", "playlist_authors.author_id")
              .select(database.raw("1"))
              .whereRaw("playlist_authors.playlist_id = videos.playlist_id")
              .whereLike("authors.name", search),
          );
      });
    }
  }

  return {
    async listVideos(filters = {}, pagination) {
      const queryBuilder = createVideosQuery();
      orderByLibraryPosition(queryBuilder);
      applyVideoFilters(queryBuilder, filters);
      if (pagination) queryBuilder.limit(pagination.limit).offset(pagination.offset);
      return queryBuilder;
    },

    async searchVideos({ query, ...filters }, pagination) {
      const index = await catalog.searchIndex();
      let ids = index.search(query);
      if (ids.length > 0 && hasVideoFilters(filters)) {
        const filtered = database("videos")
          .leftJoin("playlists", "playlists.id", "videos.playlist_id")
          .select<Array<{ id: string }>>("videos.id");
        applyVideoFilters(filtered, filters);
        const rows: Array<{ id: string }> = await filtered;
        const allowed = new Set(rows.map((row) => row.id));
        ids = ids.filter((id) => allowed.has(id));
      }
      const pageIds = ids.slice(pagination.offset, pagination.offset + pagination.limit);
      if (pageIds.length === 0) return { videos: [], total: ids.length };
      const rows: VideoRow[] = await createVideosQuery().whereIn("videos.id", pageIds);
      const rowsById = new Map(rows.map((row) => [row.id, row]));
      return {
        videos: pageIds.flatMap((id) => rowsById.get(id) ?? []),
        total: ids.length,
      };
    },

    async countVideos(filters = {}) {
      if (!filters.query && !hasVideoFilters(filters)) return catalog.countVideos();
      const queryBuilder = database("videos")
        .leftJoin("playlists", "playlists.id", "videos.playlist_id")
        .countDistinct({ video_count: "videos.id" });
      applyVideoFilters(queryBuilder, filters);
      const row = await queryBuilder.first<{ video_count?: number | string }>();
      return Number(row?.video_count ?? 0);
    },

    listPlaylists({ query, author, tag } = {}) {
      const queryBuilder = createPlaylistsQuery().orderBy("playlists.sort_order");
      if (author?.length) {
        const placeholders = author.map(() => "?").join(", ");
        queryBuilder.whereExists(
          database("playlist_authors")
            .join("authors", "authors.id", "playlist_authors.author_id")
            .select(database.raw("1"))
            .whereRaw("playlist_authors.playlist_id = playlists.id")
            .whereRaw(`authors.name COLLATE NOCASE IN (${placeholders})`, author),
        );
      }
      if (tag?.length) {
        const placeholders = tag.map(() => "?").join(", ");
        queryBuilder.whereRaw(
          `EXISTS (SELECT 1 FROM json_each(playlists.tags_json) WHERE value COLLATE NOCASE IN (${placeholders}))`,
          tag,
        );
      }
      if (query) {
        const search = `%${query}%`;
        queryBuilder.where((where) => {
          where
            .whereLike("playlists.title", search)
            .orWhereLike("playlists.description", search)
            .orWhereLike("playlists.tags_json", search)
            .orWhereExists(
              database("playlist_authors")
                .join("authors", "authors.id", "playlist_authors.author_id")
                .select(database.raw("1"))
                .whereRaw("playlist_authors.playlist_id = playlists.id")
                .whereLike("authors.name", search),
            );
        });
      }
      return queryBuilder;
    },

    listAuthors: (scope = "videos") => catalog.listAuthors(scope),

    listTags: (scope = "videos") => catalog.listTags(scope),

    listContinueWatching() {
      return createVideosQuery()
        .where("progress.position_seconds", ">", 0)
        .where("progress.completed", false)
        .orderBy("progress.updated_at", "desc")
        .limit(12);
    },

    findPlaylist(playlistId) {
      return createPlaylistsQuery().where("playlists.id", playlistId).first();
    },

    listPlaylistVideos(playlistId) {
      return database<PlaylistVideoRow>("videos")
        .leftJoin("playlist_sections", "playlist_sections.id", "videos.playlist_section_id")
        .leftJoin("progress", (join) => {
          join.on("progress.video_id", "videos.id").andOnVal("progress.profile_id", profileId);
        })
        .select(
          "videos.id",
          "videos.playlist_id",
          "videos.playlist_section_id",
          "playlist_sections.title as playlist_section_title",
          "videos.title",
          "videos.duration_seconds",
          "progress.position_seconds",
          "progress.completed",
        )
        .where("videos.playlist_id", playlistId)
        .orderBy("videos.sort_order");
    },

    findVideo(videoId) {
      return createVideosQuery().where("videos.id", videoId).first();
    },

    listVideoChapters(videoId) {
      return database<ChapterRow>("chapters")
        .where({ video_id: videoId })
        .orderBy("sort_order")
        .select("id", "video_id", "title", "start_seconds", "sort_order");
    },
  };
}
