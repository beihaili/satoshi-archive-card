export type ArchiveKind = "forum" | "email";

export type ArchivePlatform =
  | "bitcointalk"
  | "p2pfoundation"
  | "cryptography"
  | "p2p-research"
  | "bitcoin-list"
  | string;

export interface ArchiveQuote {
  header: string;
  text: string;
}

export interface RawArchiveRecord {
  uid: string;
  kind: ArchiveKind;
  platform: ArchivePlatform;
  id: number;
  threadId: number;
  threadKey: string;
  bctTopic: number | null;
  postNum: string;
  satoshiId: number | null;
  isSatoshi: boolean;
  author: string;
  subject: string;
  date: string;
  originalDate?: string;
  url: string;
  quotes: ArchiveQuote[];
  paragraphs: string[][];
}

export interface ArchiveRecord extends RawArchiveRecord {
  ownText: string;
  quoteText: string;
  flatSentences: string[];
}

export interface ThreadMeta {
  threadKey: string;
  kind: ArchiveKind;
  threadId: number;
  title: string;
  platform: ArchivePlatform;
  bctTopic: number | null;
  date: string;
  postCount: number;
  satoshiCount: number;
}

export interface ArchiveManifest {
  schemaVersion: number;
  builtAt: string;
  counts: {
    total: number;
    satoshiTotal: number;
    satoshiForum: number;
    satoshiEmail: number;
    communityTotal: number;
    forumTotal: number;
    emailTotal: number;
    threadTotal: number;
  };
  bytes: {
    satoshiCore: number;
    communityRest: number;
    threadsMeta: number;
  };
  attribution: {
    sourceBook: string;
    sourceRepo: string;
    toolHandle: string;
    toolDomain: string;
  };
}

export type UiLang = "zh" | "en";
export type CardLayoutMode = "bilingual" | "english";

export interface SearchFilters {
  satoshiOnly: boolean;
  source: "all" | "forum" | "email";
  year: "all" | "2008" | "2009" | "2010";
}

export interface SearchHit {
  record: ArchiveRecord;
  score: number;
  matchedTerms: string[];
  snippet: string;
  matchedSentenceIndices: number[];
}

export interface CuratedPreset {
  id: string;
  uid: string;
  chipZh: string;
  chipEn: string;
  category: string;
  highlightIndices: number[];
  showQuote: boolean;
  tagZh?: string;
  tagEn?: string;
  titleZh: string;
  titleEn: string;
  quoteZh: string;
  quoteEn: string;
  subZh: string;
  subEn: string;
  claimZh?: string;
  claimEn?: string;
  enableClaimCompare?: boolean;
}

export interface CardConfig {
  mode: CardLayoutMode;
  tag: string;
  title: string;
  quoteText: string;
  subLine: string;
  showQuoteBlock: boolean;
  autoFocusExcerpt: boolean;
  showCstDate: boolean;
  highlightedSentences: number[];
  showClaimCompare?: boolean;
  claimText?: string;
}
