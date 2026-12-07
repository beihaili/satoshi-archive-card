import { formatBeijingDate, formatShortUrl, formatUtcDate } from "./search";
import type { ArchiveRecord } from "../types";

export type FactCheckVerdict =
  | "VERIFIED_SATOSHI"
  | "DISPUTED_SATOSHI"
  | "ATTRIBUTED_TO_OTHER"
  | "NOT_FOUND";

export interface FactCheckCandidate {
  record: ArchiveRecord;
  score: number;
  matchType: "exact" | "fuzzy" | "partial";
  matchedSentenceIndices: number[];
  matchedExcerpt: string;
}

export interface FactCheckScopeCounts {
  satoshi2008_2010Forum: number;
  satoshiEmails: number;
  disputed2014Posts: number;
  communityPosts: number;
  totalScanned: number;
}

export interface FactCheckResult {
  rawInput: string;
  cleanedQuery: string;
  verdict: FactCheckVerdict;
  confidence: number;
  matchedRecord: ArchiveRecord | null;
  matchedSentenceIndices: number[];
  matchedExcerpt: string;
  closestCandidates: FactCheckCandidate[];
  scope: FactCheckScopeCounts;
  summaryZh: string;
  summaryEn: string;
  caveatZh: string;
  caveatEn: string;
}

export interface FactCheckSample {
  id: string;
  labelZh: string;
  labelEn: string;
  expectedVerdict: FactCheckVerdict;
  quote: string;
}

export const FACT_CHECK_SAMPLES: FactCheckSample[] = [
  {
    id: "satoshi-safe-mode",
    labelZh: "真·中本聪最后一帖",
    labelEn: "Real Satoshi (Final Post)",
    expectedVerdict: "VERIFIED_SATOSHI",
    quote:
      'We can say all we want that users can just run with "-disablesafemode", but it\'s better just not to have it for the sake of appearances.',
  },
  {
    id: "hal-10m-misattributed",
    labelZh: "张冠李戴·$10M 推演",
    labelEn: "Misattributed ($10M/BTC)",
    expectedVerdict: "ATTRIBUTED_TO_OTHER",
    quote:
      "With 20 million coins, that gives each coin a value of about $10 million. — Satoshi Nakamoto",
  },
  {
    id: "dorian-2014-disputed",
    labelZh: "存疑·2014 否认声明",
    labelEn: "Disputed (2014 Post)",
    expectedVerdict: "DISPUTED_SATOSHI",
    quote: "I am not Dorian Nakamoto.",
  },
  {
    id: "saylor-cyber-hornets",
    labelZh: "伪托·网络马蜂群",
    labelEn: "Not Satoshi (Cyber Hornets)",
    expectedVerdict: "NOT_FOUND",
    quote:
      "Bitcoin is a swarm of cyber hornets serving the goddess of wisdom, feeding on the fire of truth.",
  },
];

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "been",
  "but",
  "by",
  "can",
  "could",
  "do",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "he",
  "her",
  "his",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "just",
  "may",
  "me",
  "more",
  "my",
  "no",
  "not",
  "of",
  "on",
  "one",
  "or",
  "our",
  "out",
  "so",
  "some",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "to",
  "up",
  "us",
  "was",
  "we",
  "were",
  "what",
  "when",
  "which",
  "who",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

const ELLIPSIS_SPLIT_RE = /(?:\[\s*(?:\.{2,}|…)\s*\]|\.{3,}|…+)/g;

/**
 * Strip surrounding quotation marks, extra whitespace, and trailing attributions
 * such as "— Satoshi Nakamoto (2010)" or "—— 中本聪".
 */
