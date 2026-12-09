import { formatBeijingDate, formatLongForumUtc, formatShortUrl, formatUtcDate } from "./search";
import type { FactCheckResult, FactCheckVerdict } from "./factCheck";
import type { ArchiveRecord, CardConfig, UiLang } from "../types";

export const CARD_WIDTH = 1600;
export const CARD_HEIGHT = 900;

/**
 * X Article cover bottom-left safe zone on 1600×900 canvas
 * (maps to 160×56px @ 1280×720 + crop margin; keeps `X 文章` badge 100% unobstructed).
 */
export const ARTICLE_COVER_SAFE_ZONE = {
  width: 240,
  height: 140,
} as const;

export interface ArchiveCardRenderOptions {
  articleCoverSafeZone?: boolean;
}

export interface FactCheckCardRenderOptions {
  lang?: UiLang;
  articleCoverSafeZone?: boolean;
  showCstDate?: boolean;
}

export interface SplitClaimLayout {
  active: boolean;
  label: string;
  claimLines: string[];
  stripY: number;
  stripH: number;
  nextTopY: number;
  badgeX: number;
  badgeW: number;
  textX: number;
  textMaxW: number;
  fontSize: number;
  lineHeight: number;
}

export function getArchiveSafeZoneLayout(articleCoverSafeZone: boolean) {
  const padX = 70;
  return {
    safeZoneRect: {
      x: 0,
      y: CARD_HEIGHT - ARTICLE_COVER_SAFE_ZONE.height,
      width: ARTICLE_COVER_SAFE_ZONE.width,
      height: ARTICLE_COVER_SAFE_ZONE.height,
    },
    footerLeftX: articleCoverSafeZone ? ARTICLE_COVER_SAFE_ZONE.width + 20 : padX,
    safeContentMaxY: articleCoverSafeZone ? CARD_HEIGHT - ARTICLE_COVER_SAFE_ZONE.height - 20 : CARD_HEIGHT - 80,
  };
}

/**
 * Pure layout helper for the optional "Viral Claim vs. Primary Text" (流言对照) strip
 * rendered directly above the white 2008–2010 primary archive frame.
 */
export function computeSplitClaimLayout(
  ctx: CanvasRenderingContext2D,
  params: {
    enabled: boolean;
    claimText: string;
    topY: number;
    padX: number;
    contentW: number;
    useZhLabel: boolean;
    useSafeZone: boolean;
  }
): SplitClaimLayout {
  const cleaned = (params.claimText || "").replace(/\s+/g, " ").trim();
  const fontSize = params.useSafeZone ? 20 : 22;
  const lineHeight = params.useSafeZone ? 27 : 30;
  if (!params.enabled || !cleaned) {
    return {
      active: false,
      label: "",
      claimLines: [],
      stripY: params.topY,
      stripH: 0,
      nextTopY: params.topY,
      badgeX: params.padX + 18,
      badgeW: 0,
      textX: params.padX + 18,
      textMaxW: Math.max(200, params.contentW - 36),
      fontSize,
      lineHeight,
    };
  }

  const label = params.useZhLabel ? "网传说法" : "VIRAL CLAIM";
  const badgeFontSize = params.useSafeZone ? 16 : 18;
  ctx.font = `700 ${badgeFontSize}px ${FONT_UI}`;
  const badgeW = Math.ceil(ctx.measureText(label).width + 24);
  const badgeX = params.padX + 18;
  const textX = badgeX + badgeW + 16;
  const textMaxW = Math.max(200, params.padX + params.contentW - 20 - textX);

  ctx.font = `600 ${fontSize}px ${FONT_UI}`;
  const claimLines = wrapMixedText(ctx, cleaned, textMaxW, 2);
  const stripY = params.topY + (params.useSafeZone ? 10 : 14);
  const stripH = Math.max(46, claimLines.length * lineHeight + 16);
  const nextTopY = stripY + stripH + (params.useSafeZone ? 12 : 16);

  return {
    active: true,
    label,
    claimLines,
    stripY,
    stripH,
    nextTopY,
    badgeX,
    badgeW,
    textX,
    textMaxW,
    fontSize,
    lineHeight,
  };
}

const FONT_UI =
  '"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const FONT_FORUM =
  'Verdana, "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
const FONT_MONO =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const COLORS = {
  bg: "#0F141C",
  btcOrange: "#F7931A",
  btcAmber: "#F7B24C",
  titleWhite: "#F5F7FA",
  quoteWhite: "#F0F4F8",
  footerMuted: "#8A96A8",
  cardWhite: "#FFFFFF",
  cardBorder: "#374151",
  sidebarBg: "#F3F5F8",
  sidebarDivider: "#D5DCE6",
  headerDivider: "#E2E8F0",
  forumBlue: "#1D4E89",
  quoteHeaderBlue: "#2B5B84",
  quoteBoxBg: "#F1F5F9",
  quoteBoxBorder: "#CBD5E1",
  quoteBoxText: "#334155",
  bodyInk: "#111827",
  metaMuted: "#64748B",
  highlighter: "#FFF073",
};

interface StyledToken {
  text: string;
  highlighted: boolean;
  muted?: boolean;
}

interface WrappedLine {
  tokens: StyledToken[];
}

interface ExcerptParagraph {
  tokens: StyledToken[];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Wrap mixed Chinese/English plain text into lines that fit maxWidth.
 */
export function wrapMixedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines?: number
): string[] {
  const result: string[] = [];
  const rawParagraphs = text.replace(/\r\n?/g, "\n").split("\n");

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    // Split into CJK single chars or Latin words, keeping trailing CJK/closing punctuation attached (kinsoku)
    const rawUnits = trimmed.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]|[^\s\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+|\s+/g) || [trimmed];
    const units: string[] = [];
    for (const u of rawUnits) {
      if (units.length > 0 && /^[，。！？：；、”’）》」】,.!?;:)]+$/.test(u)) {
        units[units.length - 1] += u;
      } else {
        units.push(u);
      }
    }
    let current = "";

    for (const unit of units) {
      if (/^\s+$/.test(unit) && current === "") continue;
      const candidate = current + unit;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current.trim()) {
          result.push(current.trimEnd());
          if (maxLines && result.length >= maxLines) {
            // Ellipsize last line if overflowed
            const last = result[result.length - 1];
            result[result.length - 1] = forceEllipsizeLine(ctx, last, maxWidth);
            return result;
          }
        }
        if (/^\s+$/.test(unit)) {
          current = "";
        } else if (ctx.measureText(unit).width > maxWidth) {
          // Break overlong token (e.g. URL) char by char
          let chunk = "";
          for (const ch of unit) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              result.push(chunk);
              chunk = ch;
              if (maxLines && result.length >= maxLines) {
                result[result.length - 1] = forceEllipsizeLine(ctx, result[result.length - 1], maxWidth);
                return result;
              }
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = unit;
        }
      }
    }

    if (current.trim()) {
      result.push(current.trimEnd());
      if (maxLines && result.length >= maxLines) {
        return result.slice(0, maxLines);
      }
    }
  }

  return result;
}

