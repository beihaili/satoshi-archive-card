import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, FileText, Link2, Sparkles } from "lucide-react";
import {
  ARTICLE_COVER_SAFE_ZONE,
  CARD_HEIGHT,
  CARD_WIDTH,
  renderArchiveCard,
} from "../lib/cardRenderer";
import { formatBeijingDate, formatUtcDate } from "../lib/search";
import type { ArchiveRecord, CardConfig, UiLang } from "../types";

interface CardPreviewProps {
  record: ArchiveRecord;
  config: CardConfig;
  uiLang: UiLang;
  articleCoverSafeZone: boolean;
  onToggleSafeZone: (next: boolean) => void;
  onCopyPermalink: () => void;
}

export function CardPreview({
  record,
  config,
  uiLang,
  articleCoverSafeZone,
  onToggleSafeZone,
  onCopyPermalink,
}: CardPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"img" | "cite" | "link" | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () =>
      renderArchiveCard(ctx, record, config, uiLang, { articleCoverSafeZone });
    draw();

    // Redraw once webfonts finish loading (if any)
    if (document.fonts && document.fonts.ready) {
      let cancelled = false;
      document.fonts.ready.then(() => {
        if (!cancelled) draw();
      });
      return () => {
        cancelled = true;
      };
    }
  }, [record, config, uiLang, articleCoverSafeZone]);

  const flash = (key: "img" | "cite" | "link" | null, msg: string) => {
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
    const slug = record.bctTopic
      ? `topic${record.bctTopic}_p${record.postNum || record.id}`
      : `${record.kind}_${record.id}`;
    a.href = url;
    a.download = `satoshi_${slug}${articleCoverSafeZone ? "_cover" : ""}_16x9.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flash(
      null,
      uiLang === "zh" ? "已下载 1600×900 高清 PNG" : "Downloaded 1600×900 PNG"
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
            ? "已复制 PNG 到剪贴板，去 X 输入框直接 Ctrl/Cmd+V 粘贴"
            : "Copied PNG to clipboard — paste directly into X"
        );
        return;
      }
      throw new Error("ClipboardItem unsupported");
    } catch {
      await handleDownload();
      flash(
        null,
        uiLang === "zh"
          ? "当前浏览器限制剪贴板写图，已自动改为下载 PNG"
          : "Browser blocked image clipboard — downloaded PNG instead"
      );
    }
  };

  const handleCopyCitation = async () => {
    const selectedQuotes = config.highlightedSentences
      .slice()
      .sort((a, b) => a - b)
      .map((idx) => record.flatSentences[idx])
      .filter(Boolean)
      .join(" ");

    const quoteExcerpt = selectedQuotes || record.flatSentences[0] || "";
    const text =
      uiLang === "zh"
        ? [
            `一手原始存档：${record.author} · ${record.subject}`,
            `时间：${formatBeijingDate(record.date)}（原始：${formatUtcDate(record.date)}）`,
            quoteExcerpt ? `原话：“${quoteExcerpt}”` : "",
            record.url ? `出处：${record.url}` : "",
            `（发 X 建议：主帖放 16:9 卡片保持 0 外链，把上方原链贴在评论区 1 楼）`,
          ]
            .filter(Boolean)
            .join("\n")
        : [
            `Primary Source: ${record.author} — ${record.subject}`,
            `Date: ${formatUtcDate(record.date)}`,
            quoteExcerpt ? `Quote: "${quoteExcerpt}"` : "",
            record.url ? `Link: ${record.url}` : "",
            `Archive Card: https://satoshi.bhbtc.xyz`,
          ]
            .filter(Boolean)
            .join("\n");

    try {
      await navigator.clipboard.writeText(text);
      flash(
        "cite",
        uiLang === "zh"
          ? "已复制精确时间与原链（建议放 X 评论区 1 楼）"
          : "Copied primary citation & UTC timestamp"
      );
    } catch {
      flash(null, uiLang === "zh" ? "复制失败，请手动复制链接" : "Clipboard copy failed");
    }
  };

  const handlePermalink = () => {
    onCopyPermalink();
    flash(
      "link",
      uiLang === "zh" ? "已复制本卡片直达链接" : "Copied direct card link"
    );
  };

  const safeZoneWidthPct = (ARTICLE_COVER_SAFE_ZONE.width / CARD_WIDTH) * 100;
  const safeZoneHeightPct = (ARTICLE_COVER_SAFE_ZONE.height / CARD_HEIGHT) * 100;

  return (
    <div className="space-y-3">
      {/* Live 16:9 Canvas Stage */}
      <div className="relative rounded-xl border border-slate-700/80 bg-[#070A10] p-2 shadow-2xl">
        <div className="relative w-full overflow-hidden rounded-lg bg-archive aspect-video">
          <canvas
            ref={canvasRef}
            width={CARD_WIDTH}
            height={CARD_HEIGHT}
            className="block h-full w-full"
            aria-label="16:9 Satoshi Archive Card Preview"
          />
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
            1600 × 900 PNG · 16:9 X Feed Ready
          </span>
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-700/80 bg-panel px-2 py-0.5 text-slate-300 transition hover:border-btc/50">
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
            <button
              type="button"
              onClick={handlePermalink}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
            >
              {copiedKey === "link" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Link2 className="h-3.5 w-3.5" />
              )}
              <span>{uiLang === "zh" ? "复制直达链接" : "Share Link"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={handleCopyImage}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-btc px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-btc/15 transition hover:bg-btcAmber active:scale-[0.99]"
        >
          {copiedKey === "img" ? (
            <Check className="h-4 w-4" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
          <span>{uiLang === "zh" ? "一键复制图片" : "Copy PNG"}</span>
        </button>

        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-panel px-4 py-2.5 text-sm font-medium text-slate-100 transition hover:border-slate-500 hover:bg-panelHover active:scale-[0.99]"
        >
          <Download className="h-4 w-4 text-btc" />
          <span>{uiLang === "zh" ? "下载 16:9 PNG" : "Download PNG"}</span>
        </button>

        <button
          type="button"
          onClick={handleCopyCitation}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-panel px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:bg-panelHover active:scale-[0.99]"
        >
          {copiedKey === "cite" ? (
            <Check className="h-4 w-4 text-emerald-400" />
          ) : (
            <FileText className="h-4 w-4 text-slate-400" />
          )}
          <span>{uiLang === "zh" ? "复制原链出处" : "Copy Citation"}</span>
        </button>
      </div>

      {/* Feedback Banner */}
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
  );
}
