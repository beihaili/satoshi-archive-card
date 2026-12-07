import { BILINGUAL_TRIGGERS } from "../data/presets";
import type { ArchiveRecord, RawArchiveRecord, SearchFilters, SearchHit, UiLang } from "../types";

const VIP_AUTHORS: Record<string, number> = {
  "satoshi nakamoto": 3.0,
  satoshi: 3.0,
  "hal finney": 1.8,
  hal: 1.8,
  "gavin andresen": 1.6,
  gavinandresen: 1.6,
  "wei dai": 1.6,
  "nick szabo": 1.6,
  laszlo: 1.4,
  "martti malmi": 1.4,
  sirius: 1.4,
  "sirius-m": 1.4,
  "james a. donald": 1.3,
};

export function prepareRecords(raw: RawArchiveRecord[]): ArchiveRecord[] {
  return raw.map((r) => {
    const flatSentences: string[] = [];
    const paraStrings: string[] = [];
    for (const p of r.paragraphs) {
      paraStrings.push(p.join(" "));
      for (const s of p) {
        flatSentences.push(s);
      }
    }
    const ownText = paraStrings.join("\n\n");
    const quoteText = r.quotes.map((q) => `${q.header}\n${q.text}`).join("\n");
    return {
      ...r,
      ownText,
      quoteText,
      flatSentences,
    };
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildPattern(term: string): RegExp {
  const escaped = escapeRegExp(term);
  if (/^[A-Za-z0-9]{3,}$/.test(term)) {
    return new RegExp(`\\b${escaped}`, "gi");
  }
  return new RegExp(escaped, "gi");
}

function countMatches(text: string, pat: RegExp, cap: number): number {
  if (!text) return 0;
  pat.lastIndex = 0;
  let count = 0;
  while (pat.exec(text) !== null) {
    count += 1;
    if (count >= cap) break;
  }
  return count;
}

export interface ExpandedQuery {
  rawTerms: string[];
  searchTerms: string[];
  expandedTopics: { id: string; labelZh: string; labelEn: string }[];
  usedChineseExpansion: boolean;
}

const ENGLISH_SYNONYMS: Record<string, string[]> = {
  spv: ["Simplified Payment Verification"],
  ecc: ["elliptic curve", "ECDSA"],
  p2p: ["peer-to-peer"],
};

/**
 * Parse raw search input (supports quoted phrases, space-separated tokens, and Chinese-to-English topic triggers).
 */
export function expandBilingualQuery(rawInput: string): ExpandedQuery {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      rawTerms: [],
      searchTerms: [],
      expandedTopics: [],
      usedChineseExpansion: false,
    };
  }

  // Extract quoted phrases or whitespace tokens
  const rawTerms: string[] = [];
  const tokenRe = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(trimmed)) !== null) {
    const tok = (m[1] || m[2] || "").trim();
    if (tok) rawTerms.push(tok);
  }

  const lowerInput = trimmed.toLowerCase();
  const hasCjk = /[\u4e00-\u9fff]/.test(trimmed);
  const expandedTopics: { id: string; labelZh: string; labelEn: string }[] = [];
  const searchTerms: string[] = [];

  // Keep non-CJK terms directly (+ canonical Bitcoin acronyms like SPV -> Simplified Payment Verification)
  for (const t of rawTerms) {
    if (!/[\u4e00-\u9fff]/.test(t) && !searchTerms.includes(t)) {
      searchTerms.push(t);
      const aliases = ENGLISH_SYNONYMS[t.toLowerCase()];
      if (aliases) {
        for (const alias of aliases) {
          if (!searchTerms.some((x) => x.toLowerCase() === alias.toLowerCase())) {
            searchTerms.push(alias);
          }
        }
      }
    }
  }

  // Expand matched Chinese/bilingual topic triggers
  if (hasCjk) {
    for (const trig of BILINGUAL_TRIGGERS) {
      const matched = trig.matchKeywords.some((kw) => lowerInput.includes(kw.toLowerCase()));
      if (matched) {
        expandedTopics.push({
          id: trig.id,
          labelZh: trig.labelZh,
          labelEn: trig.labelEn,
        });
        for (const aq of trig.archiveQueries) {
          if (!searchTerms.some((x) => x.toLowerCase() === aq.toLowerCase())) {
            searchTerms.push(aq);
          }
        }
      }
    }
  }

  return {
    rawTerms,
    searchTerms,
    expandedTopics,
    usedChineseExpansion: hasCjk && expandedTopics.length > 0,
  };
}

