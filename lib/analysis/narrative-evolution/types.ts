import type { NormalizedTweet } from "../../contracts/source.ts";
import type { NarrativeQueryType } from "../../contracts/narrative-evolution.ts";

export type NarrativeQueryInput = {
  query: string;
  queryType: NarrativeQueryType;
  resultCount?: number;
  cursor?: string | null;
  count?: number | null;
};

export type NarrativeSnapshotTweet = {
  tweet: NormalizedTweet;
  sourceSurface: string;
};

export type NarrativeSnapshotInput = {
  snapshotId: string;
  capturedAt: string;
  sourceCacheKeys: string[];
  queryDefinitions: NarrativeQueryInput[];
  tweets: NarrativeSnapshotTweet[];
  limitations?: string[];
};

export type NarrativeEvolutionInput = {
  seedPostId: string | null;
  seedText: string;
  snapshots: NarrativeSnapshotInput[];
};
