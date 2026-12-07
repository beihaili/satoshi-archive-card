import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ARTICLE_COVER_SAFE_ZONE,
  CARD_HEIGHT,
  renderFactCheckCard,
} from "./cardRenderer";
import {
  FACT_CHECK_SAMPLES,
  cleanQuoteInput,
  factCheckQuote,
} from "./factCheck";
import { prepareRecords } from "./search";
import type { RawArchiveRecord } from "../types";

const dataDir = resolve(__dirname, "../../public/data");
const coreRaw = JSON.parse(
  readFileSync(resolve(dataDir, "satoshi-core.json"), "utf-8")
) as RawArchiveRecord[];
const restRaw = JSON.parse(
  readFileSync(resolve(dataDir, "community-rest.json"), "utf-8")
) as RawArchiveRecord[];

const allRecords = prepareRecords([...coreRaw, ...restRaw]);

function createRecordingCanvasContext() {
  const textCalls: Array<{ text: string; x: number; y: number; align: string }> = [];
  const ctx: Record<string, unknown> = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textBaseline: "top",
    textAlign: "left",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    clearRect: () => {},
    fillRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    arcTo: () => {},
    arc: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    save: () => {},
    restore: () => {},
    clip: () => {},
    measureText: (s: string) => ({ width: s.length * 10 }),
    fillText(text: string, x: number, y: number) {
      textCalls.push({ text, x, y, align: String(ctx.textAlign) });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, textCalls };
}

describe("quote fact-check normalization & cleaning", () => {
  it("strips curly quotes, extra whitespace, and trailing attributions cleanly", () => {
    expect(
      cleanQuoteInput('  “Lost coins only make everyone else’s coins worth slightly more.” — Satoshi Nakamoto, 2010 ')
    ).toBe("Lost coins only make everyone else's coins worth slightly more.");

    expect(
      cleanQuoteInput('「I am not Dorian Nakamoto.」 —— 中本聪')
    ).toBe("I am not Dorian Nakamoto.");

    expect(
      cleanQuoteInput('“Alert messages are signed with a private key that only I have.” (Satoshi Nakamoto)')
    ).toBe("Alert messages are signed with a private key that only I have.");
  });
});

describe("quote fact-check engine (4 verdict tiers on real 3,917-record corpus)", () => {
  it("classifies verified 2008–2010 Satoshi quotes (exact, curly-quoted, ellipsized, and fuzzy)", () => {
    const exact = factCheckQuote(
      '“Alert messages are signed with a private key that only I have.” — Satoshi Nakamoto',
      allRecords
    );
    expect(exact.verdict).toBe("VERIFIED_SATOSHI");
    expect(exact.confidence).toBe(1);
    expect(exact.matchedRecord?.uid).toBe("forum-2561");
    expect(exact.matchedSentenceIndices).toContain(2);

    // Ellipsized non-adjacent clauses from forum-3845
    const ellipsized = factCheckQuote(
      'Removed "safe mode" alerts ... better just not to have it for the sake of appearances',
      allRecords
    );
    expect(ellipsized.verdict).toBe("VERIFIED_SATOSHI");
    expect(ellipsized.matchedRecord?.uid).toBe("forum-3845");
    expect(ellipsized.confidence).toBeGreaterThanOrEqual(0.95);

    // Slight typo / minor word change fuzzy match on forum-1603
    const fuzzy = factCheckQuote(
      "If you do not believe me or don't get it, I don't have time to try to convince you, sorry",
      allRecords
    );
    expect(fuzzy.verdict).toBe("VERIFIED_SATOSHI");
    expect(fuzzy.matchedRecord?.uid).toBe("forum-1603");
    expect(fuzzy.confidence).toBeGreaterThanOrEqual(0.72);
  });

  it("classifies the 2014 Dorian denial as DISPUTED_SATOSHI", () => {
    const res = factCheckQuote("I am not Dorian Nakamoto.", allRecords);
    expect(res.verdict).toBe("DISPUTED_SATOSHI");
    expect(res.matchedRecord?.uid).toBe("forum-14");
    expect(res.scope.satoshi2008_2010Forum).toBe(542);
    expect(res.scope.satoshiEmails).toBe(39);
    expect(res.scope.disputed2014Posts).toBe(1);
    expect(res.scope.communityPosts).toBe(3335);
  });

  it("catches misattributions written by early community members as ATTRIBUTED_TO_OTHER", () => {
    const halRes = factCheckQuote(
      "With 20 million coins, that gives each coin a value of about $10 million. — Satoshi Nakamoto",
      allRecords
    );
    expect(halRes.verdict).toBe("ATTRIBUTED_TO_OTHER");
    expect(halRes.matchedRecord?.uid).toBe("email-34");
    expect(halRes.matchedRecord?.author).toBe("Hal Finney");

    const halMoneyChangers = factCheckQuote(
      "Without them, Bitcoin is back to being play money.",
      allRecords
    );
    expect(halMoneyChangers.verdict).toBe("ATTRIBUTED_TO_OTHER");
    expect(halMoneyChangers.matchedRecord?.uid).toBe("forum-3305");
  });

  it("returns NOT_FOUND with honest scope note for fabricated or non-Satoshi viral quotes", () => {
    const saylor = factCheckQuote(
      "Bitcoin is a swarm of cyber hornets serving the goddess of wisdom, feeding on the fire of truth.",
      allRecords
    );
    expect(saylor.verdict).toBe("NOT_FOUND");
    expect(saylor.matchedRecord).toBeNull();
    expect(saylor.caveatEn).toContain("542 public 2009–2010 Satoshi posts");
    expect(saylor.caveatEn).toContain("Private emails excluded");

    const baton = factCheckQuote("I plan to pass the baton to the community.", allRecords);
    expect(baton.verdict).toBe("NOT_FOUND");
    expect(baton.matchedRecord).toBeNull();
  });

  it("verifies all 4 curated FACT_CHECK_SAMPLES hit their expected verdicts", () => {
    expect(FACT_CHECK_SAMPLES.length).toBe(4);
    for (const sample of FACT_CHECK_SAMPLES) {
      const res = factCheckQuote(sample.quote, allRecords);
      expect(res.verdict, `Sample ${sample.id} returned unexpected verdict`).toBe(
        sample.expectedVerdict
      );
    }
  });
});