function forceEllipsizeLine(ctx: CanvasRenderingContext2D, line: string, maxWidth: number): string {
  let out = line.replace(/[，。,.；;：:\s]+$/, "");
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export function fitSingleLine(ctx: CanvasRenderingContext2D, line: string, maxWidth: number): string {
  if (!line || ctx.measureText(line).width <= maxWidth) {
    return line;
  }
  return forceEllipsizeLine(ctx, line, maxWidth);
}

/**
 * Select paragraphs & sentences to display inside the archive frame,
 * keeping highlighted sentences centered with crisp context when autoFocus is enabled.
 */
export function buildExcerptParagraphs(
  record: ArchiveRecord,
  highlightedIndices: number[],
  autoFocus: boolean
): ExcerptParagraph[] {
  const hlSet = new Set(highlightedIndices);

  // Build paragraph structures with global sentence indices
  const indexedParas: { idx: number; text: string; highlighted: boolean }[][] = [];
  let cursor = 0;
  for (const p of record.paragraphs) {
    const items = p.map((text) => {
      const item = { idx: cursor, text, highlighted: hlSet.has(cursor) };
      cursor += 1;
      return item;
    });
    if (items.length) indexedParas.push(items);
  }

  if (indexedParas.length === 0) {
    const fallback = record.quotes[0]?.text || record.subject;
    return [{ tokens: [{ text: fallback, highlighted: false }] }];
  }

  const totalChars = record.ownText.length;
  let selectedParas = indexedParas;
  let omittedTop = false;
  let omittedBottom = false;

  if (autoFocus && hlSet.size > 0 && totalChars > 460) {
    const matchedParaIndices: number[] = [];
    indexedParas.forEach((p, pi) => {
      if (p.some((s) => s.highlighted)) matchedParaIndices.push(pi);
    });

    if (matchedParaIndices.length > 0) {
      const minP = matchedParaIndices[0];
      const maxP = matchedParaIndices[matchedParaIndices.length - 1];
      omittedTop = minP > 0;
      omittedBottom = maxP < indexedParas.length - 1;
      selectedParas = indexedParas.slice(minP, maxP + 1);

      // If still long (> 650 chars), keep only paragraphs that actually have highlights
      const spanChars = selectedParas
        .map((p) => p.map((s) => s.text).join(" "))
        .join(" ").length;
      if (spanChars > 650) {
        selectedParas = matchedParaIndices.map((pi) => indexedParas[pi]);
      }

      // Trim any individual ultra-long paragraph around its highlighted sentences
      selectedParas = selectedParas.map((p) => {
        const pChars = p.map((s) => s.text).join(" ").length;
        if (pChars <= 460 || p.length <= 4) return p;
        const hlPos = p
          .map((s, i) => (s.highlighted ? i : -1))
          .filter((i) => i >= 0);
        if (!hlPos.length) return p.slice(0, 3);
        const start = Math.max(0, hlPos[0] - 1);
        const end = Math.min(p.length - 1, hlPos[hlPos.length - 1] + 1);
        const sliced = p.slice(start, end + 1);
        const out = [...sliced];
        if (start > 0) {
          out.unshift({ idx: -1, text: "[…]", highlighted: false });
        }
        if (end < p.length - 1) {
          out.push({ idx: -2, text: "[…]", highlighted: false });
        }
        return out;
      });
    }
  }

  const result: ExcerptParagraph[] = [];
  if (omittedTop) {
    result.push({ tokens: [{ text: "[…]", highlighted: false, muted: true }] });
  }

  for (const para of selectedParas) {
    const tokens: StyledToken[] = [];
    para.forEach((sent, sIdx) => {
      const isEllipsis = sent.idx < 0;
      if (sIdx > 0) {
        // Bridge highlight seamlessly between two consecutive highlighted sentences
        const prevHl = para[sIdx - 1].highlighted;
        tokens.push({
          text: " ",
          highlighted: prevHl && sent.highlighted,
        });
      }
      const words = sent.text.split(/(\s+)/).filter((w) => w.length > 0);
      for (const w of words) {
        tokens.push({
          text: w,
          highlighted: sent.highlighted,
          muted: isEllipsis,
        });
      }
    });
    result.push({ tokens });
  }

  if (omittedBottom) {
    result.push({ tokens: [{ text: "[…]", highlighted: false, muted: true }] });
  }

  return result;
}

function wrapStyledParagraph(
  ctx: CanvasRenderingContext2D,
  tokens: StyledToken[],
  maxWidth: number
): WrappedLine[] {
  const lines: WrappedLine[] = [];
  let current: StyledToken[] = [];
  let currentWidth = 0;

  const pushCurrent = () => {
    // Trim trailing whitespace token
    while (current.length > 0 && /^\s+$/.test(current[current.length - 1].text)) {
      current.pop();
    }
    if (current.length > 0) {
      lines.push({ tokens: current });
    }
    current = [];
    currentWidth = 0;
  };

  for (const tok of tokens) {
    const isSpace = /^\s+$/.test(tok.text);
    if (isSpace && current.length === 0) continue;

    const w = ctx.measureText(tok.text).width;
    if (currentWidth + w <= maxWidth || current.length === 0) {
      // Handle single overlong word (e.g. URL)
      if (current.length === 0 && w > maxWidth) {
        let piece = "";
        for (const ch of tok.text) {
          if (ctx.measureText(piece + ch).width > maxWidth && piece) {
            lines.push({ tokens: [{ ...tok, text: piece }] });
            piece = ch;
          } else {
            piece += ch;
          }
        }
        if (piece) {
          current = [{ ...tok, text: piece }];
          currentWidth = ctx.measureText(piece).width;
        }
      } else {
        current.push(tok);
        currentWidth += w;
      }
    } else {
      pushCurrent();
      if (!isSpace) {
        if (w > maxWidth) {
          let piece = "";
          for (const ch of tok.text) {
            if (ctx.measureText(piece + ch).width > maxWidth && piece) {
              lines.push({ tokens: [{ ...tok, text: piece }] });
              piece = ch;
            } else {
              piece += ch;
            }
          }
          if (piece) {
            current = [{ ...tok, text: piece }];
            currentWidth = ctx.measureText(piece).width;
          }
        } else {
          current.push(tok);
          currentWidth = w;
        }
      }
    }
  }
  pushCurrent();

  return lines;
}

function measureStyledLayout(
  ctx: CanvasRenderingContext2D,
  paragraphs: ExcerptParagraph[],
  maxWidth: number,
  fontSize: number
): {
  wrappedParas: WrappedLine[][];
  totalHeight: number;
  lineHeight: number;
  paraGap: number;
} {
  ctx.font = `400 ${fontSize}px ${FONT_FORUM}`;
  const lineHeight = Math.round(fontSize * 1.46);
  const paraGap = Math.round(fontSize * 0.62);
  const wrappedParas = paragraphs.map((p) => wrapStyledParagraph(ctx, p.tokens, maxWidth));

  let totalLines = 0;
  for (const wp of wrappedParas) totalLines += wp.length;
  const totalHeight =
    totalLines * lineHeight + Math.max(0, wrappedParas.length - 1) * paraGap;

  return { wrappedParas, totalHeight, lineHeight, paraGap };
}

function drawStyledLines(
  ctx: CanvasRenderingContext2D,
  wrappedParas: WrappedLine[][],
  startX: number,
  startY: number,
  maxBottomY: number,
  fontSize: number,
  lineHeight: number,
  paraGap: number,
  fontFamily: string
) {
  ctx.font = `400 ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = "top";

  let y = startY;
  for (let pIdx = 0; pIdx < wrappedParas.length; pIdx++) {
    const lines = wrappedParas[pIdx];
    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      if (y + lineHeight > maxBottomY) {
        // Draw gentle truncation marker on overflow
        ctx.fillStyle = COLORS.metaMuted;
        ctx.fillText("…", startX, Math.max(startY, y - 4));
        return;
      }

      const line = lines[lIdx];
      // Pass 1: Draw continuous fluorescent yellow highlight bands behind highlighted tokens
      let x = startX;
      let runStart: number | null = null;
      let runWidth = 0;

      const flushHighlight = () => {
        if (runStart !== null && runWidth > 0) {
          ctx.fillStyle = COLORS.highlighter;
          drawRoundedRect(
            ctx,
            runStart - 4,
            y - 2,
            runWidth + 8,
            Math.round(fontSize * 1.24),
            4
          );
          ctx.fill();
        }
        runStart = null;
        runWidth = 0;
      };

      for (const tok of line.tokens) {
        const w = ctx.measureText(tok.text).width;
        if (tok.highlighted) {
          if (runStart === null) {
            runStart = x;
            runWidth = w;
          } else {
            runWidth += w;
          }
        } else {
          flushHighlight();
        }
        x += w;
      }
      flushHighlight();

      // Pass 2: Draw crisp foreground text
      x = startX;
      for (const tok of line.tokens) {
        const w = ctx.measureText(tok.text).width;
        ctx.fillStyle = tok.muted ? COLORS.metaMuted : COLORS.bodyInk;
        ctx.fillText(tok.text, x, y);
        x += w;
      }

      y += lineHeight;
    }
    if (pIdx < wrappedParas.length - 1) {
      y += paraGap;
    }
  }
}

/**
 * Main 1600×900 Canvas 2D Archive Card Renderer.
 * Mirrors scripts/make_archive_card.py visual system while synthesizing
 * authentic Bitcointalk / P2P Foundation / Mailing List frames from JSON.
 */
export function renderArchiveCard(
  ctx: CanvasRenderingContext2D,
  record: ArchiveRecord,
  config: CardConfig & { articleCoverSafeZone?: boolean },
  uiLang: UiLang,
  options?: ArchiveCardRenderOptions
): void {
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const padX = 70;
  const contentW = W - padX * 2; // 1460
  const useSafeZone = Boolean(options?.articleCoverSafeZone ?? config.articleCoverSafeZone);
  const safeLayout = getArchiveSafeZoneLayout(useSafeZone);

  // 1. Background & Bitcoin-orange top bar
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = COLORS.btcOrange;
  ctx.fillRect(0, 0, W, 8);

  // 2. Top tag & headline
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.font = `700 25px ${FONT_UI}`;
  ctx.fillStyle = COLORS.btcOrange;
  const tagText = (config.tag || "").trim();
  const tagY = useSafeZone ? 32 : 38;
  ctx.fillText(fitSingleLine(ctx, tagText, contentW), padX, tagY);

  const titleRaw = (config.title || record.subject).trim();
  let titleFontSize = useSafeZone ? 40 : 42;
  ctx.font = `700 ${titleFontSize}px ${FONT_UI}`;
  let titleLines = wrapMixedText(ctx, titleRaw, contentW, 2);
  if (titleLines.length > 1) {
    titleFontSize = useSafeZone ? 34 : 36;
    ctx.font = `700 ${titleFontSize}px ${FONT_UI}`;
    titleLines = wrapMixedText(ctx, titleRaw, contentW, 2);
  }
  const titleTopY = useSafeZone ? 70 : 78;
  const titleLineH = Math.round(titleFontSize * 1.24);
  ctx.fillStyle = COLORS.titleWhite;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, padX, titleTopY + idx * titleLineH);
  });
  const headerBottomY = titleTopY + titleLines.length * titleLineH;

  // 2.5 Optional Viral Claim vs. Primary Text strip ("流言对照")
  const splitClaim = computeSplitClaimLayout(ctx, {
    enabled: Boolean(config.showClaimCompare),
    claimText: config.claimText || "",
    topY: headerBottomY,
    padX,
    contentW,
    useZhLabel: config.mode !== "english" && uiLang === "zh",
    useSafeZone,
  });

  if (splitClaim.active) {
    // Recessed crimson-tinted myth strip
    ctx.fillStyle = "#1A1C26";
    drawRoundedRect(ctx, padX, splitClaim.stripY, contentW, splitClaim.stripH, 10);
    ctx.fill();
    ctx.strokeStyle = "#4A3238";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Left vertical crimson accent bar
    ctx.fillStyle = "#D95353";
    drawRoundedRect(ctx, padX, splitClaim.stripY, 6, splitClaim.stripH, 3);
    ctx.fill();

    // Left pill label ("网传说法" / "VIRAL CLAIM")
    const pillH = useSafeZone ? 26 : 28;
    const pillY = splitClaim.stripY + Math.round((splitClaim.stripH - pillH) / 2);
    ctx.fillStyle = "#3E2226";
    drawRoundedRect(ctx, splitClaim.badgeX, pillY, splitClaim.badgeW, pillH, 6);
    ctx.fill();
    ctx.strokeStyle = "#A1464A";
    ctx.lineWidth = 1;
    ctx.stroke();

    const badgeFontSize = useSafeZone ? 16 : 18;
    ctx.font = `700 ${badgeFontSize}px ${FONT_UI}`;
    ctx.fillStyle = "#F3A6A6";
    ctx.textBaseline = "top";
    ctx.fillText(
      splitClaim.label,
      splitClaim.badgeX + 12,
      pillY + Math.round((pillH - badgeFontSize) / 2) - 1
    );

    // Muted claim text with crisp crimson strikethrough
    ctx.font = `600 ${splitClaim.fontSize}px ${FONT_UI}`;
    const textBlockH =
      (splitClaim.claimLines.length - 1) * splitClaim.lineHeight + splitClaim.fontSize;
    const startTextY = splitClaim.stripY + Math.round((splitClaim.stripH - textBlockH) / 2);
    splitClaim.claimLines.forEach((line, idx) => {
      const ly = startTextY + idx * splitClaim.lineHeight;
      ctx.fillStyle = "#A3B1C6";
      ctx.fillText(line, splitClaim.textX, ly);
      const lineW = Math.min(splitClaim.textMaxW, ctx.measureText(line).width);
      ctx.fillStyle = "rgba(217, 96, 96, 0.72)";
      ctx.fillRect(
        splitClaim.textX - 2,
        ly + Math.round(splitClaim.fontSize * 0.54),
        lineW + 4,
        2
      );
    });
  }

  // 3. Pre-measure bottom annotation zone (only shown in bilingual mode or when quoteText provided)
  const hasAnnotation =
    config.mode === "bilingual" &&
    (config.quoteText.trim().length > 0 || config.subLine.trim().length > 0);

  let quoteLines: string[] = [];
  const quoteFontSize = useSafeZone
    ? splitClaim.active
      ? 25
      : 28
    : splitClaim.active
      ? 28
      : 31;
  const quoteLineH = useSafeZone
    ? splitClaim.active
      ? 35
      : 40
    : splitClaim.active
      ? 40
      : 46;
  const subFontSize = useSafeZone ? 21 : splitClaim.active ? 23 : 25;
  const annGap = useSafeZone
    ? splitClaim.active
      ? 16
      : 22
    : splitClaim.active
      ? 22
      : 34;
  let annotationBlockH = 0;

  if (hasAnnotation) {
    ctx.font = `700 ${quoteFontSize}px ${FONT_UI}`;
    const maxQuoteLines = useSafeZone || splitClaim.active ? 2 : 3;
    quoteLines = config.quoteText.trim()
      ? wrapMixedText(ctx, config.quoteText.trim(), contentW - 36, maxQuoteLines)
      : [];
    const hasSub = config.subLine.trim().length > 0;
    annotationBlockH =
      quoteLines.length * quoteLineH +
      (hasSub ? (quoteLines.length ? (useSafeZone ? 8 : 10) : 0) + subFontSize + 6 : 6);
  }

  const footerY = H - 52;
  const frameTopY = splitClaim.active
    ? splitClaim.nextTopY
    : headerBottomY + (useSafeZone ? 18 : 24);
  // Keep frame + shadow + annotation strictly above y=740 when articleCoverSafeZone is active
  const contentFloorY = useSafeZone
    ? hasAnnotation
      ? safeLayout.safeContentMaxY
      : safeLayout.safeContentMaxY - 22
    : footerY - 28;
  const maxFrameBottomY = hasAnnotation
    ? contentFloorY - annotationBlockH - annGap
    : contentFloorY - (useSafeZone ? 0 : 6);
  const availableFrameH = Math.max(200, maxFrameBottomY - frameTopY);

  // 4. Prepare Archive Frame content & auto-fit font size
  const isBitcointalk = record.platform.toLowerCase() === "bitcointalk";
  const isEmail = record.kind === "email";
  const sidebarW = isBitcointalk ? 210 : 0;
  const innerPadX = 28;
  const innerPadTop = 20;
  const innerPadBottom = 22;
  const postPaneX = padX + sidebarW;
  const postPaneW = contentW - sidebarW;
  const textAreaW = postPaneW - innerPadX * 2;

  const postHeaderH = isEmail ? 94 : 66;
  const showQuote = config.showQuoteBlock && record.quotes.length > 0;
  const firstQuote = showQuote ? record.quotes[0] : null;

  // Measure quote box if shown
  let quoteBoxLines: string[] = [];
  let quoteBoxTotalH = 0;
  const quoteBoxFontSize = 17;
  const quoteBoxLineH = 24;
  if (firstQuote) {
    ctx.font = `400 ${quoteBoxFontSize}px ${FONT_FORUM}`;
    const maxQLines = availableFrameH >= 440 ? 3 : 2;
    quoteBoxLines = wrapMixedText(ctx, firstQuote.text, textAreaW - 28, maxQLines);
    quoteBoxTotalH = 24 + quoteBoxLines.length * quoteBoxLineH + 22 + 16; // header + box + bottom margin
  }

  const excerptParas = buildExcerptParagraphs(
    record,
    config.highlightedSentences,
    config.autoFocusExcerpt
  );

  const bodyFontFamily = isEmail ? FONT_FORUM : FONT_FORUM;
  const candidateSizes =
    config.mode === "english"
      ? [28, 26, 24, 22, 20, 18, 16, 15]
      : [25, 23, 21, 19, 17, 16, 15];
  const maxBodyH = Math.max(88, availableFrameH - innerPadTop - postHeaderH - quoteBoxTotalH - innerPadBottom);

  let chosenFontSize = candidateSizes[candidateSizes.length - 1];
  let layout = measureStyledLayout(ctx, excerptParas, textAreaW, chosenFontSize);
  for (const sz of candidateSizes) {
    const attempt = measureStyledLayout(ctx, excerptParas, textAreaW, sz);
    chosenFontSize = sz;
    layout = attempt;
    if (attempt.totalHeight <= maxBodyH) {
      break;
    }
  }

  // Compute handsome actual frame height (don't leave giant empty white space on short 2-line posts)
  const neededFrameH =
    innerPadTop + postHeaderH + quoteBoxTotalH + layout.totalHeight + innerPadBottom + 8;
  const minFrameH = Math.min(availableFrameH, config.mode === "english" ? 340 : 240);
  const actualFrameH = Math.min(availableFrameH, Math.max(minFrameH, neededFrameH));

  // Vertically center the frame+annotation block softly within [frameTopY .. contentFloorY]
  const totalMiddleH = hasAnnotation
    ? actualFrameH + annGap + annotationBlockH
    : actualFrameH;
  const middleAvailableH = Math.max(0, contentFloorY - frameTopY);
  const verticalOffset = Math.max(0, Math.round((middleAvailableH - totalMiddleH) * 0.42));
  const frameY = frameTopY + verticalOffset;

  // 5. Render White Vintage Archive Frame with subtle elevation shadow
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.42)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = COLORS.cardWhite;
  drawRoundedRect(ctx, padX, frameY, contentW, actualFrameH, 14);
  ctx.fill();
  ctx.restore();

  // Clip interior to rounded frame so sidebar & headers respect rounded corners
  ctx.save();
  drawRoundedRect(ctx, padX, frameY, contentW, actualFrameH, 14);
  ctx.clip();

  if (isBitcointalk) {
    // Left vintage Bitcointalk author column
    ctx.fillStyle = COLORS.sidebarBg;
    ctx.fillRect(padX, frameY, sidebarW, actualFrameH);
    ctx.fillStyle = COLORS.sidebarDivider;
    ctx.fillRect(padX + sidebarW - 1, frameY, 1, actualFrameH);

    // Author name
    ctx.fillStyle = COLORS.forumBlue;
    ctx.font = `700 22px ${FONT_FORUM}`;
    ctx.fillText(fitSingleLine(ctx, record.author, sidebarW - 32), padX + 20, frameY + 22);

    // Rank subtitle
    ctx.fillStyle = "#334155";
    ctx.font = `400 15px ${FONT_FORUM}`;
    const rankLine = record.isSatoshi ? "Founder · Sr. Member" : "Bitcointalk Member";
    ctx.fillText(rankLine, padX + 20, frameY + 52);

    // Classic 5-coin rank indicator
    const coinY = frameY + 82;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(padX + 27 + i * 18, coinY, 6, 0, Math.PI * 2);
      ctx.fillStyle = record.isSatoshi ? "#D97706" : i < 2 ? "#94A3B8" : "#CBD5E1";
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Archival metadata lines
    ctx.fillStyle = COLORS.metaMuted;
    ctx.font = `400 14px ${FONT_MONO}`;
    const metaStartY = frameY + 114;
    if (record.bctTopic) {
      ctx.fillText(`topic=${record.bctTopic}`, padX + 20, metaStartY);
    }
    if (record.postNum) {
      ctx.fillText(`post #${record.postNum}`, padX + 20, metaStartY + 22);
    }
    if (record.satoshiId) {
      ctx.fillText(`satoshi #${record.satoshiId}`, padX + 20, metaStartY + 44);
    }
    if (record.date) {
      ctx.fillText(record.date.slice(0, 10), padX + 20, frameY + actualFrameH - 36);
    }
  }

  // Top Header inside Archive Frame
  if (isEmail) {
    ctx.fillStyle = COLORS.sidebarBg;
    ctx.fillRect(padX, frameY, contentW, postHeaderH);
    ctx.fillStyle = COLORS.headerDivider;
    ctx.fillRect(padX, frameY + postHeaderH - 1, contentW, 1);

    const listLabel =
      record.platform === "cryptography"
        ? "The Cryptography Mailing List (metzdowd.com)"
        : record.platform === "p2p-research"
          ? "P2P Foundation Research Mailing List"
          : "bitcoin-list (SourceForge Mailing List)";

    ctx.font = `700 17px ${FONT_MONO}`;
    ctx.fillStyle = COLORS.forumBlue;
    ctx.fillText(
      fitSingleLine(ctx, `From: ${record.author}   |   ${listLabel}`, textAreaW),
      postPaneX + innerPadX,
      frameY + 16
    );
    ctx.font = `600 17px ${FONT_FORUM}`;
    ctx.fillStyle = COLORS.bodyInk;
    ctx.fillText(
      fitSingleLine(ctx, `Subject: ${record.subject}`, textAreaW),
      postPaneX + innerPadX,
      frameY + 42
    );
    ctx.font = `400 15px ${FONT_MONO}`;
    ctx.fillStyle = COLORS.metaMuted;
    const dateLine = config.showCstDate
      ? `Date: ${formatUtcDate(record.date)}  (${formatBeijingDate(record.date)})`
      : `Date: ${record.originalDate || formatLongForumUtc(record.date)}`;
    ctx.fillText(fitSingleLine(ctx, dateLine, textAreaW), postPaneX + innerPadX, frameY + 67);
  } else {
    // Forum post header (Bitcointalk / P2P Foundation)
    const hx = postPaneX + innerPadX;
    const hy = frameY + innerPadTop;

    // Small archive badge + subject
    ctx.fillStyle = COLORS.forumBlue;
    ctx.font = `700 20px ${FONT_FORUM}`;
    const subjectPrefix = isBitcointalk ? "" : `${record.author}  ·  `;
    ctx.fillText(
      fitSingleLine(ctx, `${subjectPrefix}${record.subject}`, textAreaW - 90),
      hx,
      hy
    );

    // Right-aligned floor number
    if (record.postNum) {
      ctx.save();
      ctx.textAlign = "right";
      ctx.font = `600 16px ${FONT_MONO}`;
      ctx.fillStyle = COLORS.metaMuted;
      ctx.fillText(`#${record.postNum}`, postPaneX + postPaneW - innerPadX, hy + 2);
      ctx.restore();
    }

    // Timestamp line
    ctx.font = `400 15px ${FONT_FORUM}`;
    ctx.fillStyle = COLORS.metaMuted;
    const timeStr = config.showCstDate
      ? `${formatLongForumUtc(record.date)}  ·  ${formatBeijingDate(record.date)}`
      : formatLongForumUtc(record.date);
    ctx.fillText(fitSingleLine(ctx, timeStr, textAreaW), hx, hy + 28);

    // Header divider line
    ctx.fillStyle = COLORS.headerDivider;
    ctx.fillRect(hx, frameY + innerPadTop + postHeaderH - 12, textAreaW, 1);
  }

  // Optional Quote Block inside frame
  let bodyStartY = frameY + innerPadTop + postHeaderH;
  if (firstQuote && quoteBoxLines.length > 0) {
    const qx = postPaneX + innerPadX;
    const qy = bodyStartY;

    ctx.font = `700 15px ${FONT_FORUM}`;
    ctx.fillStyle = COLORS.quoteHeaderBlue;
    ctx.fillText(fitSingleLine(ctx, firstQuote.header, textAreaW), qx, qy);

    const boxY = qy + 22;
    const boxH = quoteBoxLines.length * quoteBoxLineH + 18;
    ctx.fillStyle = COLORS.quoteBoxBg;
    drawRoundedRect(ctx, qx, boxY, textAreaW, boxH, 6);
    ctx.fill();
    ctx.strokeStyle = COLORS.quoteBoxBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `400 ${quoteBoxFontSize}px ${FONT_FORUM}`;
    ctx.fillStyle = COLORS.quoteBoxText;
    quoteBoxLines.forEach((ql, i) => {
      ctx.fillText(ql, qx + 14, boxY + 9 + i * quoteBoxLineH);
    });

    bodyStartY = boxY + boxH + 16;
  }

  // Render Author Body with Inline Fluorescent Highlighter
  const maxBodyBottomY = frameY + actualFrameH - innerPadBottom + 4;
  drawStyledLines(
    ctx,
    layout.wrappedParas,
    postPaneX + innerPadX,
    bodyStartY,
    maxBodyBottomY,
    chosenFontSize,
    layout.lineHeight,
    layout.paraGap,
    bodyFontFamily
  );

  ctx.restore(); // End rounded frame clip

  // Crisp outer border around white archive card
  ctx.strokeStyle = COLORS.cardBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, padX, frameY, contentW, actualFrameH, 14);
  ctx.stroke();

  // 6. Bottom Editorial / Bilingual Quote Zone
  if (hasAnnotation) {
    const annY = frameY + actualFrameH + annGap;
    const barH = Math.max(44, annotationBlockH - 4);
    ctx.fillStyle = COLORS.btcOrange;
    drawRoundedRect(ctx, padX, annY + 4, 8, barH, 3);
    ctx.fill();

    ctx.font = `700 ${quoteFontSize}px ${FONT_UI}`;
    ctx.fillStyle = COLORS.quoteWhite;
    quoteLines.forEach((line, i) => {
      ctx.fillText(line, padX + 30, annY + i * quoteLineH);
    });

    if (config.subLine.trim()) {
      ctx.font = `600 ${subFontSize}px ${FONT_UI}`;
      ctx.fillStyle = COLORS.btcAmber;
      const subY = annY + quoteLines.length * quoteLineH + (quoteLines.length ? (useSafeZone ? 8 : 10) : 4);
      ctx.fillText(fitSingleLine(ctx, config.subLine.trim(), contentW - 36), padX + 30, subY);
    }
  }

  // 7. Restrained Watermark & Primary Source Footer
  ctx.font = `400 21px ${FONT_UI}`;
  ctx.textBaseline = "top";

  const watermarkText = "satoshi.bhbtc.xyz  ·  @bhbtc1337";
  const watermarkW = ctx.measureText(watermarkText).width;
  const footerLeftX = safeLayout.footerLeftX;
  const maxSourceW = Math.max(160, W - padX - footerLeftX - watermarkW - 44);

  const sourcePrefix =
    config.mode === "english" || uiLang === "en" ? "Primary Source: " : "一手存档来源：";
  const sourceLabel = `${sourcePrefix}${formatShortUrl(record.url)}`;
  ctx.fillStyle = COLORS.footerMuted;
  ctx.textAlign = "left";
  ctx.fillText(fitSingleLine(ctx, sourceLabel, maxSourceW), footerLeftX, footerY);

  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.footerMuted;
  ctx.fillText(watermarkText, W - padX, footerY);
  ctx.textAlign = "left";
}

