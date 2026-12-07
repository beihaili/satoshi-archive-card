import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CURATED_PRESETS } from "../data/presets";
import { buildExcerptParagraphs, fitSingleLine, wrapMixedText } from "./cardRenderer";
import { expandBilingualQuery, prepareRecords, searchArchive } from "./search";
import type { RawArchiveRecord } from "../types";

const dataDir = resolve(__dirname, "../../public/data");
const coreRaw = JSON.parse(
  readFileSync(resolve(dataDir, "satoshi-core.json"), "utf-8")
) as RawArchiveRecord[];
const restRaw = JSON.parse(
  readFileSync(resolve(dataDir, "community-rest.json"), "utf-8")
) as RawArchiveRecord[];

const allRecords = prepareRecords([...coreRaw, ...restRaw]);
const byUid = new Map(allRecords.map((r) => [r.uid, r]));

describe("archive ETL & curated presets integrity", () => {
  it("loads all 3,917 primary-source records (582 Satoshi + 3,335 community)", () => {
    expect(coreRaw.length).toBe(582);
    expect(restRaw.length).toBe(3335);
    expect(allRecords.length).toBe(3917);
  });

  it("verifies every curated preset maps to a real record with valid sentence highlight indices", () => {
    expect(CURATED_PRESETS.length).toBe(16);
    for (const preset of CURATED_PRESETS) {
      const rec = byUid.get(preset.uid);
      expect(rec, `Missing record for preset ${preset.id} (${preset.uid})`).toBeDefined();
      expect(preset.highlightIndices.length).toBeGreaterThan(0);
      for (const idx of preset.highlightIndices) {
        expect(
          rec!.flatSentences[idx],
          `Invalid sentence index ${idx} in preset ${preset.id} (${preset.uid})`
        ).toBeTruthy();
      }
    }
  });
});

describe("bilingual search & ranking engine", () => {
  it("expands Chinese topic queries like '量子' into English primary archive terms", () => {
    const expanded = expandBilingualQuery("量子");
    expect(expanded.usedChineseExpansion).toBe(true);
    expect(expanded.searchTerms).toContain("quantum");

    const { hits } = searchArchive(allRecords, "量子", {
      satoshiOnly: true,
      source: "all",
      year: "all",
    });
    expect(hits.length).toBeGreaterThan(0);
    // Bitcointalk topic=202 #12 (forum-829) must appear near the top
    expect(hits.slice(0, 5).some((h) => h.record.uid === "forum-829")).toBe(true);
  });

  it("supports direct Bitcointalk topic number lookup like 'topic=202'", () => {
    const { hits } = searchArchive(allRecords, "topic=202", {
      satoshiOnly: false,
      source: "all",
      year: "all",
    });
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.every((h) => h.record.bctTopic === 202)).toBe(true);
  });

  it("applies word-boundary matching so short ASCII tokens do not false-match substrings", () => {
    const { hits } = searchArchive(allRecords, "Visa", {
      satoshiOnly: true,
      source: "email",
      year: "2008",
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].record.uid).toBe("email-3");
  });

  it("auto-focuses excerpts on long posts around highlighted sentences", () => {
    const whitepaperEmail = byUid.get("email-1")!;
    const excerpt = buildExcerptParagraphs(whitepaperEmail, [0, 2, 3], true);
    expect(excerpt.length).toBeLessThan(whitepaperEmail.paragraphs.length);
    const hasHighlightedToken = excerpt.some((p) => p.tokens.some((t) => t.highlighted));
    expect(hasHighlightedToken).toBe(true);
  });

  it("fits single lines without appending stray ellipses when text already fits", () => {
    const fakeCtx = {
      measureText: (s: string) => ({ width: s.length * 10 }),
    } as unknown as CanvasRenderingContext2D;
    expect(fitSingleLine(fakeCtx, "satoshi", 200)).toBe("satoshi");
    expect(fitSingleLine(fakeCtx, "A very long title that overflows", 100).endsWith("…")).toBe(true);
  });

  it("ranks exact multi-word phrase matches like 'lost coins' at the top", () => {
    const { hits } = searchArchive(allRecords, "lost coins", {
      satoshiOnly: true,
      source: "all",
      year: "all",
    });
    expect(hits.length).toBeGreaterThan(1);
    expect(hits.slice(0, 2).map((h) => h.record.uid)).toContain("forum-775");
  });

  it("expands canonical acronym 'SPV' to also match Satoshi's 2008 Simplified Payment Verification email", () => {
    const { hits } = searchArchive(allRecords, "SPV", {
      satoshiOnly: true,
      source: "all",
      year: "all",
    });
    expect(hits.some((h) => h.record.uid === "email-3")).toBe(true);
    expect(hits.length).toBeGreaterThanOrEqual(3);
  });

  it("keeps CJK closing punctuation attached to preceding characters instead of starting a new line", () => {
    const fakeCtx = {
      measureText: (s: string) => ({ width: s.length * 10 }),
    } as unknown as CanvasRenderingContext2D;
    const lines = wrapMixedText(fakeCtx, "运行升级后的软件，自动发一笔交易。", 90);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(/^[，。！？：；、”’）》」】]/.test(line)).toBe(false);
    }
  });
});
