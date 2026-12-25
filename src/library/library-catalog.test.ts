import { beforeEach, describe, expect, it, vi } from "bun:test";

import type { Database } from "../db/db.js";
import { createLibraryRepository } from "../media/library.repository.js";
import type { LibrarySnapshot, VideoRecord } from "../media/types.js";
import { createTestDatabase, seedTestProfile, testProfileId } from "../test/resources.js";
import { createLibraryCatalog, type LibraryCatalog } from "./library-catalog.js";
import { createLibraryCatalogRepository } from "./library-catalog.repository.js";
import { createLibraryApiRepository } from "./library.repository.js";

let database: Database;
let catalog: LibraryCatalog;

beforeEach(async () => {
  database = await createTestDatabase();
  await seedTestProfile(database);
  catalog = createLibraryCatalog(createLibraryCatalogRepository(database.orm));
});

function video(id: string, title: string, tags: string[]): VideoRecord {
  return {
    id,
    path: `${id}.mp4`,
    playlistId: null,
    playlistSectionId: null,
    title,
    description: "",
    tags,
    sourceProvider: null,
    sourceUrl: null,
    sortOrder: 0,
    durationSeconds: 60,
    sizeBytes: 100,
    container: "mp4",
    videoCodec: "h264",
    audioCodec: "aac",
    browserCompatible: true,
    modifiedAt: "2026-08-18T12:00:00.000Z",
  };
}

function snapshot(videos: VideoRecord[]): LibrarySnapshot {
  return {
    playlists: [],
    playlistSections: [],
    videos,
    authors: [],
    playlistAuthors: [],
    videoAuthors: [],
    chapters: [],
    skippedVideoIds: [],
  };
}

async function librarySummary() {
  const repository = createLibraryApiRepository(database.orm, testProfileId, catalog);
  const search = await repository.searchVideos({ query: "guard" }, { limit: 20, offset: 0 });
  return {
    count: await repository.countVideos(),
    found: search.videos.map((row) => row.title),
    tags: (await repository.listTags()).map((tag) => tag.name),
  };
}

describe("library catalog", () => {
  it("reuses shared library queries until a scan stores new data", async () => {
    const scanner = createLibraryRepository(database.orm, () => catalog.invalidate());
    await scanner.synchronizeLibrary(snapshot([video("a", "Closed Guard", ["Bottom"])]));
    const before = { count: 1, found: ["Closed Guard"], tags: ["Bottom"] };
    await expect(librarySummary()).resolves.toEqual(before);

    const prepare = vi.spyOn(database.sqlite, "prepare");
    await expect(librarySummary()).resolves.toEqual(before);
    // Only the page of matching videos is read again, because it carries profile progress.
    expect(prepare).toHaveBeenCalledOnce();

    await scanner.synchronizeLibrary(snapshot([video("b", "Open Guard", ["Sweeps"])]));
    await expect(librarySummary()).resolves.toEqual({
      count: 1,
      found: ["Open Guard"],
      tags: ["Sweeps"],
    });

    await scanner.synchronizeEntries(
      snapshot([video("c", "Half Guard", ["Passing"])]),
      ["b", "c"],
      [{ id: "c", kind: "video", sortOrder: 0 }],
    );
    await expect(librarySummary()).resolves.toEqual({
      count: 1,
      found: ["Half Guard"],
      tags: ["Passing"],
    });
  });

  it("retries after a failed load", async () => {
    database.orm.run("ALTER TABLE videos RENAME TO videos_offline");
    await expect(catalog.countVideos()).rejects.toThrow("no such table");
    database.orm.run("ALTER TABLE videos_offline RENAME TO videos");
    await expect(catalog.countVideos()).resolves.toBe(0);
  });
});
