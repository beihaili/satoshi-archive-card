import { formatBeijingDate, formatLongForumUtc, formatShortUrl, formatUtcDate } from "./search";
import type { ArchiveRecord, CardConfig, UiLang } from "../types";

export const CARD_WIDTH = 1600;
export const CARD_HEIGHT = 900;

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
  config: CardConfig,
  uiLang: UiLang
): void {
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const padX = 70;
  const contentW = W - padX * 2; // 1460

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
  ctx.fillText(fitSingleLine(ctx, tagText, contentW), padX, 38);

  const titleRaw = (config.title || record.subject).trim();
  let titleFontSize = 42;
  ctx.font = `700 ${titleFontSize}px ${FONT_UI}`;
  let titleLines = wrapMixedText(ctx, titleRaw, contentW, 2);
  if (titleLines.length > 1) {
    titleFontSize = 36;
    ctx.font = `700 ${titleFontSize}px ${FONT_UI}`;
    titleLines = wrapMixedText(ctx, titleRaw, contentW, 2);
  }
  const titleLineH = Math.round(titleFontSize * 1.24);
  ctx.fillStyle = COLORS.titleWhite;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, padX, 78 + idx * titleLineH);
  });
  const headerBottomY = 78 + titleLines.length * titleLineH;

  // 3. Pre-measure bottom annotation zone (only shown in bilingual mode or when quoteText provided)
  const hasAnnotation =
    config.mode === "bilingual" &&
    (config.quoteText.trim().length > 0 || config.subLine.trim().length > 0);

  let quoteLines: string[] = [];
  const quoteFontSize = 31;
  const quoteLineH = 46;
  const subFontSize = 25;
  let annotationBlockH = 0;

  if (hasAnnotation) {
    ctx.font = `700 ${quoteFontSize}px ${FONT_UI}`;
    quoteLines = config.quoteText.trim()
      ? wrapMixedText(ctx, config.quoteText.trim(), contentW - 36, 3)
      : [];
    const hasSub = config.subLine.trim().length > 0;
    annotationBlockH =
      quoteLines.length * quoteLineH + (hasSub ? (quoteLines.length ? 12 : 0) + subFontSize + 6 : 6);
  }

  const footerY = H - 52;
  const frameTopY = headerBottomY + 24;
  const maxFrameBottomY = hasAnnotation
    ? footerY - 30 - annotationBlockH - 34
    : footerY - 34;
  const availableFrameH = Math.max(260, maxFrameBottomY - frameTopY);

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
    config.mode === "english" ? [28, 26, 24, 22, 20, 18, 16] : [25, 23, 21, 19, 17, 16];
  const maxBodyH = Math.max(100, availableFrameH - innerPadTop - postHeaderH - quoteBoxTotalH - innerPadBottom);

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
  const minFrameH = config.mode === "english" ? 360 : 275;
  const actualFrameH = Math.min(availableFrameH, Math.max(minFrameH, neededFrameH));

  // Vertically center the frame+annotation block softly within [frameTopY .. footerY - 26]
  const totalMiddleH = hasAnnotation
    ? actualFrameH + 34 + annotationBlockH
    : actualFrameH;
  const middleAvailableH = footerY - 28 - frameTopY;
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
    const annY = frameY + actualFrameH + 34;
    const barH = Math.max(46, annotationBlockH - 4);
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
      const subY = annY + quoteLines.length * quoteLineH + (quoteLines.length ? 10 : 4);
      ctx.fillText(fitSingleLine(ctx, config.subLine.trim(), contentW - 36), padX + 30, subY);
    }
  }

  // 7. Restrained Watermark & Primary Source Footer
  ctx.font = `400 21px ${FONT_UI}`;
  ctx.textBaseline = "top";

  const watermarkText = "satoshi.bhbtc.xyz  ·  @bhbtc1337";
  const watermarkW = ctx.measureText(watermarkText).width;
  const maxSourceW = contentW - watermarkW - 44;

  const sourcePrefix =
    config.mode === "english" || uiLang === "en" ? "Primary Source: " : "一手存档来源：";
  const sourceLabel = `${sourcePrefix}${formatShortUrl(record.url)}`;
  ctx.fillStyle = COLORS.footerMuted;
  ctx.textAlign = "left";
  ctx.fillText(fitSingleLine(ctx, sourceLabel, maxSourceW), padX, footerY);

  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.footerMuted;
  ctx.fillText(watermarkText, W - padX, footerY);
  ctx.textAlign = "left";
}
