import { and, eq, inArray, isNull, notExists, notInArray, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import type { DatabaseConnection, DatabaseExecutor } from "../db/db.js";
import {
  authors,
  chapters,
  conversions,
  playlistAuthors,
  playlists,
  playlistSections,
  videoAuthors,
  videos,
} from "../db/schema.js";
import type { LibrarySnapshot, PlaylistRecord, VideoRecord } from "./types.js";

export interface RootEntryOrder {
  id: string;
  kind: "playlist" | "video";
  sortOrder: number;
}

export interface StoredRootEntry {
  id: string;
  kind: "playlist" | "video";
  path: string;
}

export interface LibraryCounts {
  playlistCount: number;
  videoCount: number;
}

const storedTagsSchema = z.array(z.string());

export interface LibraryRepository {
  synchronizeLibrary(snapshot: LibrarySnapshot): Promise<void>;
  synchronizeEntries(
    snapshot: LibrarySnapshot,
    entryIds: string[],
    rootOrder: RootEntryOrder[],
  ): Promise<void>;
  getRootEntries(): Promise<StoredRootEntry[]>;
  getPlaylistCover(
    playlistId: string,
  ): Promise<{ id: string; cover_path: string | null; first_video_id: string | null } | undefined>;
  getPlaylists(): Promise<PlaylistRecord[]>;
  getVideos(videoIds?: string[]): Promise<VideoRecord[]>;
  getVideo(videoId: string): Promise<VideoRecord | undefined>;
  getChapters(
    videoIds?: string[],
  ): Promise<Array<{ videoId: string; startSeconds: number; sortOrder: number }>>;
  getLibraryCounts(): Promise<LibraryCounts>;
}

export function createLibraryRepository(
  database: DatabaseConnection,
  onLibraryStored: () => void = () => {},
): LibraryRepository {
  return {
    async synchronizeLibrary(snapshot) {
      database.transaction((transaction) => {
        upsertSnapshot(transaction, snapshot);
        reconcileSnapshotChildren(transaction, snapshot);
        deleteMissing(transaction, videos, videos.id, retainedVideoIds(snapshot));
        deleteMissing(
          transaction,
          playlistSections,
          playlistSections.id,
          ids(snapshot.playlistSections),
        );
        deleteMissing(transaction, playlists, playlists.id, ids(snapshot.playlists));
        deleteOrphanAuthors(transaction);
      });
      onLibraryStored();
    },

    async synchronizeEntries(snapshot, entryIds, rootOrder) {
      if (entryIds.length === 0) return;
      database.transaction((transaction) => {
        upsertSnapshot(transaction, snapshot);

        for (const { id, kind, sortOrder } of rootOrder) {
          if (kind === "playlist") {
            transaction
              .update(playlists)
              .set({ sort_order: sortOrder })
              .where(eq(playlists.id, id))
              .run();
          } else {
            transaction
              .update(videos)
              .set({ sort_order: sortOrder })
              .where(and(eq(videos.id, id), isNull(videos.playlist_id)))
              .run();
          }
        }

        reconcileSnapshotChildren(transaction, snapshot);

        const videoIds = retainedVideoIds(snapshot);
        deleteMissing(
          transaction,
          videos,
          videos.id,
          videoIds,
          inArray(videos.playlist_id, entryIds),
        );
        deleteMissing(
          transaction,
          videos,
          videos.id,
          videoIds,
          and(isNull(videos.playlist_id), inArray(videos.id, entryIds)),
        );
        deleteMissing(
          transaction,
          playlistSections,
          playlistSections.id,
          ids(snapshot.playlistSections),
          inArray(playlistSections.playlist_id, entryIds),
        );
        deleteMissing(
          transaction,
          playlists,
          playlists.id,
          ids(snapshot.playlists),
          inArray(playlists.id, entryIds),
        );
        deleteOrphanAuthors(transaction);
      });
      onLibraryStored();
    },

    async getRootEntries() {
      const playlistEntries = database
        .select({ id: playlists.id, path: playlists.path })
        .from(playlists)
        .all();
      const videoEntries = database
        .select({ id: videos.id, path: videos.path })
        .from(videos)
        .where(isNull(videos.playlist_id))
        .all();
      return [
        ...playlistEntries.map((row) => ({ ...row, kind: "playlist" as const })),
        ...videoEntries.map((row) => ({ ...row, kind: "video" as const })),
      ];
    },

    async getVideos(videoIds) {
      return database
        .select()
        .from(videos)
        .where(videoIds && inArray(videos.id, videoIds))
        .all()
        .map(videoRecord);
    },

    async getPlaylistCover(playlistId) {
      return database
        .select({
          id: playlists.id,
          cover_path: playlists.cover_path,
          first_video_id: sql<
            string | null
          >`(SELECT id FROM videos WHERE playlist_id = playlists.id ORDER BY sort_order LIMIT 1)`,
        })
        .from(playlists)
        .where(eq(playlists.id, playlistId))
        .get();
    },

    async getPlaylists() {
      return database.select().from(playlists).all().map(playlistRecord);
    },

    async getVideo(videoId) {
      const row = database.select().from(videos).where(eq(videos.id, videoId)).get();
      return row && videoRecord(row);
    },

    async getChapters(videoIds) {
      return database
        .select({
          videoId: chapters.video_id,
          startSeconds: chapters.start_seconds,
          sortOrder: chapters.sort_order,
        })
        .from(chapters)
        .where(videoIds && inArray(chapters.video_id, videoIds))
        .all();
    },

    async getLibraryCounts() {
      return {
        playlistCount: await database.$count(playlists),
        videoCount: await database.$count(videos),
      };
    },
  };
}

function playlistRecord(row: typeof playlists.$inferSelect): PlaylistRecord {
  return {
    id: row.id,
    path: row.path,
    title: row.title,
    description: row.description,
    tags: storedTagsSchema.parse(JSON.parse(row.tags_json)),
    coverPath: row.cover_path,
    sourceProvider: row.source_provider,
    sourceUrl: row.source_url,
    sortOrder: row.sort_order,
  };
}

function videoRecord(row: typeof videos.$inferSelect): VideoRecord {
  return {
    id: row.id,
    path: row.path,
    playlistId: row.playlist_id,
    playlistSectionId: row.playlist_section_id,
    title: row.title,
    description: row.description,
    tags: storedTagsSchema.parse(JSON.parse(row.tags_json)),
    sourceProvider: row.source_provider,
    sourceUrl: row.source_url,
    sortOrder: row.sort_order,
    durationSeconds: row.duration_seconds,
    sizeBytes: row.size_bytes,
    container: row.container,
    videoCodec: row.video_codec,
    audioCodec: row.audio_codec,
    browserCompatible: row.browser_compatible,
    modifiedAt: row.modified_at,
  };
}

function ids(records: Array<{ id: string }>): string[] {
  return records.map((record) => record.id);
}

function retainedVideoIds(snapshot: LibrarySnapshot): string[] {
  return [...ids(snapshot.videos), ...snapshot.skippedVideoIds];
}

function upsertSnapshot(transaction: DatabaseExecutor, snapshot: LibrarySnapshot): void {
  for (const playlist of snapshot.playlists) {
    const row = {
      path: playlist.path,
      title: playlist.title,
      description: playlist.description,
      tags_json: JSON.stringify(playlist.tags),
      cover_path: playlist.coverPath,
      source_provider: playlist.sourceProvider,
      source_url: playlist.sourceUrl,
      sort_order: playlist.sortOrder,
    };
    transaction
      .insert(playlists)
      .values({ id: playlist.id, ...row })
      .onConflictDoUpdate({ target: playlists.id, set: row })
      .run();
  }

  for (const section of snapshot.playlistSections) {
    const row = {
      playlist_id: section.playlistId,
      path: section.path,
      title: section.title,
      sort_order: section.sortOrder,
    };
    transaction
      .insert(playlistSections)
      .values({ id: section.id, ...row })
      .onConflictDoUpdate({ target: playlistSections.id, set: row })
      .run();
  }

  for (const video of snapshot.videos) {
    const existing = transaction
      .select({ modifiedAt: videos.modified_at, sizeBytes: videos.size_bytes })
      .from(videos)
      .where(eq(videos.id, video.id))
      .get();
    if (
      existing &&
      (existing.modifiedAt !== video.modifiedAt || existing.sizeBytes !== video.sizeBytes)
    ) {
      transaction.delete(conversions).where(eq(conversions.video_id, video.id)).run();
    }
    const row = {
      path: video.path,
      playlist_id: video.playlistId,
      playlist_section_id: video.playlistSectionId,
      title: video.title,
      description: video.description,
      tags_json: JSON.stringify(video.tags),
      source_provider: video.sourceProvider,
      source_url: video.sourceUrl,
      sort_order: video.sortOrder,
      duration_seconds: video.durationSeconds,
      size_bytes: video.sizeBytes,
      container: video.container,
      video_codec: video.videoCodec,
      audio_codec: video.audioCodec,
      browser_compatible: video.browserCompatible,
      modified_at: video.modifiedAt,
    };
    transaction
      .insert(videos)
      .values({ id: video.id, ...row })
      .onConflictDoUpdate({ target: videos.id, set: row })
      .run();
  }

  for (const author of snapshot.authors) {
    transaction
      .insert(authors)
      .values({ id: author.id, name: author.name, normalized_name: author.normalizedName })
      .onConflictDoUpdate({ target: authors.normalized_name, set: { name: author.name } })
      .run();
  }

  for (const { playlistId, authorId, sortOrder } of snapshot.playlistAuthors) {
    transaction
      .insert(playlistAuthors)
      .values({ playlist_id: playlistId, author_id: authorId, sort_order: sortOrder })
      .onConflictDoUpdate({
        target: [playlistAuthors.playlist_id, playlistAuthors.author_id],
        set: { sort_order: sortOrder },
      })
      .run();
  }

  for (const { videoId, authorId, sortOrder } of snapshot.videoAuthors) {
    transaction
      .insert(videoAuthors)
      .values({ video_id: videoId, author_id: authorId, sort_order: sortOrder })
      .onConflictDoUpdate({
        target: [videoAuthors.video_id, videoAuthors.author_id],
        set: { sort_order: sortOrder },
      })
      .run();
  }

  for (const chapter of snapshot.chapters) {
    const row = {
      video_id: chapter.videoId,
      title: chapter.title,
      start_seconds: chapter.startSeconds,
      sort_order: chapter.sortOrder,
    };
    transaction
      .insert(chapters)
      .values({ id: chapter.id, ...row })
      .onConflictDoUpdate({ target: chapters.id, set: row })
      .run();
  }
}

function reconcileSnapshotChildren(transaction: DatabaseExecutor, snapshot: LibrarySnapshot): void {
  const chaptersByVideo = Map.groupBy(snapshot.chapters, (chapter) => chapter.videoId);
  const authorsByVideo = Map.groupBy(snapshot.videoAuthors, (relation) => relation.videoId);
  const authorsByPlaylist = Map.groupBy(
    snapshot.playlistAuthors,
    (relation) => relation.playlistId,
  );
  for (const video of snapshot.videos) {
    deleteMissing(
      transaction,
      chapters,
      chapters.id,
      ids(chaptersByVideo.get(video.id) ?? []),
      eq(chapters.video_id, video.id),
    );
    deleteMissing(
      transaction,
      videoAuthors,
      videoAuthors.author_id,
      (authorsByVideo.get(video.id) ?? []).map((relation) => relation.authorId),
      eq(videoAuthors.video_id, video.id),
    );
  }
  for (const playlist of snapshot.playlists) {
    deleteMissing(
      transaction,
      playlistAuthors,
      playlistAuthors.author_id,
      (authorsByPlaylist.get(playlist.id) ?? []).map((relation) => relation.authorId),
      eq(playlistAuthors.playlist_id, playlist.id),
    );
  }
}

/** Deletes the rows in `scope`, or in the whole table, whose column is not a retained value. */
function deleteMissing(
  transaction: DatabaseExecutor,
  table: SQLiteTable,
  column: SQLiteColumn,
  retained: string[],
  scope?: SQL,
): void {
  transaction
    .delete(table)
    .where(and(scope, notInArray(column, retained)))
    .run();
}

function deleteOrphanAuthors(transaction: DatabaseExecutor): void {
  transaction
    .delete(authors)
    .where(
      and(
        notExists(
          transaction
            .select({ id: playlistAuthors.author_id })
            .from(playlistAuthors)
            .where(eq(playlistAuthors.author_id, authors.id)),
        ),
        notExists(
          transaction
            .select({ id: videoAuthors.author_id })
            .from(videoAuthors)
            .where(eq(videoAuthors.author_id, authors.id)),
        ),
      ),
    )
    .run();
}