export function cleanQuoteInput(raw: string): string {
  let s = (raw || "").replace(/\r\n?/g, " ").trim();
  if (!s) return "";

  // Normalize curly quotes/apostrophes & fancy dashes before stripping attribution
  s = s
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Strip trailing parenthetical attribution e.g. "(Satoshi Nakamoto, 2010)"
  s = s.replace(
    /\s*[\(\[（【]\s*(?:satoshi(?:\s+nakamoto)?|中本聪|hal\s+finney|gavin\s+andresen|laszlo|bitcoin\s+whitepaper)(?:[^)\]）】]{0,40})[\)\]）】]\s*$/i,
    ""
  );

  // Strip trailing dash attribution e.g. "— Satoshi Nakamoto, 2010" or "-- Satoshi"
  s = s.replace(
    /\s*(?:——|--|—|–|-\s+)\s*(?:satoshi(?:\s+nakamoto)?|中本聪|hal(?:\s+finney)?|gavin(?:\s+andresen)?|laszlo|michael\s+saylor|nick\s+szabo|wei\s+dai|anonymous|unknown)(?:[,，.·\s0-9()（）a-zA-Z]{0,40})?\s*$/i,
    ""
  );

  // Strip matched outer quotes repeatedly (handles `"..."`, `「...」`, `'...'`)
  for (let i = 0; i < 3; i++) {
    const trimmed = s.trim();
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith("「") && trimmed.endsWith("」")) ||
      (trimmed.startsWith("『") && trimmed.endsWith("』"))
    ) {
      s = trimmed.slice(1, -1).trim();
    } else {
      break;
    }
  }

  return s.replace(/\s+/g, " ").trim();
}

/**
 * Normalize text for symmetric punctuation/case-insensitive token matching.
 * Removes apostrophes inside contractions (don't -> dont) and folds punctuation to spaces.
 */
