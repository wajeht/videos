import { and, eq, exists, inArray } from "drizzle-orm";

import type { DatabaseConnection } from "../db/db.js";
import { conversions, videos } from "../db/schema.js";
import type { VideoRecord } from "./types.js";
import { conversionGeneration } from "./conversion-source.js";

type ConversionRow = typeof conversions.$inferSelect;
export type ConversionState = ConversionRow["status"];

export interface StoredConversion {
  videoId: string;
  generation: string;
  sourceModifiedAt: string;
  sourceSizeBytes: number;
  status: ConversionState;
  progress: number;
  error: string | null;
}

export interface ConversionRepository {
  getConversion(videoId: string): Promise<StoredConversion | null>;
  queueConversion(video: VideoRecord, generation: string): Promise<StoredConversion | null>;
  markConverting(record: StoredConversion): Promise<void>;
  updateProgress(record: StoredConversion, progress: number): Promise<void>;
  markReady(record: StoredConversion): Promise<void>;
  markFailed(record: StoredConversion, error: string): Promise<void>;
  listPendingVideoIds(): Promise<string[]>;
}

type ConversionUpdate = Partial<Pick<ConversionRow, "error" | "progress" | "status">>;

export function createConversionRepository(database: DatabaseConnection): ConversionRepository {
  async function updateConversion(
    record: StoredConversion,
    values: ConversionUpdate,
  ): Promise<void> {
    const currentSource = database
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          eq(videos.id, record.videoId),
          eq(videos.modified_at, record.sourceModifiedAt),
          eq(videos.size_bytes, record.sourceSizeBytes),
        ),
      );
    database
      .update(conversions)
      .set(values)
      .where(and(eq(conversions.video_id, record.videoId), exists(currentSource)))
      .run();
  }

  return {
    async getConversion(videoId) {
      const row = database
        .select({
          videoId: conversions.video_id,
          sourceModifiedAt: videos.modified_at,
          sourceSizeBytes: videos.size_bytes,
          status: conversions.status,
          progress: conversions.progress,
          error: conversions.error,
        })
        .from(conversions)
        .innerJoin(videos, eq(videos.id, conversions.video_id))
        .where(eq(conversions.video_id, videoId))
        .get();
      if (!row) return null;
      return {
        ...row,
        generation: conversionGeneration({
          id: row.videoId,
          modifiedAt: row.sourceModifiedAt,
          sizeBytes: row.sourceSizeBytes,
        }),
      };
    },
    async queueConversion(video, generation) {
      const queued = { status: "queued", progress: 0, error: null } as const;
      return database.transaction((transaction) => {
        const current = transaction
          .select({ id: videos.id })
          .from(videos)
          .where(
            and(
              eq(videos.id, video.id),
              eq(videos.modified_at, video.modifiedAt),
              eq(videos.size_bytes, video.sizeBytes),
            ),
          )
          .get();
        if (!current) return null;
        transaction
          .insert(conversions)
          .values({ video_id: video.id, ...queued })
          .onConflictDoUpdate({ target: conversions.video_id, set: queued })
          .run();
        return {
          videoId: video.id,
          generation,
          sourceModifiedAt: video.modifiedAt,
          sourceSizeBytes: video.sizeBytes,
          ...queued,
        };
      });
    },
    markConverting: (record) => updateConversion(record, { status: "converting", error: null }),
    updateProgress: (record, progress) => updateConversion(record, { progress }),
    markReady: (record) =>
      updateConversion(record, { status: "ready", progress: 100, error: null }),
    markFailed: (record, error) => updateConversion(record, { status: "failed", error }),
    async listPendingVideoIds() {
      return database
        .select({ videoId: conversions.video_id })
        .from(conversions)
        .where(inArray(conversions.status, ["queued", "converting"]))
        .all()
        .map((row) => row.videoId);
    },
  };
}