function extractBestSnippet(
  record: ArchiveRecord,
  patterns: RegExp[],
  maxLen = 220
): { snippet: string; matchedSentenceIndices: number[] } {
  const sents = record.flatSentences;
  if (!sents.length) {
    const fallback = record.quotes[0]?.text || record.subject;
    return {
      snippet: fallback.length > maxLen ? `${fallback.slice(0, maxLen).trim()}…` : fallback,
      matchedSentenceIndices: [],
    };
  }

  const matchedSentenceIndices: number[] = [];
  let bestIdx = 0;
  let bestHits = -1;

  for (let i = 0; i < sents.length; i++) {
    let hits = 0;
    for (const pat of patterns) {
      pat.lastIndex = 0;
      if (pat.test(sents[i])) hits += 1;
    }
    if (hits > 0) matchedSentenceIndices.push(i);
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = i;
    }
  }

  let windowText = sents[bestIdx];
  if (windowText.length < 110 && bestIdx + 1 < sents.length) {
    windowText = `${windowText} ${sents[bestIdx + 1]}`;
  }
  if (windowText.length > maxLen) {
    windowText = `${windowText.slice(0, maxLen).trim()}…`;
  }

  return {
    snippet: windowText,
    matchedSentenceIndices: matchedSentenceIndices.slice(0, 3),
  };
}