interface VerdictVisualTheme {
  accent: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  pillLabelZh: string;
  pillLabelEn: string;
}

const VERDICT_THEMES: Record<FactCheckVerdict, VerdictVisualTheme> = {
  VERIFIED_SATOSHI: {
    accent: "#10B981",
    pillBg: "#064E3B",
    pillBorder: "#34D399",
    pillText: "#6EE7B7",
    pillLabelZh: "核验属实 · 中本聪原话",
    pillLabelEn: "VERIFIED · SATOSHI",
  },
  DISPUTED_SATOSHI: {
    accent: "#F59E0B",
    pillBg: "#451A03",
    pillBorder: "#FBBF24",
    pillText: "#FDE68A",
    pillLabelZh: "存疑 · 2014 争议发帖",
    pillLabelEn: "DISPUTED · 2014 POST",
  },
  ATTRIBUTED_TO_OTHER: {
    accent: "#F97316",
    pillBg: "#431407",
    pillBorder: "#FB923C",
    pillText: "#FDBA74",
    pillLabelZh: "张冠李戴 · 实为他人原话",
    pillLabelEn: "MISATTRIBUTED",
  },
  NOT_FOUND: {
    accent: "#EF4444",
    pillBg: "#450A0A",
    pillBorder: "#F87171",
    pillText: "#FCA5A5",
    pillLabelZh: "原档未收录 · 未见出处",
    pillLabelEn: "NOT IN ARCHIVE",
  },
};