describe("renderFactCheckCard canvas output & safe-zone guarantees", () => {
  it("renders zero CJK characters in pure English mode (lang: 'en') and honors safe zone", () => {
    const cjkRe = /[\u4e00-\u9fff]/;
    const safeTopY = CARD_HEIGHT - ARTICLE_COVER_SAFE_ZONE.height;

    for (const sample of FACT_CHECK_SAMPLES) {
      const res = factCheckQuote(sample.quote, allRecords);
      const { ctx, textCalls } = createRecordingCanvasContext();
      renderFactCheckCard(ctx, res, { lang: "en", articleCoverSafeZone: true });

      expect(textCalls.length).toBeGreaterThan(5);
      for (const call of textCalls) {
        expect(cjkRe.test(call.text), `Unexpected CJK in EN card (${sample.id}): ${call.text}`).toBe(
          false
        );
      }

      const safeZoneViolations = textCalls.filter(
        (c) => c.align === "left" && c.y >= safeTopY - 10 && c.x < ARTICLE_COVER_SAFE_ZONE.width
      );
      expect(safeZoneViolations).toEqual([]);
    }
  });

  it("renders Chinese verdict cards cleanly for both matched and NOT_FOUND verdicts", () => {
    const matched = factCheckQuote(FACT_CHECK_SAMPLES[0].quote, allRecords);
    const notFound = factCheckQuote(FACT_CHECK_SAMPLES[3].quote, allRecords);

    const rec1 = createRecordingCanvasContext();
    renderFactCheckCard(rec1.ctx, matched, { lang: "zh", articleCoverSafeZone: false });
    expect(rec1.textCalls.some((c) => c.text.includes("核验属实"))).toBe(true);

    const rec2 = createRecordingCanvasContext();
    renderFactCheckCard(rec2.ctx, notFound, { lang: "zh", articleCoverSafeZone: true });
    expect(rec2.textCalls.some((c) => c.text.includes("原档未收录"))).toBe(true);
    const safeTopY = CARD_HEIGHT - ARTICLE_COVER_SAFE_ZONE.height;
    const violations = rec2.textCalls.filter(
      (c) => c.align === "left" && c.y >= safeTopY - 10 && c.x < ARTICLE_COVER_SAFE_ZONE.width
    );
    expect(violations).toEqual([]);
  });
});