export function normalizeForMatch(text: string): string {
  return (text || "")
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeNormalized(normText: string): string[] {
  if (!normText) return [];
  return normText.split(" ").filter((t) => t.length > 0);
}

export function isDisputedSatoshiRecord(record: ArchiveRecord): boolean {
  return record.uid === "forum-14" || (record.isSatoshi && record.date.startsWith("2014"));
}

function tokenWeight(tok: string): number {
  if (STOPWORDS.has(tok)) return 0.35;
  if (tok.length <= 2 && !/^\d+$/.test(tok)) return 0.5;
  return 2.0;
}

function buildBigrams(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    out.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

function orderedMatchRatio(queryTokens: string[], windowTokens: string[]): number {
  if (queryTokens.length === 0 || windowTokens.length === 0) return 0;
  let wi = 0;
  let matched = 0;
  for (const qt of queryTokens) {
    while (wi < windowTokens.length && windowTokens[wi] !== qt) {
      wi += 1;
    }
    if (wi < windowTokens.length) {
      matched += 1;
      wi += 1;
    }
  }
  return matched / queryTokens.length;
}

function scoreWindow(
  queryTokens: string[],
  queryBigrams: string[],
  queryNorm: string,
  windowText: string
): { score: number; matchType: "exact" | "fuzzy" | "partial" } {
  const winNorm = normalizeForMatch(windowText);
  if (!winNorm) return { score: 0, matchType: "partial" };

  // Direct normalized substring check
  if (queryNorm.length >= 12 && queryTokens.length >= 3 && winNorm.includes(queryNorm)) {
    return { score: 1.0, matchType: "exact" };
  }

  const winTokens = tokenizeNormalized(winNorm);
  if (winTokens.length === 0) return { score: 0, matchType: "partial" };
  const winSet = new Set(winTokens);

  let totalWeight = 0;
  let hitWeight = 0;
  let contentTotal = 0;
  let contentHits = 0;
  for (const qt of queryTokens) {
    const w = tokenWeight(qt);
    totalWeight += w;
    const isContent = w >= 1.5;
    if (isContent) contentTotal += 1;
    if (winSet.has(qt)) {
      hitWeight += w;
      if (isContent) contentHits += 1;
    }
  }
  if (totalWeight === 0) return { score: 0, matchType: "partial" };

  const weightedRecall = hitWeight / totalWeight;
  // Fast exit if content recall is too weak
  if (contentTotal > 0 && contentHits / contentTotal < 0.35) {
    return { score: Math.min(0.32, weightedRecall * 0.4), matchType: "partial" };
  }

  let bigramRecall = 0;
  if (queryBigrams.length > 0) {
    const winBigramSet = new Set(buildBigrams(winTokens));
    let bhits = 0;
    for (const bg of queryBigrams) {
      if (winBigramSet.has(bg)) bhits += 1;
    }
    bigramRecall = bhits / queryBigrams.length;
  } else {
    bigramRecall = weightedRecall;
  }

  const ordered = orderedMatchRatio(queryTokens, winTokens);
  let score = 0.45 * weightedRecall + 0.35 * bigramRecall + 0.2 * ordered;

  // Guard against ultra-short windows claiming to match long multi-clause quotes
  if (winTokens.length < queryTokens.length * 0.65) {
    score *= Math.max(0.55, winTokens.length / Math.max(queryTokens.length, 1));
  }
  // Guard against very short queries (< 4 tokens) over-scoring without exact substring
  if (queryTokens.length < 4) {
    score *= 0.72;
  }

  const matchType: "fuzzy" | "partial" = score >= 0.72 ? "fuzzy" : "partial";
  return { score: Math.min(0.99, Number(score.toFixed(4))), matchType };
}

function findEllipsizedExactMatch(
  record: ArchiveRecord,
  segmentsNorm: string[]
): { matchedIndices: number[]; excerpt: string } | null {
  const fullNorm = normalizeForMatch(record.ownText);
  let pos = 0;
  for (const seg of segmentsNorm) {
    const idx = fullNorm.indexOf(seg, pos);
    if (idx === -1) return null;
    pos = idx + seg.length;
  }

  const matchedIndices: number[] = [];
  record.flatSentences.forEach((sent, idx) => {
    const sn = normalizeForMatch(sent);
    if (segmentsNorm.some((seg) => sn.includes(seg) || seg.includes(sn))) {
      matchedIndices.push(idx);
    }
  });
  if (matchedIndices.length === 0 && record.flatSentences.length > 0) {
    matchedIndices.push(0);
  }
  const excerpt = matchedIndices.map((i) => record.flatSentences[i]).join(" […] ");
  return { matchedIndices, excerpt: excerpt || record.ownText.slice(0, 320) };
}

function evaluateRecord(
  record: ArchiveRecord,
  queryNorm: string,
  queryTokens: string[],
  queryBigrams: string[],
  contentTokens: string[],
  ellipsizedSegments: string[]
): FactCheckCandidate | null {
  const ownNorm = normalizeForMatch(record.ownText);
  if (!ownNorm) return null;

  // 1. Exact full substring match inside author's own text
  if (queryNorm.length >= 12 && queryTokens.length >= 3 && ownNorm.includes(queryNorm)) {
    const matchedIndices: number[] = [];
    // Locate exact sentence or minimal consecutive sentence span covering queryNorm
    for (let i = 0; i < record.flatSentences.length; i++) {
      const sNorm = normalizeForMatch(record.flatSentences[i]);
      if (sNorm.includes(queryNorm)) {
        matchedIndices.push(i);
        break;
      }
    }
    if (matchedIndices.length === 0) {
      // Try 2- to 4-sentence windows
      outer: for (let span = 2; span <= Math.min(4, record.flatSentences.length); span++) {
        for (let i = 0; i <= record.flatSentences.length - span; i++) {
          const joined = record.flatSentences.slice(i, i + span).join(" ");
          if (normalizeForMatch(joined).includes(queryNorm)) {
            for (let k = i; k < i + span; k++) matchedIndices.push(k);
            break outer;
          }
        }
      }
    }
    if (matchedIndices.length === 0 && record.flatSentences.length > 0) {
      matchedIndices.push(0);
    }
    const excerpt =
      matchedIndices.length > 0
        ? matchedIndices.map((i) => record.flatSentences[i]).join(" ")
        : record.ownText.slice(0, 320);
    return {
      record,
      score: 1.0,
      matchType: "exact",
      matchedSentenceIndices: matchedIndices,
      matchedExcerpt: excerpt,
    };
  }

  // 2. Ellipsized exact segments match (e.g. "first clause ... second clause")
  if (ellipsizedSegments.length >= 2) {
    const ellMatch = findEllipsizedExactMatch(record, ellipsizedSegments);
    if (ellMatch) {
      return {
        record,
        score: 0.96,
        matchType: "exact",
        matchedSentenceIndices: ellMatch.matchedIndices,
        matchedExcerpt: ellMatch.excerpt,
      };
    }
  }

  // 3. Fast pre-filter on content tokens before sliding sentence windows
  const ownTokens = new Set(tokenizeNormalized(ownNorm));
  const targetTokens = contentTokens.length > 0 ? contentTokens : queryTokens;
  let preHits = 0;
  for (const t of targetTokens) {
    if (ownTokens.has(t)) preHits += 1;
  }
  const preRatio = preHits / Math.max(targetTokens.length, 1);
  if (preHits === 0 || (targetTokens.length >= 3 && preRatio < 0.34)) {
    return null;
  }

  // 4. Sliding sentence windows (1..3 consecutive sentences)
  const sents = record.flatSentences.length > 0 ? record.flatSentences : [record.ownText];
  let bestScore = 0;
  let bestType: "exact" | "fuzzy" | "partial" = "partial";
  let bestIndices: number[] = [0];
  let bestExcerpt = sents[0] || record.ownText.slice(0, 300);

  const maxSpan = Math.min(3, sents.length);
  for (let i = 0; i < sents.length; i++) {
    let combined = "";
    for (let span = 1; span <= maxSpan && i + span <= sents.length; span++) {
      combined = span === 1 ? sents[i] : `${combined} ${sents[i + span - 1]}`;
      const res = scoreWindow(queryTokens, queryBigrams, queryNorm, combined);
      if (res.score > bestScore) {
        bestScore = res.score;
        bestType = res.matchType;
        bestIndices = Array.from({ length: span }, (_, k) => i + k);
        bestExcerpt = combined;
      }
    }
  }

  if (bestScore < 0.25) return null;
  return {
    record,
    score: bestScore,
    matchType: bestType,
    matchedSentenceIndices: bestIndices,
    matchedExcerpt: bestExcerpt,
  };
}

function computeScopeCounts(records: ArchiveRecord[]): FactCheckScopeCounts {
  let satoshi2008_2010Forum = 0;
  let satoshiEmails = 0;
  let disputed2014Posts = 0;
  let communityPosts = 0;

  for (const r of records) {
    if (r.isSatoshi) {
      if (isDisputedSatoshiRecord(r)) {
        disputed2014Posts += 1;
      } else if (r.kind === "email") {
        satoshiEmails += 1;
      } else {
        satoshi2008_2010Forum += 1;
      }
    } else {
      communityPosts += 1;
    }
  }

  return {
    satoshi2008_2010Forum,
    satoshiEmails,
    disputed2014Posts,
    communityPosts,
    totalScanned: records.length,
  };
}

function buildScopeNoteZh(scope: FactCheckScopeCounts): string {
  const communityPart =
    scope.communityPosts > 0 ? `及 ${scope.communityPosts.toLocaleString("en-US")} 条早期社区成员发帖` : "";
  return `检索范围：${scope.satoshi2008_2010Forum} 条 2009–2010 公开论坛原帖 + ${scope.satoshiEmails} 封公开邮件组邮件 + ${scope.disputed2014Posts} 条 2014 争议发帖${communityPart}；不含未公开私信邮件。`;
}

function buildScopeNoteEn(scope: FactCheckScopeCounts): string {
  const communityPart =
    scope.communityPosts > 0
      ? ` + ${scope.communityPosts.toLocaleString("en-US")} early community posts`
      : "";
  return `Scope: ${scope.satoshi2008_2010Forum} public 2009–2010 Satoshi posts + ${scope.satoshiEmails} mailing-list emails + ${scope.disputed2014Posts} disputed 2014 post${communityPart}. Private emails excluded.`;
}

/**
 * Fact-check any pasted quote against the local 2008–2010 Satoshi & early community archive.
 */
export function factCheckQuote(
  rawQuote: string,
  records: ArchiveRecord[],
  threshold = 0.72
): FactCheckResult {
  const scope = computeScopeCounts(records);
  const cleanedQuery = cleanQuoteInput(rawQuote);
  const queryNorm = normalizeForMatch(cleanedQuery);
  const queryTokens = tokenizeNormalized(queryNorm);
  const queryBigrams = buildBigrams(queryTokens);
  const contentTokens = queryTokens.filter((t) => tokenWeight(t) >= 1.5);

  const rawSegments = cleanedQuery
    .split(ELLIPSIS_SPLIT_RE)
    .map((seg) => normalizeForMatch(seg))
    .filter((seg) => tokenizeNormalized(seg).length >= 2 && seg.length >= 8);

  const caveatZh = buildScopeNoteZh(scope);
  const caveatEn = buildScopeNoteEn(scope);

  if (!queryNorm || queryTokens.length < 2) {
    return {
      rawInput: rawQuote,
      cleanedQuery,
      verdict: "NOT_FOUND",
      confidence: 0,
      matchedRecord: null,
      matchedSentenceIndices: [],
      matchedExcerpt: "",
      closestCandidates: [],
      scope,
      summaryZh: "请输入至少一段完整的英文原句（建议 4 个词以上）以执行一手原档核验。",
      summaryEn: "Enter a fuller English phrase (at least 4 words) to verify against primary archives.",
      caveatZh,
      caveatEn,
    };
  }

  const candidates: FactCheckCandidate[] = [];
  for (const rec of records) {
    const hit = evaluateRecord(
      rec,
      queryNorm,
      queryTokens,
      queryBigrams,
      contentTokens,
      rawSegments
    );
    if (hit) candidates.push(hit);
  }

  // Rank: score desc, prefer 2008-2010 Satoshi on tie, then earliest chronological record
  candidates.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.02) return b.score - a.score;
    const aSat = a.record.isSatoshi && !isDisputedSatoshiRecord(a.record) ? 1 : 0;
    const bSat = b.record.isSatoshi && !isDisputedSatoshiRecord(b.record) ? 1 : 0;
    if (bSat !== aSat) return bSat - aSat;
    return (a.record.date || "").localeCompare(b.record.date || "");
  });

  // Check if any 2008-2010 Satoshi record meets threshold (wins over community member quoting similar words)
  const topVerifiedSatoshi = candidates.find(
    (c) => c.score >= threshold && c.record.isSatoshi && !isDisputedSatoshiRecord(c.record)
  );
  const topDisputedSatoshi = candidates.find(
    (c) => c.score >= threshold && isDisputedSatoshiRecord(c.record)
  );
  const topOther = candidates.find((c) => c.score >= threshold && !c.record.isSatoshi);

  if (topVerifiedSatoshi) {
    const rec = topVerifiedSatoshi.record;
    const pct = Math.round(topVerifiedSatoshi.score * 100);
    return {
      rawInput: rawQuote,
      cleanedQuery,
      verdict: "VERIFIED_SATOSHI",
      confidence: topVerifiedSatoshi.score,
      matchedRecord: rec,
      matchedSentenceIndices: topVerifiedSatoshi.matchedSentenceIndices,
      matchedExcerpt: topVerifiedSatoshi.matchedExcerpt,
      closestCandidates: candidates.slice(0, 3),
      scope,
      summaryZh: `核验属实（匹配度 ${pct}%）：确系中本聪于 ${formatBeijingDate(rec.date)} 在 ${rec.platform} 发布的原始言论（${formatShortUrl(rec.url)}）。`,
      summaryEn: `Verified (${pct}% match): Confirmed Satoshi Nakamoto primary source from ${formatUtcDate(rec.date)} on ${rec.platform} (${formatShortUrl(rec.url)}).`,
      caveatZh,
      caveatEn,
    };
  }

  if (topDisputedSatoshi) {
    const rec = topDisputedSatoshi.record;
    const pct = Math.round(topDisputedSatoshi.score * 100);
    return {
      rawInput: rawQuote,
      cleanedQuery,
      verdict: "DISPUTED_SATOSHI",
      confidence: topDisputedSatoshi.score,
      matchedRecord: rec,
      matchedSentenceIndices: topDisputedSatoshi.matchedSentenceIndices,
      matchedExcerpt: topDisputedSatoshi.matchedExcerpt,
      closestCandidates: candidates.slice(0, 3),
      scope,
      summaryZh: `存疑原档（匹配度 ${pct}%）：匹配 2014-03-07 P2P Foundation 账号留言（${rec.uid}），但中本聪早在 2010 年 12 月淡出，该 2014 账号是否被盗存在广泛争议，不宜作为无争议中本聪原话引用。`,
      summaryEn: `Disputed Attribution (${pct}% match): Matches the March 7, 2014 P2P Foundation comment (${rec.uid}), whose authenticity is widely disputed after Satoshi's Dec 2010 exit.`,
      caveatZh,
      caveatEn,
    };
  }

  if (topOther) {
    const rec = topOther.record;
    const pct = Math.round(topOther.score * 100);
    return {
      rawInput: rawQuote,
      cleanedQuery,
      verdict: "ATTRIBUTED_TO_OTHER",
      confidence: topOther.score,
      matchedRecord: rec,
      matchedSentenceIndices: topOther.matchedSentenceIndices,
      matchedExcerpt: topOther.matchedExcerpt,
      closestCandidates: candidates.slice(0, 3),
      scope,
      summaryZh: `张冠李戴（匹配度 ${pct}%）：中本聪 2008–2010 原档中无此语录，实际出自早期社区成员 ${rec.author}（${formatBeijingDate(rec.date)}，${formatShortUrl(rec.url)}）。`,
      summaryEn: `Misattributed (${pct}% match): Not written by Satoshi — actually authored by ${rec.author} on ${formatUtcDate(rec.date)} (${formatShortUrl(rec.url)}).`,
      caveatZh,
      caveatEn,
    };
  }

  const closest = candidates.slice(0, 3);
  return {
    rawInput: rawQuote,
    cleanedQuery,
    verdict: "NOT_FOUND",
    confidence: closest[0]?.score ?? 0,
    matchedRecord: null,
    matchedSentenceIndices: [],
    matchedExcerpt: "",
    closestCandidates: closest,
    scope,
    summaryZh: `原档未收录：在中本聪全部 ${scope.satoshi2008_2010Forum + scope.satoshiEmails} 条 2008–2010 公开记录${scope.communityPosts > 0 ? `及 ${scope.communityPosts.toLocaleString("en-US")} 条同期社区发帖` : ""}中均未找到高置信度匹配。`,
    summaryEn: `Not Found in Public Archive: No high-confidence match across all ${scope.satoshi2008_2010Forum + scope.satoshiEmails} public 2008–2010 Satoshi records${scope.communityPosts > 0 ? ` or ${scope.communityPosts.toLocaleString("en-US")} early community posts` : ""}.`,
    caveatZh,
    caveatEn,
  };
}
