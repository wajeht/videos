export type VideoSearchField = "title" | "author" | "playlist" | "tag" | "description";

export interface VideoSearchDocument {
  title: string;
  description: string;
  authors: string[];
  playlistTitle: string | null;
  playlistDescription?: string | null;
  tags: string[];
}

export interface TextRange {
  start: number;
  end: number;
}

export interface VideoSearchMatch {
  field: VideoSearchField;
  value: string;
  ranges: TextRange[];
}

export interface VideoSearchScore {
  score: number;
  matches: VideoSearchMatch[];
}

interface SearchValue {
  field: VideoSearchField;
  value: string;
  weight: number;
}

interface NormalizedText {
  value: string;
  starts: number[];
  ends: number[];
}

interface Word {
  value: string;
  range: TextRange;
}

const fieldWeights = {
  title: 0,
  author: 120,
  playlist: 160,
  tag: 200,
  description: 280,
} satisfies Record<VideoSearchField, number>;

const tokenBaseScore = 40;

function normalizeText(text: string): NormalizedText {
  let value = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;

  for (const character of text) {
    const end = offset + character.length;
    const decomposed =
      character <= "\u007f" ? character : character.normalize("NFKD").replace(/\p{M}/gu, "");
    const normalized = decomposed.toLocaleLowerCase();
    for (const normalizedCharacter of normalized) {
      value += normalizedCharacter;
      starts.push(offset);
      ends.push(end);
    }
    offset = end;
  }

  return { value, starts, ends };
}

function originalRange(text: NormalizedText, start: number, end: number): TextRange {
  return {
    start: text.starts[start] ?? 0,
    end: text.ends[end - 1] ?? text.ends.at(-1) ?? 0,
  };
}

function words(text: string): Word[] {
  const normalized = normalizeText(text);
  return [...normalized.value.matchAll(/[\p{L}\p{N}]+/gu)].map((match) => ({
    value: match[0],
    range: originalRange(normalized, match.index, match.index + match[0].length),
  }));
}

// Optimal string alignment distance, or null as soon as it must exceed the limit.
function boundedEditDistance(left: string, right: string, limit: number): number | null {
  if (Math.abs(left.length - right.length) > limit) return null;
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  let previousMinimum = 0;

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let minimum = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      let distance = Math.min(
        previous[rightIndex]! + 1,
        current[rightIndex - 1]! + 1,
        previous[rightIndex - 1]! + substitution,
      );
      if (
        leftIndex > 1 &&
        rightIndex > 1 &&
        left[leftIndex - 1] === right[rightIndex - 2] &&
        left[leftIndex - 2] === right[rightIndex - 1]
      ) {
        distance = Math.min(distance, beforePrevious[rightIndex - 2]! + 1);
      }
      current.push(distance);
      minimum = Math.min(minimum, distance);
    }
    // Transpositions reach back two rows, so both must be over the limit.
    if (minimum > limit && previousMinimum > limit) return null;
    beforePrevious = previous;
    previous = current;
    previousMinimum = minimum;
  }

  const distance = previous[right.length]!;
  return distance <= limit ? distance : null;
}

function allowedDistance(queryWord: string): number {
  if (queryWord.length < 4) return 0;
  if (queryWord.length < 8) return 1;
  return 2;
}

function values(document: VideoSearchDocument): SearchValue[] {
  const searchValues: SearchValue[] = [
    { field: "title", value: document.title, weight: fieldWeights.title },
    ...document.authors.map((value) => ({
      field: "author" as const,
      value,
      weight: fieldWeights.author,
    })),
    ...(document.playlistTitle
      ? [
          {
            field: "playlist" as const,
            value: document.playlistTitle,
            weight: fieldWeights.playlist,
          },
        ]
      : []),
    ...document.tags.map((value) => ({ field: "tag" as const, value, weight: fieldWeights.tag })),
    { field: "description", value: document.description, weight: fieldWeights.description },
    ...(document.playlistDescription
      ? [
          {
            field: "description" as const,
            value: document.playlistDescription,
            weight: fieldWeights.description,
          },
        ]
      : []),
  ];
  return searchValues.filter((entry) => entry.value.trim());
}

function placementScore(text: string, query: string, index: number): number {
  if (text === query) return 0;
  return index === 0 ? 8 : 16 + index / 100;
}

function directMatch(value: SearchValue, query: string): VideoSearchScore | null {
  const normalized = normalizeText(value.value);
  const index = normalized.value.indexOf(query);
  if (index < 0) return null;
  return {
    score: value.weight + placementScore(normalized.value, query, index),
    matches: [
      {
        field: value.field,
        value: value.value,
        ranges: [originalRange(normalized, index, index + query.length)],
      },
    ],
  };
}

function wordMatchScore(queryWord: string, candidate: string): number | null {
  if (candidate === queryWord) return 0;
  if (candidate.startsWith(queryWord)) return 5;
  const limit = allowedDistance(queryWord);
  if (limit === 0) return null;
  const distance = boundedEditDistance(queryWord, candidate, limit);
  return distance === null ? null : 14 + distance * 12;
}

function bestWordMatch(
  searchValues: SearchValue[],
  queryWord: string,
): { searchValue: SearchValue; word: Word; score: number } | null {
  let best: { searchValue: SearchValue; word: Word; score: number } | null = null;
  for (const searchValue of searchValues) {
    for (const candidate of words(searchValue.value)) {
      const wordScore = wordMatchScore(queryWord, candidate.value);
      if (wordScore === null) continue;
      const score = searchValue.weight + wordScore;
      if (!best || score < best.score) best = { searchValue, word: candidate, score };
    }
  }
  return best;
}

