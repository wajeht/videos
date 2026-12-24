import type {
  FilterCountRow,
  LibraryCatalogRepository,
  LibraryFacetScope,
} from "./library-catalog.repository.js";
import { createVideoSearchIndex, type VideoSearchIndex } from "./video-search.js";

// This data is identical for every profile and only changes when a scan is stored.
export interface LibraryCatalog {
  searchIndex(): Promise<VideoSearchIndex>;
  countVideos(): Promise<number>;
  listAuthors(scope: LibraryFacetScope): Promise<readonly FilterCountRow[]>;
  listTags(scope: LibraryFacetScope): Promise<readonly FilterCountRow[]>;
  invalidate(): void;
}

interface CachedValue<T> {
  get(): Promise<T>;
  clear(): void;
}

function createCachedValue<T>(load: () => Promise<T>): CachedValue<T> {
  let cached: Promise<T> | undefined;
  return {
    get() {
      if (cached) return cached;
      const current = load();
      cached = current;
      current.catch(() => {
        if (cached === current) cached = undefined;
      });
      return current;
    },
    clear() {
      cached = undefined;
    },
  };
}

export function createLibraryCatalog(repository: LibraryCatalogRepository): LibraryCatalog {
  const searchIndex = createCachedValue(async () =>
    createVideoSearchIndex(await repository.listSearchEntries()),
  );
  const videoCount = createCachedValue(() => repository.countVideos());
  const authors = {
    videos: createCachedValue(() => repository.listAuthors("videos")),
    playlists: createCachedValue(() => repository.listAuthors("playlists")),
  };
  const tags = {
    videos: createCachedValue(() => repository.listTags("videos")),
    playlists: createCachedValue(() => repository.listTags("playlists")),
  };
  const cachedValues = [
    searchIndex,
    videoCount,
    authors.videos,
    authors.playlists,
    tags.videos,
    tags.playlists,
  ];

  return {
    searchIndex: () => searchIndex.get(),
    countVideos: () => videoCount.get(),
    listAuthors: (scope) => authors[scope].get(),
    listTags: (scope) => tags[scope].get(),
    invalidate() {
      for (const value of cachedValues) value.clear();
    },
  };
}
