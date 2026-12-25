import { eq } from "drizzle-orm";
import * as tables from "../db/schema.js";
import { seedTestProfile, testProfileId } from "../test/resources.js";
import { beforeEach, describe, expect, it } from "bun:test";

import type { Database } from "../db/db.js";
import { createTestDatabase } from "../test/resources.js";
import { createLibraryApiRepository } from "./library.repository.js";
import { createLibraryService } from "./library.service.js";

let database: Database;

const playlistA = "a".repeat(24);
const playlistB = "b".repeat(24);
const videoA = "c".repeat(24);
const videoB = "d".repeat(24);
const standaloneVideo = "e".repeat(24);

beforeEach(async () => {
  database = await createTestDatabase();
  await seedTestProfile(database);
  await database.orm.insert(tables.playlists).values([
    {
      id: playlistA,
      path: "Saved Collection",
      title: "Saved Collection",
      description: "Instructional archive",
      tags_json: JSON.stringify(["Instructional"]),
      sort_order: 0,
    },
    {
      id: playlistB,
      path: "Documentaries",
      title: "Documentaries",
      description: "Long form videos",
      tags_json: JSON.stringify(["Archive"]),
      sort_order: 1,
    },
  ]);
  await database.orm.insert(tables.authors).values([
    { id: "f".repeat(24), name: "Jane Smith", normalized_name: "jane smith" },
    { id: "1".repeat(24), name: "John Doe", normalized_name: "john doe" },
    { id: "2".repeat(24), name: "Guest", normalized_name: "guest" },
  ]);
  await database.orm.insert(tables.playlistAuthors).values([
    { playlist_id: playlistA, author_id: "f".repeat(24), sort_order: 0 },
    { playlist_id: playlistB, author_id: "1".repeat(24), sort_order: 0 },
  ]);
  await database.orm.insert(tables.videos).values([
    {
      id: videoA,
      path: "Saved Collection/Video.mp4",
      playlist_id: playlistA,
      title: "Guard Study",
      description: "Frames and retention",
      tags_json: JSON.stringify(["Guard"]),
      sort_order: 0,
      duration_seconds: 100,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    },
    {
      id: videoB,
      path: "Documentaries/Video.mp4",
      playlist_id: playlistB,
      title: "Documentary",
      description: "A saved film",
      tags_json: "[]",
      sort_order: 0,
      duration_seconds: 200,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    },
    {
      id: standaloneVideo,
      path: "Song.mp4",
      title: "Standalone Song",
      description: "Saved music video",
      tags_json: JSON.stringify(["Music"]),
      sort_order: 0,
      duration_seconds: 300,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    },
  ]);
  await database.orm.insert(tables.videoAuthors).values([
    { video_id: videoA, author_id: "2".repeat(24), sort_order: 0 },
    { video_id: standaloneVideo, author_id: "f".repeat(24), sort_order: 0 },
  ]);
});

function createService(pageSize = 24) {
  return createLibraryService(
    createLibraryApiRepository(database.connection, testProfileId),
    { getLibraryPageSize: async () => pageSize },
    {
      listThumbnailIndex: async () => ({
        revisions: new Map(),
        chapterStartsByVideo: new Map(),
      }),
    },
    { listPlaylistCoverIndex: async () => ({ revisions: new Map() }) },
  );
}