export function searchArchive(
  records: ArchiveRecord[],
  rawQuery: string,
  filters: SearchFilters,
  limit = 60
): { hits: SearchHit[]; expanded: ExpandedQuery } {
  const expanded = expandBilingualQuery(rawQuery);
  const terms = expanded.searchTerms;
  const patterns = terms.map(buildPattern);
  const queryHasText = rawQuery.trim().length > 0;

  // Check if user searched by explicit Bitcointalk topic number like "topic=202" or "#202"
  const explicitTopicMatch = rawQuery.trim().match(/^(?:topic\s*=\s*|#)(\d{1,4})$/i);
  const exactTopicNum = explicitTopicMatch ? parseInt(explicitTopicMatch[1], 10) : null;

  // Exact multi-word phrase boost (e.g. "lost coins" ranks topic=198 #7 first)
  const cleanPhrase = rawQuery.trim().replace(/^["']|["']$/g, "");
  const exactPhrasePat =
    !expanded.usedChineseExpansion && /\s+/.test(cleanPhrase) && !/[\u4e00-\u9fff]/.test(cleanPhrase)
      ? new RegExp(escapeRegExp(cleanPhrase), "i")
      : null;

  const hits: SearchHit[] = [];

  for (const rec of records) {
    if (filters.satoshiOnly && !rec.isSatoshi) continue;
    if (filters.source !== "all" && rec.kind !== filters.source) continue;
    if (filters.year !== "all" && !rec.date.startsWith(filters.year)) continue;

    let score = 1.0;
    const matchedTerms: string[] = [];

    if (queryHasText) {
      if (exactTopicNum !== null) {
        if (rec.bctTopic !== exactTopicNum) continue;
        score = 80;
        matchedTerms.push(`topic=${exactTopicNum}`);
      } else if (patterns.length > 0) {
        let ownHits = 0;
        let subjHits = 0;
        let weightedOwn = 0;
        let weightedQuote = 0;
        let authorHit = false;

        for (let i = 0; i < patterns.length; i++) {
          const pat = patterns[i];
          const inOwn = countMatches(rec.ownText, pat, 5);
          const inSubj = countMatches(rec.subject, pat, 3);
          const inQuote = countMatches(rec.quoteText, pat, 4);
          const inAuthor = countMatches(rec.author, pat, 1);

          // Earlier terms in bilingual expansion carry higher topical specificity
          const termPriority = expanded.usedChineseExpansion ? Math.max(0.6, 1.8 - i * 0.22) : 1.0;

          if (inOwn > 0 || inSubj > 0 || inQuote > 0 || inAuthor > 0) {
            matchedTerms.push(terms[i]);
            ownHits += inOwn;
            subjHits += inSubj;
            weightedOwn += inOwn * termPriority;
            weightedQuote += inQuote * termPriority;
            if (inAuthor > 0) authorHit = true;
          }
        }

        if (matchedTerms.length === 0) continue;

        score =
          weightedOwn * 4.0 +
          subjHits * 3.0 +
          weightedQuote * 0.9 +
          (authorHit ? 6.0 : 0);
        score += matchedTerms.length * 6.0;
        if (!expanded.usedChineseExpansion && terms.length > 1 && matchedTerms.length === terms.length) {
          score += 12.0;
        }
        if (exactPhrasePat) {
          if (exactPhrasePat.test(rec.ownText)) score += 28.0;
          if (exactPhrasePat.test(rec.subject)) score += 16.0;
        }
        if (ownHits === 0 && subjHits === 0 && !authorHit) {
          score *= 0.25;
        }
      } else {
        // Unmapped pure Chinese query: nothing matches English text
        continue;
      }
    }

    const authorKey = rec.author.trim().toLowerCase();
    const authorMult = Math.max(VIP_AUTHORS[authorKey] ?? 1.0, rec.isSatoshi ? 3.0 : 1.0);
    score *= authorMult;

    const len = rec.ownText.length;
    if (len >= 80 && len <= 1200) {
      score += 2.0;
    }

    const { snippet, matchedSentenceIndices } = extractBestSnippet(rec, patterns);
    hits.push({
      record: rec,
      score: Math.round(score * 100) / 100,
      matchedTerms,
      snippet,
      matchedSentenceIndices,
    });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.record.date.localeCompare(b.record.date);
  });

  return { hits: hits.slice(0, limit), expanded };
}

export function formatUtcDate(iso: string): string {
  if (!iso) return "Unknown UTC";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function formatLongForumUtc(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }) + " UTC";
}

export function formatBeijingDate(iso: string): string {
  if (!iso) return "未知时间";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const cst = new Date(d.getTime() + 8 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${cst.getUTCFullYear()}-${pad(cst.getUTCMonth() + 1)}-${pad(cst.getUTCDate())} ${pad(cst.getUTCHours())}:${pad(cst.getUTCMinutes())} 北京时间`;
}

export function formatShortUrl(url: string): string {
  if (!url) return "Stories-about-Bitcoin Primary Archive";
  return url
    .replace(/^https?:\/\/(www\.)?/i, "")
    .replace(/#msg\d+$/i, "")
    .slice(0, 68);
}

export function getPlatformLabel(platform: string, lang: UiLang): string {
  const map: Record<string, { zh: string; en: string }> = {
    bitcointalk: { zh: "BITCOINTALK", en: "BITCOINTALK" },
    p2pfoundation: { zh: "P2P FOUNDATION", en: "P2P FOUNDATION" },
    cryptography: { zh: "密码学邮件组", en: "CRYPTOGRAPHY LIST" },
    "p2p-research": { zh: "P2P-RESEARCH 邮件组", en: "P2P-RESEARCH LIST" },
    "bitcoin-list": { zh: "BITCOIN-LIST 邮件组", en: "BITCOIN-LIST" },
  };
  const found = map[platform.toLowerCase()];
  if (found) return lang === "zh" ? found.zh : found.en;
  return platform.toUpperCase();
}

export function buildDefaultTag(record: ArchiveRecord, lang: UiLang): string {
  const year = record.date ? record.date.slice(0, 4) : "2009";
  const plat = getPlatformLabel(record.platform, lang);
  const archiveWord = lang === "zh" ? "原始档案" : "PRIMARY ARCHIVE";
  if (record.bctTopic) {
    const floor = record.postNum ? ` #${record.postNum}` : "";
    return `${plat} ${year} ${archiveWord}  ·  topic=${record.bctTopic}${floor}`;
  }
  if (record.kind === "email" && record.postNum) {
    return `${plat} ${year} ${archiveWord}  ·  #${record.postNum}`;
  }
  return `${plat} ${year} ${archiveWord}`;
}

export function buildDefaultTitle(record: ArchiveRecord, lang: UiLang): string {
  const datePart = record.date ? record.date.slice(0, 10) : "";
  const cleanSubj = record.subject.replace(/^Re:\s*/i, "").trim();
  if (lang === "zh") {
    return `${datePart}：${record.author} — ${cleanSubj}`;
  }
  return `${datePart} · ${record.author}: ${cleanSubj}`;
}
