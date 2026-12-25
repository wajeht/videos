import { beforeEach, describe, expect, it, vi } from "bun:test";

import * as tables from "../db/schema.js";
import type { Database } from "../db/db.js";
import { createTestDatabase } from "../test/resources.js";
import { createLibraryRepository } from "./library.repository.js";
import type { LibrarySnapshot, VideoRecord } from "./types.js";

let database: Database;

beforeEach(async () => {
  database = await createTestDatabase();
});

function video(id: string, sortOrder: number): VideoRecord {
  return {
    id,
    path: `Playlist/${id}.mp4`,
    playlistId: "playlist",
    playlistSectionId: null,
    title: id,
    description: "",
    tags: [],
    sourceProvider: null,
    sourceUrl: null,
    sortOrder,
    durationSeconds: 60,
    sizeBytes: 100,
    container: "mp4",
    videoCodec: "h264",
    audioCodec: "aac",
    browserCompatible: true,
    modifiedAt: "2026-08-18T12:00:00.000Z",
  };
}

function snapshot(videos = [video("video-a", 0), video("video-b", 1)]): LibrarySnapshot {
  return {
    playlists: [
      {
        id: "playlist",
        path: "Playlist",
        title: "Playlist",
        description: "",
        tags: [],
        coverPath: null,
        sourceProvider: null,
        sourceUrl: null,
        sortOrder: 0,
      },
    ],
    playlistSections: [],
    videos,
    authors: [],
    playlistAuthors: [],
    videoAuthors: [],
    chapters: videos.flatMap((item) => [
      {
        id: `${item.id}-chapter-a`,
        videoId: item.id,
        title: "Introduction",
        startSeconds: 0,
        sortOrder: 0,
      },
      {
        id: `${item.id}-chapter-b`,
        videoId: item.id,
        title: "Technique",
        startSeconds: 30,
        sortOrder: 1,
      },
    ]),
    skippedVideoIds: [],
  };
}

describe("library repository", () => {
  it("reconciles chapters with one bounded delete query per video", async () => {
    const library = snapshot();
    const prepare = vi.spyOn(database.sqlite, "prepare");

    await createLibraryRepository(database.orm).synchronizeLibrary(library);

    const chapterDeletes = prepare.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => sql.startsWith('delete from "chapters"'));
    expect(chapterDeletes).toHaveLength(2);
    expect(chapterDeletes.every((sql) => sql.split("?").length === 4)).toBe(true);
  });

  it("removes stale author relationships and orphaned authors", async () => {
    const library = snapshot([video("video-a", 0)]);
    library.authors.push({ id: "author", name: "Author", normalizedName: "author" });
    library.videoAuthors.push({ videoId: "video-a", authorId: "author", sortOrder: 0 });
    const repository = createLibraryRepository(database.orm);
    await repository.synchronizeLibrary(library);

    await repository.synchronizeLibrary(snapshot([video("video-a", 0)]));

    expect(database.orm.select().from(tables.videoAuthors).all()).toEqual([]);
    expect(database.orm.select().from(tables.authors).all()).toEqual([]);
  });
});