function addMatch(
  matches: VideoSearchMatch[],
  best: NonNullable<ReturnType<typeof bestWordMatch>>,
): void {
  const existing = matches.find(
    (match) => match.field === best.searchValue.field && match.value === best.searchValue.value,
  );
  if (existing) existing.ranges.push(best.word.range);
  else {
    matches.push({
      field: best.searchValue.field,
      value: best.searchValue.value,
      ranges: [best.word.range],
    });
  }
}

function tokenMatch(searchValues: SearchValue[], queryWords: string[]): VideoSearchScore | null {
  const matches: VideoSearchMatch[] = [];
  let score = tokenBaseScore;

  for (const queryWord of queryWords) {
    const best = bestWordMatch(searchValues, queryWord);
    if (!best) return null;
    score += best.score;
    addMatch(matches, best);
  }

  return { score: score / queryWords.length, matches };
}

export function matchVideoSearch(
  document: VideoSearchDocument,
  rawQuery: string,
): VideoSearchScore | null {
  const query = normalizeText(rawQuery.trim()).value;
  if (!query) return null;
  const searchValues = values(document);
  const direct = searchValues
    .map((value) => directMatch(value, query))
    .filter((match): match is VideoSearchScore => match !== null)
    .sort((left, right) => left.score - right.score)[0];
  if (direct) return direct;

  const queryWords = words(rawQuery).map((word) => word.value);
  return queryWords.length ? tokenMatch(searchValues, queryWords) : null;
}

export interface VideoSearchEntry {
  id: string;
  title: string;
  document: VideoSearchDocument;
}

export interface VideoSearchIndex {
  search(query: string): string[];
}

interface IndexedValue {
  text: string;
  weight: number;
  wordIds: number[];
}

interface IndexedEntry {
  id: string;
  titleRank: number;
  values: IndexedValue[];
}

function titleRanks(entries: VideoSearchEntry[]): Map<string, number> {
  const { compare } = new Intl.Collator();
  const titles = [...new Set(entries.map((entry) => entry.title))].sort(compare);
  const ranks = new Map<string, number>();
  let rank = 0;
  for (const [index, title] of titles.entries()) {
    if (index > 0 && compare(titles[index - 1]!, title) !== 0) rank += 1;
    ranks.set(title, rank);
  }
  return ranks;
}

function directEntryScore(entry: IndexedEntry, query: string): number | null {
  let best: number | null = null;
  for (const value of entry.values) {
    const index = value.text.indexOf(query);
    if (index < 0) continue;
    const score = value.weight + placementScore(value.text, query, index);
    if (best === null || score < best) best = score;
  }
  return best;
}

function tokenEntryScore(entry: IndexedEntry, scoresByQueryWord: Float64Array[]): number | null {
  let total = tokenBaseScore;
  for (const wordScores of scoresByQueryWord) {
    let best = Infinity;
    for (const value of entry.values) {
      for (const wordId of value.wordIds) {
        best = Math.min(best, value.weight + wordScores[wordId]!);
      }
    }
    if (best === Infinity) return null;
    total += best;
  }
  return total / scoresByQueryWord.length;
}

// Must rank exactly like matchVideoSearch, which highlights these results in the client.
export function createVideoSearchIndex(entries: VideoSearchEntry[]): VideoSearchIndex {
  const vocabulary = new Map<string, number>();
  const ranks = titleRanks(entries);

  function wordId(word: string): number {
    const existing = vocabulary.get(word);
    if (existing !== undefined) return existing;
    const id = vocabulary.size;
    vocabulary.set(word, id);
    return id;
  }

  // Playlist text repeats across its videos, so identical values share one indexed copy.
  const indexedTexts = new Map<string, Pick<IndexedValue, "text" | "wordIds">>();
  function indexedText(value: string): Pick<IndexedValue, "text" | "wordIds"> {
    const existing = indexedTexts.get(value);
    if (existing) return existing;
    const text = normalizeText(value).value;
    const distinctWords = new Set(text.match(/[\p{L}\p{N}]+/gu));
    const indexed = { text, wordIds: [...distinctWords].map(wordId) };
    indexedTexts.set(value, indexed);
    return indexed;
  }

  const indexedEntries = entries.map((entry): IndexedEntry => ({
    id: entry.id,
    titleRank: ranks.get(entry.title)!,
    values: values(entry.document).map(({ value, weight }) => ({ ...indexedText(value), weight })),
  }));

  function vocabularyScores(queryWord: string): Float64Array {
    const scores = new Float64Array(vocabulary.size);
    for (const [word, id] of vocabulary) scores[id] = wordMatchScore(queryWord, word) ?? Infinity;
    return scores;
  }

  return {
    search(rawQuery) {
      const query = normalizeText(rawQuery.trim()).value;
      if (!query) return [];
      const scoresByQueryWord = words(rawQuery).map((word) => vocabularyScores(word.value));
      const ranked: Array<{ entry: IndexedEntry; score: number }> = [];
      for (const entry of indexedEntries) {
        const score =
          directEntryScore(entry, query) ??
          (scoresByQueryWord.length > 0 ? tokenEntryScore(entry, scoresByQueryWord) : null);
        if (score !== null) ranked.push({ entry, score });
      }
      return ranked
        .sort(
          (left, right) => left.score - right.score || left.entry.titleRank - right.entry.titleRank,
        )
        .map(({ entry }) => entry.id);
    },
  };
}

export function mergeTextRanges(ranges: TextRange[]): TextRange[] {
  const sorted = [...ranges].sort((left, right) => left.start - right.start);
  const merged: TextRange[] = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}
