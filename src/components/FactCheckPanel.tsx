import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  HelpCircle,
  Link2,
  Loader2,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  ARTICLE_COVER_SAFE_ZONE,
  CARD_HEIGHT,
  CARD_WIDTH,
  renderFactCheckCard,
} from "../lib/cardRenderer";
import {
  FACT_CHECK_SAMPLES,
  factCheckQuote,
  type FactCheckResult,
  type FactCheckVerdict,
} from "../lib/factCheck";
import { formatBeijingDate, formatUtcDate, getPlatformLabel } from "../lib/search";
import type { ArchiveRecord, UiLang } from "../types";

interface FactCheckPanelProps {
  allRecords: ArchiveRecord[];
  isHydratingCommunity: boolean;
  uiLang: UiLang;
  quoteInput: string;
  onQuoteChange: (value: string) => void;
  articleCoverSafeZone: boolean;
  onToggleSafeZone: (next: boolean) => void;
  onOpenInStudio: (record: ArchiveRecord, highlightedSentences?: number[]) => void;
}

const VERDICT_META: Record<
  FactCheckVerdict,
  {
    badgeZh: string;
    badgeEn: string;
    border: string;
    bg: string;
    pill: string;
    dot: string;
  }
> = {
  VERIFIED_SATOSHI: {
    badgeZh: "核验属实 · 中本聪原话",
    badgeEn: "VERIFIED · SATOSHI",
    border: "border-emerald-500/50",
    bg: "bg-emerald-950/25",
    pill: "border-emerald-400/60 bg-emerald-950/80 text-emerald-300",
    dot: "bg-emerald-400",
  },
  DISPUTED_SATOSHI: {
    badgeZh: "存疑 · 2014 争议发帖",
    badgeEn: "DISPUTED · 2014 POST",
    border: "border-amber-500/50",
    bg: "bg-amber-950/25",
    pill: "border-amber-400/60 bg-amber-950/80 text-amber-200",
    dot: "bg-amber-400",
  },
  ATTRIBUTED_TO_OTHER: {
    badgeZh: "张冠李戴 · 实为他人原话",
    badgeEn: "MISATTRIBUTED",
    border: "border-orange-500/50",
    bg: "bg-orange-950/25",
    pill: "border-orange-400/60 bg-orange-950/80 text-orange-200",
    dot: "bg-orange-400",
  },
  NOT_FOUND: {
    badgeZh: "原档未收录 · 未见出处",
    badgeEn: "NOT IN ARCHIVE",
    border: "border-rose-500/50",
    bg: "bg-rose-950/25",
    pill: "border-rose-400/60 bg-rose-950/80 text-rose-200",
    dot: "bg-rose-400",
  },
};

function VerdictIcon({ verdict }: { verdict: FactCheckVerdict }) {
  if (verdict === "VERIFIED_SATOSHI") {
    return <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />;
  }
  if (verdict === "DISPUTED_SATOSHI") {
    return <HelpCircle className="h-5 w-5 shrink-0 text-amber-400" />;
  }
  if (verdict === "ATTRIBUTED_TO_OTHER") {
    return <AlertTriangle className="h-5 w-5 shrink-0 text-orange-400" />;
  }
  return <ShieldAlert className="h-5 w-5 shrink-0 text-rose-400" />;
}

