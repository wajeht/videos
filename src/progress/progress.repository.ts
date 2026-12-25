import { and, eq, gt, inArray, sql } from "drizzle-orm";

import type { DatabaseConnection } from "../db/db.js";
import { progress, videos } from "../db/schema.js";

export interface ProgressRepository {
  markOpened(videoId: string): Promise<void>;
  savePosition(videoId: string, positionSeconds: number): Promise<void>;
  completeVideo(videoId: string, positionSeconds: number): Promise<void>;
  resetVideo(videoId: string): Promise<void>;
  resetPlaylist(playlistId: string): Promise<void>;
}

export function createProgressRepository(
  database: DatabaseConnection,
  profileId: string,
): ProgressRepository {
  const isVideoProgress = (videoId: string) =>
    and(eq(progress.profile_id, profileId), eq(progress.video_id, videoId));

  return {
    async markOpened(videoId) {
      database
        .update(progress)
        .set({ updated_at: new Date().toISOString() })
        .where(
          and(
            isVideoProgress(videoId),
            eq(progress.completed, false),
            gt(progress.position_seconds, 0),
          ),
        )
        .run();
    },

    async savePosition(videoId, positionSeconds) {
      const updatedAt = new Date().toISOString();
      database
        .insert(progress)
        .values({
          profile_id: profileId,
          video_id: videoId,
          position_seconds: positionSeconds,
          completed: false,
          updated_at: updatedAt,
        })
        .onConflictDoUpdate({
          target: [progress.profile_id, progress.video_id],
          set: {
            position_seconds: sql`CASE WHEN ${progress.completed} THEN ${progress.position_seconds} ELSE excluded.position_seconds END`,
            updated_at: updatedAt,
          },
        })
        .run();
    },

    async completeVideo(videoId, positionSeconds) {
      const completion = {
        position_seconds: positionSeconds,
        completed: true,
        updated_at: new Date().toISOString(),
      };
      database
        .insert(progress)
        .values({ profile_id: profileId, video_id: videoId, ...completion })
        .onConflictDoUpdate({
          target: [progress.profile_id, progress.video_id],
          set: completion,
        })
        .run();
    },

    async resetVideo(videoId) {
      database.delete(progress).where(isVideoProgress(videoId)).run();
    },

    async resetPlaylist(playlistId) {
      const playlistVideos = database
        .select({ id: videos.id })
        .from(videos)
        .where(eq(videos.playlist_id, playlistId));
      database
        .delete(progress)
        .where(and(eq(progress.profile_id, profileId), inArray(progress.video_id, playlistVideos)))
        .run();
    },
  };
}