describe("library service", () => {
  it("inherits playlist authors and tags for filtering and presentation", async () => {
    const library = await createService().getLibrary({ author: ["Jane Smith"] });

    expect(library.videos.map((video) => video.title)).toEqual(["Standalone Song", "Guard Study"]);
    expect(library.videos.find((video) => video.id === videoA)).toMatchObject({
      authors: ["Guest", "Jane Smith"],
      tags: ["Guard", "Instructional"],
    });
    expect(library.playlists.map((playlist) => playlist.title)).toEqual(["Saved Collection"]);
    expect(library.authors).toEqual([
      { count: 1, name: "Guest" },
      { count: 2, name: "Jane Smith" },
      { count: 1, name: "John Doe" },
    ]);
    expect(library.tags).toEqual([
      { count: 1, name: "Archive" },
      { count: 1, name: "Guard" },
      { count: 1, name: "Instructional" },
      { count: 1, name: "Music" },
    ]);
  });

  it("counts playlist authors and tags by playlist in the playlists view", async () => {
    await database.orm.insert(tables.videos).values({
      id: "3".repeat(24),
      path: "Saved Collection/Second Video.mp4",
      playlist_id: playlistA,
      title: "Second Guard Study",
      description: "",
      tags_json: "[]",
      sort_order: 1,
      duration_seconds: 100,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    });

    const library = await createService().getLibrary({ view: "playlists" });

    expect(library.authors).toEqual([
      { count: 1, name: "Jane Smith" },
      { count: 1, name: "John Doe" },
    ]);
    expect(library.tags).toEqual([
      { count: 1, name: "Archive" },
      { count: 1, name: "Instructional" },
    ]);
  });

  it("searches playlist metadata and filters exact tags", async () => {
    await expect(createService().getLibrary({ query: "Saved Collection" })).resolves.toMatchObject({
      videos: [{ title: "Guard Study" }],
    });
    await expect(
      createService().getLibrary({ query: "Instructional archive" }),
    ).resolves.toMatchObject({
      videos: [{ title: "Guard Study" }],
    });
    await expect(createService().getLibrary({ tag: ["Instructional"] })).resolves.toMatchObject({
      videos: [{ title: "Guard Study" }],
    });
    await expect(createService().getLibrary({ tag: ["Instruction"] })).resolves.toMatchObject({
      videos: [],
    });
  });

  it("fuzzy matches typos before applying search pagination", async () => {
    await database.orm.insert(tables.videos).values(
      Array.from({ length: 21 }, (_, index) => ({
        id: (index + 10).toString(16).padStart(24, "0"),
        path: `Closed ${index}.mp4`,
        title: `Closed lesson ${index}`,
        description: "",
        tags_json: "[]",
        sort_order: index + 1,
        duration_seconds: 60,
        size_bytes: 100,
        container: "mp4",
        video_codec: "h264",
        browser_compatible: true,
        modified_at: "2026-08-21T00:00:00.000Z",
      })),
    );
    await database.orm.insert(tables.videos).values({
      id: "9".repeat(24),
      path: "Close.mp4",
      title: "Close",
      description: "",
      tags_json: "[]",
      sort_order: 99,
      duration_seconds: 60,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    });

    const service = createService();
    const exact = await service.getLibrary({ query: "close", pageSize: 20 });
    const typo = await service.getLibrary({ query: "gaurd", pageSize: 20 });

    expect(exact.videos[0]?.title).toBe("Close");
    expect(exact.videos).toHaveLength(20);
    expect(exact.pagination.totalVideos).toBe(22);
    expect(typo.videos.map((result) => result.title)).toEqual(["Guard Study"]);
    await expect(service.searchVideos("close")).resolves.toEqual(exact.videos);
    await expect(service.searchVideos("gaurd")).resolves.toEqual(typo.videos);
  });

  it("includes every video by default", async () => {
    const library = await createService().getLibrary();

    expect(library.videos.map((video) => video.id)).toEqual([standaloneVideo, videoA, videoB]);
  });

  it("opens a playlist at its first unfinished video", async () => {
    await database.orm.insert(tables.videos).values({
      id: "4".repeat(24),
      path: "Saved Collection/Second.mp4",
      playlist_id: playlistA,
      title: "Second lesson",
      sort_order: 1,
      duration_seconds: 100,
      size_bytes: 100,
      container: "mp4",
      video_codec: "h264",
      browser_compatible: true,
      modified_at: "2026-08-21T00:00:00.000Z",
    });
    await database.orm.insert(tables.progress).values({
      profile_id: testProfileId,
      video_id: videoA,
      position_seconds: 100,
      completed: true,
      updated_at: "2026-08-21T00:01:00.000Z",
    });

    const library = await createService().getLibrary();

    expect(library.playlists.find((playlist) => playlist.id === playlistA)?.nextVideoId).toBe(
      "4".repeat(24),
    );
  });

  it("applies search and tag filters to playlists", async () => {
    await expect(createService().getLibrary({ query: "Saved Collection" })).resolves.toMatchObject({
      playlists: [{ title: "Saved Collection" }],
    });
    await expect(createService().getLibrary({ tag: ["Archive"] })).resolves.toMatchObject({
      playlists: [{ title: "Documentaries" }],
    });
    await expect(createService().getLibrary({ tag: ["Instruction"] })).resolves.toMatchObject({
      playlists: [],
    });
  });

  it("paginates all videos using the configured page size", async () => {
    await expect(createService(1).getLibrary({ page: 2 })).resolves.toMatchObject({
      videos: [{ title: "Guard Study" }],
      pagination: { page: 2, pageSize: 1, totalVideos: 3, totalPages: 3 },
    });
  });

  it("lists recent unfinished videos regardless of playlist", async () => {
    await database.orm.insert(tables.progress).values([
      {
        profile_id: testProfileId,
        video_id: videoA,
        position_seconds: 10,
        completed: false,
        updated_at: "2026-08-21T00:01:00.000Z",
      },
      {
        profile_id: testProfileId,
        video_id: standaloneVideo,
        position_seconds: 20,
        completed: false,
        updated_at: "2026-08-21T00:02:00.000Z",
      },
    ]);

    const service = createLibraryService(
      createLibraryApiRepository(database.connection, testProfileId),
      { getLibraryPageSize: async () => 24 },
      {
        listThumbnailIndex: async () => ({
          revisions: new Map([
            [standaloneVideo, 1],
            [videoA, 2],
          ]),
          chapterStartsByVideo: new Map([
            [standaloneVideo, [0, 15]],
            [videoA, [0]],
          ]),
        }),
      },
      { listPlaylistCoverIndex: async () => ({ revisions: new Map() }) },
    );
    const library = await service.getLibrary();

    expect(library.continueWatching.map((video) => video.id)).toEqual([standaloneVideo, videoA]);
    expect(library.continueWatching.map((video) => video.coverUrl)).toEqual([
      `/covers/videos/${standaloneVideo}/chapters/15?t=1`,
      `/covers/videos/${videoA}/chapters/0?t=2`,
    ]);
    expect(library.videos.find((video) => video.id === standaloneVideo)?.coverUrl).toBe(
      `/covers/videos/${standaloneVideo}/chapters/15?t=1`,
    );
    await expect(service.getVideo(standaloneVideo)).resolves.toMatchObject({
      video: { coverUrl: `/covers/videos/${standaloneVideo}?t=1` },
    });
  });

  it("returns chapters and optional playlist context for a video", async () => {
    await database.orm.insert(tables.chapters).values({
      id: "3".repeat(24),
      video_id: videoA,
      title: "Introduction",
      start_seconds: 0,
      sort_order: 0,
    });

    const detail = await createService().getVideo(videoA);
    expect(detail).toMatchObject({
      video: {
        title: "Guard Study",
        chapters: [{ title: "Introduction", startSeconds: 0, thumbnailUrl: null }],
      },
      playlist: { title: "Saved Collection", sections: [{ title: "Videos" }] },
    });
    expect(detail?.playlist?.sections[0]?.videos).toEqual([
      {
        id: videoA,
        playlistId: playlistA,
        title: "Guard Study",
        coverUrl: null,
        durationSeconds: 100,
        positionSeconds: 0,
        completed: false,
        progressPercent: 0,
      },
    ]);
    await expect(createService().getVideo(standaloneVideo)).resolves.toMatchObject({
      video: { title: "Standalone Song" },
      playlist: null,
    });
  });

  it("keeps playlist covers off individual videos", async () => {
    await database.orm
      .update(tables.playlists)
      .set({ cover_path: "Saved Collection/cover.jpg" })
      .where(eq(tables.playlists.id, playlistA));
    const service = createLibraryService(
      createLibraryApiRepository(database.connection, testProfileId),
      {
        getLibraryPageSize: async () => 24,
      },
      {
        listThumbnailIndex: async () => ({
          revisions: new Map([[standaloneVideo, 1]]),
          chapterStartsByVideo: new Map(),
        }),
      },
      {
        listPlaylistCoverIndex: async () => ({
          revisions: new Map([[playlistA, 7]]),
        }),
      },
    );

    const library = await service.getLibrary();
    expect(library.videos.find((video) => video.id === videoA)?.coverUrl).toBeNull();
    expect(library.videos.find((video) => video.id === videoB)?.coverUrl).toBeNull();
    expect(library.videos.find((video) => video.id === standaloneVideo)?.coverUrl).toBe(
      `/covers/videos/${standaloneVideo}?t=1`,
    );
    expect(library.playlists.find((playlist) => playlist.id === playlistA)?.coverUrl).toBe(
      `/covers/playlists/${playlistA}?t=7`,
    );
    expect(library.playlists.find((playlist) => playlist.id === playlistB)?.coverUrl).toBeNull();
  });
});
