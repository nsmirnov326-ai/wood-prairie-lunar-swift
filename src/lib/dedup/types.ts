import type { AfishaEvent } from "../extract/events.ts";
import type { Outage } from "../extract/outages.ts";

export type ForwardedFrom = {
  name: string;
  url?: string | null;
};

/** Пост, который уже прошёл геокодер и из которого сняты отключения и афиша. */
export type DedupPost = {
  id: string;
  at: string;
  text: string;
  url: string;
  source: string;
  sourceTitle: string;
  image?: string | null;
  forwardedFrom?: ForwardedFrom | null;
  kind: string;
  title: string;
  lead: string;
  fingerprint: string;
  outages: Outage[];
  afisha: AfishaEvent[];
};

export type AlsoReported = {
  source: string;
  url: string;
  title: string;
  publishedAt: string;
};

export type DedupStage = "exact" | "fact" | "fuzzy" | "none";

export type DedupInfo = {
  clusterId: string;
  stage: DedupStage;
  score: number;
  borderline: boolean;
};

export type DedupExample = {
  clusterId: string;
  stage: DedupStage;
  score: number;
  borderline: boolean;
  title: string;
  source: string;
  also: { source: string; title: string; url: string; publishedAt: string }[];
};

export type DedupStats = {
  before: number;
  after: number;
  clusters: number;
  borderline: number;
  stages: { exact: number; fact: number; fuzzy: number };
  outagesBefore: number;
  outagesAfter: number;
  afishaBefore: number;
  afishaAfter: number;
  examples: DedupExample[];
  borderlineExamples: DedupExample[];
};

export type SeenRecord = {
  clusterId: string;
  url: string;
  urlKey: string;
  source: string;
  sourceTitle: string;
  title: string;
  publishedAt: string;
  textKey: string;
  shingles: string[];
  tokens: string[];
  entities: string[];
  numbers: string[];
  forwarded: boolean;
  forwardUrl: string | null;
  tier: number;
  image: string | null;
  kind: string;
  events: AfishaEvent[];
  outages: Outage[];
  seenAt: number;
};

export type SeenStore = {
  load(): SeenRecord[];
  save(records: SeenRecord[]): void;
};

export type DedupeOptions = {
  now?: number;
  seen?: SeenStore;
  /** По умолчанию все три этапа. Точный этап один — для старого сравнения отпечатков. */
  stages?: DedupStage[];
  /** Канон выбираем среди свежих копий, если хотя бы одна ещё входит в сводку. */
  freshWithinMs?: number;
};
