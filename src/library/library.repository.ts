import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  like,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import type { DatabaseConnection } from "../db/db.js";
import { authors, chapters, playlists, playlistSections, progress, videos } from "../db/schema.js";
import { createLibraryCatalog, type LibraryCatalog } from "./library-catalog.js";
import {
  authorNamesJson,
  authorsOfPlaylist,
  authorsOfVideo,
  authorsOfVideoPlaylist,
  createLibraryCatalogRepository,
  libraryPosition,
  type AuthorSource,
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
  browser_compatible: boolean;
  video_codec: string;
  audio_codec: string | null;
  container: string;
  position_seconds: number | null;
  completed: boolean | null;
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

export type ChapterRow = typeof chapters.$inferSelect;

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

const firstVideoId = sql<string>`(
  SELECT candidate.id
  FROM videos AS candidate
  WHERE candidate.playlist_id = ${playlists.id}
  ORDER BY candidate.sort_order
  LIMIT 1
)`;

function isAuthor(names: string[]): SQL {
  return sql`${authors.name} COLLATE NOCASE IN ${names}`;
}

function hasTag(tagsJson: SQLiteColumn, tags: string[]): SQL {
  return sql`EXISTS (SELECT 1 FROM json_each(${tagsJson}) WHERE value COLLATE NOCASE IN ${tags})`;
}

export function createLibraryApiRepository(
  database: DatabaseConnection,
  profileId: string,
  catalog: LibraryCatalog = createLibraryCatalog(createLibraryCatalogRepository(database)),
): LibraryRepository {
  const isProfileProgress = and(
    eq(progress.video_id, videos.id),
    eq(progress.profile_id, profileId),
  );

  function hasAuthor({ relation, key, owner }: AuthorSource, condition: SQL): SQL {
    return exists(
      database
        .select({ id: authors.id })
        .from(relation)
        .innerJoin(authors, eq(authors.id, relation.author_id))
        .where(and(eq(key, owner), condition)),
    );
  }

  function createVideosQuery() {
    return database
      .select({
        id: videos.id,
        path: videos.path,
        playlist_id: videos.playlist_id,
        playlist_title: playlists.title,
        playlist_description: playlists.description,
        playlist_tags_json: playlists.tags_json,
        playlist_authors_json: authorNamesJson(authorsOfVideoPlaylist),
        playlist_section_id: videos.playlist_section_id,
        playlist_section_title: playlistSections.title,
        title: videos.title,
        description: videos.description,
        tags_json: videos.tags_json,
        authors_json: authorNamesJson(authorsOfVideo),
        source_provider: videos.source_provider,
        source_url: videos.source_url,
        duration_seconds: videos.duration_seconds,
        browser_compatible: videos.browser_compatible,
        video_codec: videos.video_codec,
        audio_codec: videos.audio_codec,
        container: videos.container,
        position_seconds: progress.position_seconds,
        completed: progress.completed,
        progress_updated_at: progress.updated_at,
        sort_order: videos.sort_order,
        playlist_section_sort_order: playlistSections.sort_order,
      })
      .from(videos)
      .leftJoin(playlists, eq(playlists.id, videos.playlist_id))
      .leftJoin(playlistSections, eq(playlistSections.id, videos.playlist_section_id))
      .leftJoin(progress, isProfileProgress)
      .$dynamic();
  }

  function createPlaylistsQuery(condition: SQL | undefined) {
    const { id, title, description, tags_json, cover_path, source_provider, source_url } =
      getTableColumns(playlists);
    return database
      .select({
        id,
        title,
        description,
        tags_json,
        cover_path,
        source_provider,
        source_url,
        authors_json: authorNamesJson(authorsOfPlaylist),
        // The progress join matches at most one row per video, so plain counts are exact.
        video_count: count(videos.id),
        completed_count: sql<number>`COUNT(CASE WHEN ${progress.completed} THEN ${videos.id} END)`,
        total_duration: sql<number>`SUM(${videos.duration_seconds})`,
        next_video_id: sql<string>`COALESCE(
          (
            SELECT candidate.id
            FROM videos AS candidate
            LEFT JOIN progress AS candidate_progress ON candidate_progress.video_id = candidate.id
              AND candidate_progress.profile_id = ${profileId}
            WHERE candidate.playlist_id = ${playlists.id}
              AND COALESCE(candidate_progress.completed, 0) = 0
            ORDER BY candidate.sort_order
            LIMIT 1
          ),
          ${firstVideoId}
        )`,
        first_video_id: firstVideoId,
      })
      .from(playlists)
      .innerJoin(videos, eq(videos.playlist_id, playlists.id))
      .leftJoin(progress, isProfileProgress)
      .where(condition)
      .groupBy(playlists.id)
      .orderBy(playlists.sort_order);
  }

  function videoFilters({ query, author, tag }: VideoFilters): SQL | undefined {
    const search = `%${query}%`;
    return and(
      author?.length
        ? or(
            hasAuthor(authorsOfVideo, isAuthor(author)),
            hasAuthor(authorsOfVideoPlaylist, isAuthor(author)),
          )
        : undefined,
      tag?.length ? or(hasTag(videos.tags_json, tag), hasTag(playlists.tags_json, tag)) : undefined,
      query
        ? or(
            like(videos.title, search),
            like(videos.description, search),
            like(videos.tags_json, search),
            like(playlists.title, search),
            like(playlists.description, search),
            like(playlists.tags_json, search),
            hasAuthor(authorsOfVideo, like(authors.name, search)),
            hasAuthor(authorsOfVideoPlaylist, like(authors.name, search)),
          )
        : undefined,
    );
  }

  function playlistFilters({ query, author, tag }: VideoFilters): SQL | undefined {
    const search = `%${query}%`;
    return and(
      author?.length ? hasAuthor(authorsOfPlaylist, isAuthor(author)) : undefined,
      tag?.length ? hasTag(playlists.tags_json, tag) : undefined,
      query
        ? or(
            like(playlists.title, search),
            like(playlists.description, search),
            like(playlists.tags_json, search),
            hasAuthor(authorsOfPlaylist, like(authors.name, search)),
          )
        : undefined,
    );
  }

  return {
    async listVideos(filters = {}, pagination) {
      const videosQuery = createVideosQuery()
        .where(videoFilters(filters))
        .orderBy(...libraryPosition);
      if (pagination) videosQuery.limit(pagination.limit).offset(pagination.offset);
      return videosQuery.all();
    },

    async searchVideos({ query, ...filters }, pagination) {
      const index = await catalog.searchIndex();
      let ids = index.search(query);
      const condition = videoFilters(filters);
      if (ids.length > 0 && condition) {
        const rows = database
          .select({ id: videos.id })
          .from(videos)
          .leftJoin(playlists, eq(playlists.id, videos.playlist_id))
          .where(condition)
          .all();
        const allowed = new Set(rows.map((row) => row.id));
        ids = ids.filter((id) => allowed.has(id));
      }
      const pageIds = ids.slice(pagination.offset, pagination.offset + pagination.limit);
      if (pageIds.length === 0) return { videos: [], total: ids.length };
      const rows = createVideosQuery().where(inArray(videos.id, pageIds)).all();
      const rowsById = new Map(rows.map((row) => [row.id, row]));
      return {
        videos: pageIds.flatMap((id) => rowsById.get(id) ?? []),
        total: ids.length,
      };
    },

    async countVideos(filters = {}) {
      const condition = videoFilters(filters);
      if (!condition) return catalog.countVideos();
      const row = database
        .select({ count: countDistinct(videos.id) })
        .from(videos)
        .leftJoin(playlists, eq(playlists.id, videos.playlist_id))
        .where(condition)
        .get();
      return row?.count ?? 0;
    },

    async listPlaylists(filters = {}) {
      return createPlaylistsQuery(playlistFilters(filters)).all();
    },

    listAuthors: (scope = "videos") => catalog.listAuthors(scope),

    listTags: (scope = "videos") => catalog.listTags(scope),

    async listContinueWatching() {
      return createVideosQuery()
        .where(and(gt(progress.position_seconds, 0), eq(progress.completed, false)))
        .orderBy(desc(progress.updated_at))
        .limit(12)
        .all();
    },

    async findPlaylist(playlistId) {
      return createPlaylistsQuery(eq(playlists.id, playlistId)).get();
    },

    async listPlaylistVideos(playlistId) {
      return database
        .select({
          id: videos.id,
          playlist_id: videos.playlist_id,
          playlist_section_id: videos.playlist_section_id,
          playlist_section_title: playlistSections.title,
          title: videos.title,
          duration_seconds: videos.duration_seconds,
          position_seconds: progress.position_seconds,
          completed: progress.completed,
        })
        .from(videos)
        .leftJoin(playlistSections, eq(playlistSections.id, videos.playlist_section_id))
        .leftJoin(progress, isProfileProgress)
        .where(eq(videos.playlist_id, playlistId))
        .orderBy(videos.sort_order)
        .all();
    },

    async findVideo(videoId) {
      return createVideosQuery().where(eq(videos.id, videoId)).get();
    },

    async listVideoChapters(videoId) {
      return database
        .select()
        .from(chapters)
        .where(eq(chapters.video_id, videoId))
        .orderBy(chapters.sort_order)
        .all();
    },
  };
}
