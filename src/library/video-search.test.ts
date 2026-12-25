import { describe, expect, it } from "bun:test";

import { createVideoSearchIndex, matchVideoSearch, type VideoSearchEntry } from "./video-search.js";

const video = {
  title: "Guillotine from Closed Guard",
  description: "A detailed finishing sequence",
  authors: ["Gordon Ryan"],
  playlistTitle: "Attacking the Guard",
  tags: ["Submission"],
};

describe("video search", () => {
  it("matches misspelled words and returns the original highlight range", () => {
    expect(matchVideoSearch(video, "guilotine")).toEqual({
      score: 66,
      matches: [
        {
          field: "title",
          value: video.title,
          ranges: [{ start: 0, end: 10 }],
        },
      ],
    });
  });

  it("ranks title matches ahead of metadata matches", () => {
    const titleMatch = matchVideoSearch(video, "guard");
    const metadataMatch = matchVideoSearch({ ...video, title: "Finishing mechanics" }, "guard");

    expect(titleMatch?.score).toBeLessThan(metadataMatch?.score ?? Infinity);
    expect(metadataMatch?.matches[0]?.field).toBe("playlist");
  });

  it("requires every query word to match", () => {
    expect(matchVideoSearch(video, "closed wrestling")).toBeNull();
  });

  it("matches swapped letters but not words beyond the typo limit", () => {
    expect(matchVideoSearch(video, "gaurd")).not.toBeNull();
    expect(matchVideoSearch(video, "gxxrd")).toBeNull();
    expect(matchVideoSearch(video, "gur")).toBeNull();
  });
});

describe("video search index", () => {
  const titles = [
    "Guillotine from Closed Guard",
    "Closed guard",
    "closed Guard",
    "Café Déjà Vu ﬁnishing",
    "ΟΔΟΣ İstanbul 你好",
    "Guard",
    "",
  ];
  const entries = titles.map((title, index): VideoSearchEntry => ({
    id: `video-${index}`,
    title,
    document: {
      title,
      description: index % 2 === 0 ? "A detailed finishing sequence" : "Retention — frames & grips",
      authors: index % 3 === 0 ? ["Gordon Ryan"] : ["Jane Smith", "José"],
      playlistTitle: index % 2 === 0 ? "Attacking the Guard" : null,
      playlistDescription: index % 2 === 0 ? "Guard systems" : null,
      tags: ["Submission"],
    },
  }));

  function rankedByMatch(query: string): string[] {
    return entries
      .map((entry) => ({ entry, match: matchVideoSearch(entry.document, query) }))
      .filter(({ match }) => match !== null)
      .sort(
        (left, right) =>
          left.match!.score - right.match!.score ||
          left.entry.title.localeCompare(right.entry.title),
      )
      .map(({ entry }) => entry.id);
  }

  it.each([
    "guard",
    "closed guard",
    "gaurd closd",
    "guilotine",
    "guard guard",
    "cafe deja",
    "finishing",
    "οδοσ",
    "istanbul",
    "你好",
    "jose submision",
    "guard wrestling",
    "—",
    "!!",
    "  ",
  ])("ranks %j like matching every video individually", (query) => {
    expect(createVideoSearchIndex(entries).search(query)).toEqual(rankedByMatch(query));
  });
});