export function FactCheckPanel({
  allRecords,
  isHydratingCommunity,
  uiLang,
  quoteInput,
  onQuoteChange,
  articleCoverSafeZone,
  onToggleSafeZone,
  onOpenInStudio,
}: FactCheckPanelProps) {
  const [cardLang, setCardLang] = useState<UiLang>(uiLang);
  const [showCstDate, setShowCstDate] = useState<boolean>(uiLang === "zh");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"img" | "link" | "text" | null>(null);

  useEffect(() => {
    setCardLang(uiLang);
    setShowCstDate(uiLang === "zh");
  }, [uiLang]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const result: FactCheckResult = useMemo(
    () => factCheckQuote(quoteInput, allRecords),
    [quoteInput, allRecords]
  );

  const hasQuery = quoteInput.trim().length > 0;
  const meta = VERDICT_META[result.verdict];
  const pct = Math.round(result.confidence * 100);
  const satPublicCount = result.scope.satoshi2008_2010Forum + result.scope.satoshiEmails;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () =>
      renderFactCheckCard(canvas, result, {
        lang: cardLang,
        articleCoverSafeZone,
        showCstDate,
      });
    draw();

    if (document.fonts && document.fonts.ready) {
      let cancelled = false;
      document.fonts.ready.then(() => {
        if (!cancelled) draw();
      });
      return () => {
        cancelled = true;
      };
    }
  }, [result, cardLang, articleCoverSafeZone, showCstDate]);

  const flash = (key: "img" | "link" | "text" | null, msg: string) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setCopiedKey(key);
    setStatusMsg(msg);
    timerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
      setStatusMsg(null);
      timerRef.current = null;
    }, 2400);
  };

  const getPngBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      const canvas = canvasRef.current;
      if (!canvas) return resolve(null);
      canvas.toBlob((blob) => resolve(blob), "image/png", 1.0);
    });

  const handleDownload = async () => {
    const blob = await getPngBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = result.verdict.toLowerCase();
    const safeTag = articleCoverSafeZone ? "_cover" : "";
    a.href = url;
    a.download = `satoshi_factcheck_${slug}_${cardLang}${safeTag}_16x9.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flash(
      null,
      uiLang === "zh" ? "已下载 1600×900 鉴伪结果卡 PNG" : "Downloaded 1600×900 Verdict Card PNG"
    );
  };

  const handleCopyImage = async () => {
    const blob = await getPngBlob();
    if (!blob) return;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        flash(
          "img",
          uiLang === "zh"
            ? "已复制鉴伪卡 PNG 到剪贴板，去 X 直接粘贴"
            : "Copied Verdict Card PNG — paste directly into X"
        );
        return;
      }
      throw new Error("ClipboardItem unsupported");
    } catch {
      await handleDownload();
      flash(
        null,
        uiLang === "zh"
          ? "浏览器限制剪贴板写图，已自动下载 PNG"
          : "Clipboard blocked image copy — downloaded PNG instead"
      );
    }
  };

  const handleCopyShareLink = async () => {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("mode", "factcheck");
    if (quoteInput.trim()) {
      url.searchParams.set("q", quoteInput.trim());
    }
    url.searchParams.set("lang", uiLang);
    if (articleCoverSafeZone) {
      url.searchParams.set("safe", "1");
    }
    window.history.replaceState(null, "", url.toString());
    try {
      await navigator.clipboard.writeText(url.toString());
      flash(
        "link",
        uiLang === "zh" ? "已复制本条语录鉴伪直达链接" : "Copied direct fact-check link"
      );
    } catch {
      flash(null, uiLang === "zh" ? "地址栏已同步，请手动复制" : "URL updated — copy from address bar");
    }
  };

  const handleCopyVerdictText = async () => {
    const rec = result.matchedRecord;
    const lines =
      cardLang === "en"
        ? [
            `[${meta.badgeEn}] "${result.cleanedQuery || quoteInput.trim()}"`,
            result.summaryEn,
            rec ? `Source (${rec.author}, ${formatUtcDate(rec.date)}): ${rec.url}` : "",
            result.caveatEn,
            `Verify live: https://satoshi.bhbtc.xyz/?mode=factcheck`,
          ]
        : [
            `【${meta.badgeZh}】“${result.cleanedQuery || quoteInput.trim()}”`,
            result.summaryZh,
            rec
              ? `一手出处（${rec.author} · ${formatBeijingDate(rec.date)}）：${rec.url}`
              : "",
            result.caveatZh,
            `在线鉴伪：https://satoshi.bhbtc.xyz/?mode=factcheck`,
          ];
    try {
      await navigator.clipboard.writeText(lines.filter(Boolean).join("\n"));
      flash(
        "text",
        uiLang === "zh" ? "已复制文字核验结论与出处" : "Copied text verdict & primary source"
      );
    } catch {
      flash(null, uiLang === "zh" ? "复制失败，请手动复制" : "Clipboard copy failed");
    }
  };

  const safeZoneWidthPct = (ARTICLE_COVER_SAFE_ZONE.width / CARD_WIDTH) * 100;
  const safeZoneHeightPct = (ARTICLE_COVER_SAFE_ZONE.height / CARD_HEIGHT) * 100;

  return (
    <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-5 px-4 py-4 sm:px-6 lg:grid-cols-12">
      {/* LEFT PANE (5 cols): Quote Paste Input, 4 Sample Chips, Structured Verdict Report */}
      <section className="flex flex-col gap-4 lg:col-span-5 min-w-0">
        {/* Input Card */}
        <div className="rounded-xl border border-slate-800 bg-archive p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <SearchCheck className="h-4 w-4 text-btc" />
              <span>
                {uiLang === "zh"
                  ? "粘贴网传「中本聪语录」一键查原档真伪"
                  : "Paste Any Claimed Satoshi Quote to Fact-Check"}
              </span>
            </div>
            {hasQuery && (
              <button
                type="button"
                onClick={() => onQuoteChange("")}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
                <span>{uiLang === "zh" ? "清空" : "Clear"}</span>
              </button>
            )}
          </div>

          <textarea
            rows={4}
            value={quoteInput}
            onChange={(e) => onQuoteChange(e.target.value)}
            aria-label={
              uiLang === "zh" ? "输入待核验的中本聪语录" : "Enter a claimed Satoshi quote"
            }
            placeholder={
              uiLang === "zh"
                ? "粘贴英文原话（支持带引号、省略号或 —— Satoshi Nakamoto 署名，自动清洗并扫描 3,917 条原始记录）…"
                : 'Paste a quote (curly quotes, ellipses, or "— Satoshi Nakamoto" suffixes are stripped automatically)…'
            }
            className="w-full resize-y rounded-xl border border-slate-700 bg-obsidian p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-500 outline-none transition focus:border-btc focus:ring-2 focus:ring-btc/20"
          />

          {/* 4 One-Click Curated Sample Chips */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider">
                <Sparkles className="h-3 w-3 text-btc" />
                {uiLang === "zh" ? "4 类典型样本一键实测：" : "Try 4 sample verdicts:"}
              </span>
              {isHydratingCommunity && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-btcAmber">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {uiLang === "zh" ? "同步社区库中…" : "Syncing community…"}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FACT_CHECK_SAMPLES.map((sample) => {
                const sampleMeta = VERDICT_META[sample.expectedVerdict];
                const isActive = quoteInput.trim() === sample.quote.trim();
                return (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => onQuoteChange(sample.quote)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      isActive
                        ? "border-btc bg-btc/15 text-btc"
                        : "border-slate-700/90 bg-panel text-slate-300 hover:border-slate-500 hover:text-slate-100"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${sampleMeta.dot}`} />
                    <span>{uiLang === "zh" ? sample.labelZh : sample.labelEn}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Verdict Breakdown Box */}
        <div className={`rounded-xl border ${meta.border} ${meta.bg} p-4 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <VerdictIcon verdict={result.verdict} />
              <span
                className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-bold ${meta.pill}`}
              >
                {uiLang === "zh" ? meta.badgeZh : meta.badgeEn}
              </span>
            </div>
            <span className="rounded bg-obsidian/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              {result.verdict === "NOT_FOUND"
                ? uiLang === "zh"
                  ? `${satPublicCount} 条中本聪原档 0 命中`
                  : `0 / ${satPublicCount} Satoshi records`
                : uiLang === "zh"
                  ? `匹配度 ${pct}%`
                  : `Match ${pct}%`}
            </span>
          </div>

          <p className="text-sm font-medium leading-relaxed text-slate-100">
            {uiLang === "zh" ? result.summaryZh : result.summaryEn}
          </p>

          {/* Matched Primary Record Box */}
          {result.matchedRecord && (
            <div className="rounded-lg border border-slate-700/80 bg-obsidian/90 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-btc">
                  {uiLang === "zh" ? "原始作者：" : "Actual Author: "}
                  {result.matchedRecord.author}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {uiLang === "zh"
                    ? formatBeijingDate(result.matchedRecord.date)
                    : formatUtcDate(result.matchedRecord.date)}
                </span>
              </div>
              <div className="text-xs text-slate-300 font-medium">
                {getPlatformLabel(result.matchedRecord.platform, uiLang)}
                {result.matchedRecord.bctTopic ? ` · topic=${result.matchedRecord.bctTopic}` : ""}
                {result.matchedRecord.postNum ? ` #${result.matchedRecord.postNum}` : ""} —{" "}
                {result.matchedRecord.subject}
              </div>
              {result.matchedExcerpt && (
                <blockquote className="rounded border-l-2 border-highlighter bg-slate-900/90 px-3 py-2 text-xs leading-relaxed text-slate-200 font-serif">
                  “{result.matchedExcerpt}”
                </blockquote>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onOpenInStudio(result.matchedRecord!, result.matchedSentenceIndices)
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-btc px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-btcAmber"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  <span>
                    {uiLang === "zh" ? "载入档案制图台" : "Open in Card Studio"}
                  </span>
                </button>
                {result.matchedRecord.url && (
                  <a
                    href={result.matchedRecord.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-panel px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{uiLang === "zh" ? "核验一手原链" : "Verify Primary URL"}</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Closest Partial Candidates (when NOT_FOUND has keyword overlap) */}
          {!result.matchedRecord && result.closestCandidates.length > 0 && (
            <div className="rounded-lg border border-slate-800 bg-obsidian/80 p-3 space-y-2">
              <div className="text-[11px] font-semibold text-slate-400">
                {uiLang === "zh"
                  ? "语料库中关键词最接近的参考原帖（均低于命中阈值）："
                  : "Closest partial keyword overlaps in archive (below verification threshold):"}
              </div>
              <div className="space-y-1.5">
                {result.closestCandidates.slice(0, 3).map((cand) => (
                  <button
                    key={cand.record.uid}
                    type="button"
                    onClick={() => onOpenInStudio(cand.record, cand.matchedSentenceIndices)}
                    className="block w-full rounded-md border border-slate-800 bg-panel/70 px-2.5 py-2 text-left transition hover:border-btc/50 hover:bg-panelHover"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-semibold text-slate-200">
                        {cand.record.author} · {cand.record.subject}
                      </span>
                      <span className="shrink-0 font-mono text-slate-400">
                        {cand.record.date.slice(0, 10)} ({Math.round(cand.score * 100)}%)
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                      {cand.matchedExcerpt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Honest Corpus Scope Caveat */}
          <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-obsidian/60 p-2.5 text-[11px] leading-relaxed text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>{uiLang === "zh" ? result.caveatZh : result.caveatEn}</span>
          </div>
        </div>
      </section>

      {/* RIGHT PANE (7 cols): Live 1600×900 Verdict Card Preview & Export */}
      <section className="flex flex-col gap-4 lg:col-span-7 min-w-0">
        <div className="space-y-3">
          {/* Canvas Stage */}
          <div className="relative rounded-xl border border-slate-700/80 bg-[#070A10] p-2 shadow-2xl">
            <div className="relative w-full overflow-hidden rounded-lg bg-archive aspect-video">
              <canvas
                ref={canvasRef}
                width={CARD_WIDTH}
                height={CARD_HEIGHT}
                className="block h-full w-full"
                aria-label="16:9 Satoshi Quote Fact-Check Verdict Card"
              />
              {/* UI-Only Dashed Safe-Zone Guide (NEVER painted onto exported PNG) */}
              {articleCoverSafeZone && (
                <div
                  aria-hidden="true"
                  style={{
                    width: `${safeZoneWidthPct}%`,
                    height: `${safeZoneHeightPct}%`,
                  }}
                  className="pointer-events-none absolute bottom-0 left-0 flex items-center justify-center border-r-2 border-t-2 border-dashed border-amber-400/75 bg-amber-400/10"
                >
                  <span className="rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                    {uiLang === "zh" ? "X 文章安全区" : "Article Safe Zone"}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Sparkles className="h-3.5 w-3.5 text-btc" />
                1600 × 900 PNG ·{" "}
                {cardLang === "en" ? "Pure EN Verdict Card" : "中文鉴伪结果卡"}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md border border-slate-700 bg-panel p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCardLang("zh")}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      cardLang === "zh"
                        ? "bg-btc text-slate-950 font-semibold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    中文卡
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardLang("en")}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      cardLang === "en"
                        ? "bg-btc text-slate-950 font-semibold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Pure EN
                  </button>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-700/80 bg-panel px-2 py-0.5 text-slate-300 hover:border-btc/50">
                  <input
                    type="checkbox"
                    checked={articleCoverSafeZone}
                    onChange={(e) => onToggleSafeZone(e.target.checked)}
                    className="h-3 w-3 rounded accent-btc"
                  />
                  <span>
                    {uiLang === "zh" ? "X 文章封面安全区" : "Article Cover Safe Zone"}
                  </span>
                </label>

                {cardLang === "zh" && (
                  <label className="inline-flex cursor-pointer items-center gap-1 text-slate-400">
                    <input
                      type="checkbox"
                      checked={showCstDate}
                      onChange={(e) => setShowCstDate(e.target.checked)}
                      className="h-3 w-3 rounded accent-btc"
                    />
                    <span>UTC+8</span>
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* Export Action Bar */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              type="button"
              onClick={handleCopyImage}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-btc px-3 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-btc/15 transition hover:bg-btcAmber active:scale-[0.99] sm:text-sm"
            >
              {copiedKey === "img" ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span>{uiLang === "zh" ? "复制鉴伪图" : "Copy PNG"}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-panel px-3 py-2.5 text-xs font-medium text-slate-100 transition hover:border-slate-500 hover:bg-panelHover active:scale-[0.99] sm:text-sm"
            >
              <Download className="h-4 w-4 text-btc" />
              <span>{uiLang === "zh" ? "下载 PNG" : "Download"}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-panel px-3 py-2.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-panelHover active:scale-[0.99] sm:text-sm"
            >
              {copiedKey === "link" ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Link2 className="h-4 w-4 text-slate-400" />
              )}
              <span>{uiLang === "zh" ? "复制鉴伪链" : "Share Link"}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyVerdictText}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-panel px-3 py-2.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-panelHover active:scale-[0.99] sm:text-sm"
            >
              {copiedKey === "text" ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <FileText className="h-4 w-4 text-slate-400" />
              )}
              <span>{uiLang === "zh" ? "复制结论" : "Copy Text"}</span>
            </button>
          </div>

          {statusMsg && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-300"
            >
              {statusMsg}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