function isHtmlCanvas(
  target: HTMLCanvasElement | CanvasRenderingContext2D
): target is HTMLCanvasElement {
  return "getContext" in target && typeof target.getContext === "function";
}

function resolveCanvasContext(
  target: HTMLCanvasElement | CanvasRenderingContext2D
): CanvasRenderingContext2D {
  if (isHtmlCanvas(target)) {
    if (target.width !== CARD_WIDTH) target.width = CARD_WIDTH;
    if (target.height !== CARD_HEIGHT) target.height = CARD_HEIGHT;
    const ctx = target.getContext("2d");
    if (!ctx) {
      throw new Error("Unable to acquire 2D context for fact-check card canvas");
    }
    return ctx;
  }
  return target;
}

/**
 * Render a 1600×900 dark archival Fact-Check Verdict Card.
 * Guarantees 100% pure English output when `lang: "en"` (zero CJK glyphs)
 * and 100% clear bottom-left 240×140px safe zone when `articleCoverSafeZone: true`.
 */
export function renderFactCheckCard(
  target: HTMLCanvasElement | CanvasRenderingContext2D,
  result: FactCheckResult,
  options?: FactCheckCardRenderOptions
): void {
  const ctx = resolveCanvasContext(target);
  const lang: UiLang = options?.lang ?? "zh";
  const useSafeZone = Boolean(options?.articleCoverSafeZone);
  const showCstDate = options?.showCstDate ?? (lang === "zh");
  const safeLayout = getArchiveSafeZoneLayout(useSafeZone);

  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const padX = 70;
  const contentW = W - padX * 2; // 1460
  const theme = VERDICT_THEMES[result.verdict];
  const pct = Math.round(result.confidence * 100);
  const satPublicCount = result.scope.satoshi2008_2010Forum + result.scope.satoshiEmails;

  // 1. Dark archival backdrop & verdict-colored top bar
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = theme.accent;
  ctx.fillRect(0, 0, W, 8);

  // 2. Top metadata tag
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = COLORS.btcOrange;
  const topTag =
    lang === "en"
      ? `SATOSHI ARCHIVE FACT-CHECK  ·  2008–2010 PRIMARY CORPUS (${result.scope.totalScanned.toLocaleString("en-US")} RECORDS)`
      : `中本聪一手档案鉴伪  ·  2008–2010 原始语料库（${result.scope.totalScanned.toLocaleString("en-US")} 条实查）`;
  ctx.fillText(fitSingleLine(ctx, topTag, contentW), padX, 34);

  // 3. Verdict Pill + Main Headline + Confidence Chip
  const rowY = 74;
  const pillText = lang === "en" ? theme.pillLabelEn : theme.pillLabelZh;
  ctx.font = `700 24px ${FONT_UI}`;
  const pillTextW = ctx.measureText(pillText).width;
  const pillW = Math.ceil(pillTextW + 38);
  const pillH = 48;

  ctx.fillStyle = theme.pillBg;
  drawRoundedRect(ctx, padX, rowY, pillW, pillH, 10);
  ctx.fill();
  ctx.strokeStyle = theme.pillBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = theme.pillText;
  ctx.fillText(pillText, padX + 19, rowY + 12);

  // Right-side confidence/scope chip
  const rightChipText =
    result.verdict === "NOT_FOUND"
      ? lang === "en"
        ? `0 / ${satPublicCount} Satoshi Records`
        : `${satPublicCount} 条中本聪原档 0 命中`
      : lang === "en"
        ? `Confidence ${pct}%`
        : `文本匹配度 ${pct}%`;
  ctx.font = `600 20px ${FONT_MONO}`;
  const rightChipW = Math.ceil(ctx.measureText(rightChipText).width + 30);
  const rightChipX = W - padX - rightChipW;
  ctx.fillStyle = "#161F2C";
  drawRoundedRect(ctx, rightChipX, rowY + 4, rightChipW, 40, 8);
  ctx.fill();
  ctx.strokeStyle = "#2E3B4E";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#CBD5E1";
  ctx.fillText(rightChipText, rightChipX + 15, rowY + 10);

  // Main verdict headline between pill and right chip
  const rec = result.matchedRecord;
  let headline = "";
  if (result.verdict === "VERIFIED_SATOSHI" && rec) {
    headline =
      lang === "en"
        ? `Confirmed Satoshi Nakamoto Primary Source (${rec.date.slice(0, 4)})`
        : `核验属实：确系中本聪 ${rec.date.slice(0, 4)} 年一手原档`;
  } else if (result.verdict === "DISPUTED_SATOSHI") {
    headline =
      lang === "en"
        ? "Disputed 2014 Comment — Outside 2008–2010 Consensus"
        : "仅见于 2014 争议账号留言，不宜作无争议原话";
  } else if (result.verdict === "ATTRIBUTED_TO_OTHER" && rec) {
    headline =
      lang === "en"
        ? `Not Satoshi — Actually Written by ${rec.author}`
        : `并非中本聪所写，实为 ${rec.author} 原始发言`;
  } else {
    headline =
      lang === "en"
        ? "No Match in Public 2008–2010 Satoshi Archive"
        : "中本聪 2008–2010 公开原档中未找到此语录";
  }
  const headlineX = padX + pillW + 22;
  const headlineMaxW = Math.max(240, rightChipX - headlineX - 20);
  ctx.font = `700 32px ${FONT_UI}`;
  ctx.fillStyle = COLORS.titleWhite;
  ctx.fillText(fitSingleLine(ctx, headline, headlineMaxW), headlineX, rowY + 7);

  // 4. Section 1: Claimed Quote Box (y = 144..312)
  const claimY = 144;
  const claimTextRaw = (result.cleanedQuery || result.rawInput || "").trim();
  const displayClaim = claimTextRaw ? `"${claimTextRaw}"` : lang === "en" ? "(Empty quote)" : "（未输入语录）";

  ctx.font = `600 28px ${FONT_UI}`;
  const claimLines = wrapMixedText(ctx, displayClaim, contentW - 64, 3);
  const claimLineH = 40;
  const claimBoxH = Math.max(118, 48 + claimLines.length * claimLineH + 22);

  ctx.fillStyle = "#161E2B";
  drawRoundedRect(ctx, padX, claimY, contentW, claimBoxH, 12);
  ctx.fill();
  ctx.strokeStyle = "#2A3648";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left vertical verdict stripe on Claimed Quote Box
  ctx.fillStyle = theme.accent;
  drawRoundedRect(ctx, padX, claimY, 8, claimBoxH, 4);
  ctx.fill();

  ctx.font = `700 16px ${FONT_MONO}`;
  ctx.fillStyle = COLORS.footerMuted;
  ctx.fillText(lang === "en" ? "CLAIMED QUOTE" : "待核验语录", padX + 28, claimY + 16);

  ctx.font = `600 28px ${FONT_UI}`;
  ctx.fillStyle = COLORS.quoteWhite;
  claimLines.forEach((ln, idx) => {
    ctx.fillText(ln, padX + 28, claimY + 46 + idx * claimLineH);
  });

  // 5. Section 2: Primary-Source Evidence or Audit Report (strictly capped above safeContentMaxY)
  const evidenceTopY = claimY + claimBoxH + 24;
  const sectionFloorY = useSafeZone ? safeLayout.safeContentMaxY : H - 84;
  const evidenceAvailH = Math.max(250, sectionFloorY - evidenceTopY);

  if (rec) {
    // Reserve lower takeaway strip inside available height
    const noteStripH = 74;
    const whiteBoxH = Math.max(170, evidenceAvailH - noteStripH - 18);

    // Crisp white primary-source evidence box
    ctx.fillStyle = COLORS.cardWhite;
    drawRoundedRect(ctx, padX, evidenceTopY, contentW, whiteBoxH, 12);
    ctx.fill();
    ctx.strokeStyle = COLORS.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Header inside white evidence frame
    ctx.save();
    drawRoundedRect(ctx, padX, evidenceTopY, contentW, whiteBoxH, 12);
    ctx.clip();

    const frameHeaderH = 74;
    ctx.fillStyle = COLORS.sidebarBg;
    ctx.fillRect(padX, evidenceTopY, contentW, frameHeaderH);
    ctx.fillStyle = COLORS.headerDivider;
    ctx.fillRect(padX, evidenceTopY + frameHeaderH - 1, contentW, 1);

    const platformTag =
      rec.platform === "bitcointalk"
        ? `Bitcointalk${rec.bctTopic ? ` · topic=${rec.bctTopic}` : ""}${rec.postNum ? ` #${rec.postNum}` : ""}`
        : rec.platform === "cryptography"
          ? "The Cryptography Mailing List"
          : rec.platform;
    const dateDisplay = showCstDate && lang === "zh"
      ? `${formatBeijingDate(rec.date)} (${formatUtcDate(rec.date)})`
      : formatLongForumUtc(rec.date);

    ctx.font = `700 21px ${FONT_FORUM}`;
    ctx.fillStyle = COLORS.forumBlue;
    const authorHeader =
      lang === "en"
        ? `Actual Author: ${rec.author}   |   ${platformTag}`
        : `原始作者：${rec.author}   |   ${platformTag}`;
    ctx.fillText(fitSingleLine(ctx, authorHeader, contentW - 56), padX + 28, evidenceTopY + 14);

    ctx.font = `400 16px ${FONT_MONO}`;
    ctx.fillStyle = COLORS.metaMuted;
    const subHeader = `${dateDisplay}   ·   ${rec.subject}`;
    ctx.fillText(fitSingleLine(ctx, subHeader, contentW - 56), padX + 28, evidenceTopY + 44);

    // Highlighted verbatim primary excerpt inside white box
    const excerptPara = buildExcerptParagraphs(rec, result.matchedSentenceIndices, true);
    const bodyMaxW = contentW - 56;
    const bodyStartY = evidenceTopY + frameHeaderH + 20;
    const bodyMaxH = Math.max(80, whiteBoxH - frameHeaderH - 36);
    const sizes = [25, 23, 21, 19, 17, 16];
    let chosenSz = sizes[sizes.length - 1];
    let laidOut = measureStyledLayout(ctx, excerptPara, bodyMaxW, chosenSz);
    for (const sz of sizes) {
      const attempt = measureStyledLayout(ctx, excerptPara, bodyMaxW, sz);
      chosenSz = sz;
      laidOut = attempt;
      if (attempt.totalHeight <= bodyMaxH) break;
    }

    drawStyledLines(
      ctx,
      laidOut.wrappedParas,
      padX + 28,
      bodyStartY,
      evidenceTopY + whiteBoxH - 14,
      chosenSz,
      laidOut.lineHeight,
      laidOut.paraGap,
      FONT_FORUM
    );
    ctx.restore();

    // Concise bottom takeaway strip (still strictly <= sectionFloorY)
    const noteY = evidenceTopY + whiteBoxH + 18;
    ctx.fillStyle = "#161E2B";
    drawRoundedRect(ctx, padX, noteY, contentW, noteStripH, 10);
    ctx.fill();
    ctx.strokeStyle = theme.pillBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const takeawayText = lang === "en" ? result.summaryEn : result.summaryZh;
    ctx.font = `600 22px ${FONT_UI}`;
    ctx.fillStyle = COLORS.quoteWhite;
    const noteLines = wrapMixedText(ctx, takeawayText, contentW - 44, 2);
    const noteTextY = noteLines.length === 1 ? noteY + 24 : noteY + 12;
    noteLines.forEach((ln, idx) => {
      ctx.fillText(ln, padX + 22, noteTextY + idx * 28);
    });
  } else {
    // NOT_FOUND: Clean structured Corpus Audit Card + Honest Scope Caveat
    const auditH = Math.min(evidenceAvailH, 390);
    ctx.fillStyle = "#141C27";
    drawRoundedRect(ctx, padX, evidenceTopY, contentW, auditH, 12);
    ctx.fill();
    ctx.strokeStyle = "#2E3B4E";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 18px ${FONT_MONO}`;
    ctx.fillStyle = theme.pillText;
    ctx.fillText(
      lang === "en" ? "CORPUS AUDIT LOG  ·  ZERO HIGH-CONFIDENCE MATCH" : "一手语料库实查日志  ·  高置信度 0 命中",
      padX + 30,
      evidenceTopY + 24
    );

    const rows =
      lang === "en"
        ? [
            `[ 0 MATCH ]  ${result.scope.satoshi2008_2010Forum} public 2009–2010 Satoshi forum posts (Bitcointalk & P2P Foundation)`,
            `[ 0 MATCH ]  ${result.scope.satoshiEmails} public 2008–2010 Satoshi mailing-list emails + ${result.scope.disputed2014Posts} disputed 2014 post`,
            `[ 0 MATCH ]  ${result.scope.communityPosts.toLocaleString("en-US")} early community posts (Hal Finney, Gavin Andresen, Laszlo, etc.)`,
          ]
        : [
            `[ 0 命中 ]  中本聪 2009–2010 公开论坛原帖 ${result.scope.satoshi2008_2010Forum} 条（Bitcointalk 与 P2P Foundation）`,
            `[ 0 命中 ]  中本聪 2008–2010 公开邮件组 ${result.scope.satoshiEmails} 封 + 2014 争议留言 ${result.scope.disputed2014Posts} 条`,
            `[ 0 命中 ]  早期社区成员发帖 ${result.scope.communityPosts.toLocaleString("en-US")} 条（Hal Finney / Gavin Andresen / Laszlo 等）`,
          ];

    ctx.font = `500 23px ${FONT_UI}`;
    rows.forEach((row, idx) => {
      const ry = evidenceTopY + 66 + idx * 52;
      ctx.fillStyle = "#1D283A";
      drawRoundedRect(ctx, padX + 30, ry, contentW - 60, 42, 8);
      ctx.fill();
      ctx.fillStyle = COLORS.quoteWhite;
      ctx.fillText(fitSingleLine(ctx, row, contentW - 92), padX + 46, ry + 9);
    });

    // Honest scope caveat band at bottom of audit card
    const caveatBoxY = evidenceTopY + auditH - 96;
    ctx.fillStyle = "#2A1F12";
    drawRoundedRect(ctx, padX + 30, caveatBoxY, contentW - 60, 74, 8);
    ctx.fill();
    ctx.strokeStyle = "#B45309";
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.font = `700 15px ${FONT_MONO}`;
    ctx.fillStyle = "#FBBF24";
    ctx.fillText(
      lang === "en" ? "HONEST SCOPE CAVEAT" : "核验口径边界声明",
      padX + 48,
      caveatBoxY + 12
    );
    ctx.font = `400 20px ${FONT_UI}`;
    ctx.fillStyle = "#FDE68A";
    const caveatLine =
      lang === "en"
        ? "Covers all public 2008–2010 Satoshi forum & mailing-list archives. Private emails or unarchived messages are excluded."
        : "仅覆盖全部 2008–2010 公开论坛与邮件组一手档案，不含未公开的私人往来邮件或后世二次转述。";
    ctx.fillText(fitSingleLine(ctx, caveatLine, contentW - 96), padX + 48, caveatBoxY + 38);
  }

  // 6. Footer (respects articleCoverSafeZone: footerLeftX = 260 when true)
  const footerY = H - 52;
  ctx.font = `400 21px ${FONT_UI}`;
  ctx.textBaseline = "top";
  const watermarkText = "satoshi.bhbtc.xyz  ·  @bhbtc1337";
  const watermarkW = ctx.measureText(watermarkText).width;
  const footerLeftX = safeLayout.footerLeftX;
  const maxSourceW = Math.max(160, W - padX - footerLeftX - watermarkW - 44);

  const footerLeft = rec
    ? `${lang === "en" ? "Primary Source: " : "一手存档来源："}${formatShortUrl(rec.url)}`
    : lang === "en"
      ? "Corpus: Stories about Bitcoin (CC BY-SA 4.0)"
      : "语料来源：《比特币那些事儿》（CC BY-SA 4.0）";

  ctx.fillStyle = COLORS.footerMuted;
  ctx.textAlign = "left";
  ctx.fillText(fitSingleLine(ctx, footerLeft, maxSourceW), footerLeftX, footerY);

  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.footerMuted;
  ctx.fillText(watermarkText, W - padX, footerY);
  ctx.textAlign = "left";
}
