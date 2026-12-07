import { useEffect } from "react";
import { ExternalLink, MessageSquare, Sparkles, X } from "lucide-react";
import { formatBeijingDate, formatUtcDate } from "../lib/search";
import type { ArchiveRecord, ThreadMeta, UiLang } from "../types";

interface ThreadDrawerProps {
  open: boolean;
  onClose: () => void;
  threadMeta: ThreadMeta | null;
  posts: ArchiveRecord[];
  activeUid: string;
  isHydratingCommunity: boolean;
  uiLang: UiLang;
  onSelectPost: (rec: ArchiveRecord) => void;
}

export function ThreadDrawer({
  open,
  onClose,
  threadMeta,
  posts,
  activeUid,
  isHydratingCommunity,
  uiLang,
  onSelectPost,
}: ThreadDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="thread-drawer-title"
        className="flex h-full w-full max-w-2xl flex-col border-l border-slate-700/80 bg-obsidian shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 bg-archive px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-btc">
              <MessageSquare className="h-3.5 w-3.5" />
              <span>
                {threadMeta?.bctTopic
                  ? `BITCOINTALK topic=${threadMeta.bctTopic}`
                  : threadMeta?.platform.toUpperCase() || "THREAD"}
              </span>
              <span>·</span>
              <span>
                {uiLang === "zh"
                  ? `共 ${threadMeta?.postCount ?? posts.length} 楼（含 ${threadMeta?.satoshiCount ?? 0} 条中本聪）`
                  : `${threadMeta?.postCount ?? posts.length} posts (${threadMeta?.satoshiCount ?? 0} by Satoshi)`}
              </span>
            </div>
            <h2 id="thread-drawer-title" className="mt-1 truncate text-base font-bold text-slate-100">
              {threadMeta?.title || posts[0]?.subject || "Thread"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close thread drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {isHydratingCommunity && (
            <div className="rounded-lg border border-btc/30 bg-btc/10 px-3 py-2 text-xs text-btcAmber">
              {uiLang === "zh"
                ? "正在后台加载本串的其余社区讨论楼层…"
                : "Loading remaining community replies in this thread…"}
            </div>
          )}

          {posts.map((post, idx) => {
            const isActive = post.uid === activeUid;
            return (
              <div
                key={post.uid}
                className={`rounded-xl border p-4 transition ${
                  isActive
                    ? "border-btc bg-btc/10"
                    : post.isSatoshi
                      ? "border-amber-500/40 bg-panel"
                      : "border-slate-800 bg-panel/70 hover:border-slate-700"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-500">
                      #{post.postNum || idx + 1}
                    </span>
                    <span
                      className={`text-sm font-semibold ${
                        post.isSatoshi ? "text-btc" : "text-slate-200"
                      }`}
                    >
                      {post.author}
                    </span>
                    {post.isSatoshi && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-btc/20 px-2 py-0.5 text-[10px] font-bold text-btc">
                        <Sparkles className="h-2.5 w-2.5" />
                        SATOSHI
                      </span>
                    )}
                    {isActive && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {uiLang === "zh" ? "当前制图" : "Active"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                    <span>
                      {uiLang === "zh"
                        ? formatBeijingDate(post.date)
                        : formatUtcDate(post.date)}
                    </span>
                    {post.url && (
                      <a
                        href={post.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-slate-400 hover:text-btc"
                        title="Open original archive URL"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                {post.quotes.length > 0 && (
                  <div className="mt-2.5 rounded-lg border-l-2 border-slate-600 bg-slate-900/70 px-3 py-2 text-xs text-slate-400">
                    <div className="font-semibold text-slate-300">
                      {post.quotes[0].header}
                    </div>
                    <p className="mt-1 line-clamp-2">{post.quotes[0].text}</p>
                  </div>
                )}

                <div className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                  {post.ownText || post.quotes[0]?.text || "(empty)"}
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPost(post);
                      onClose();
                    }}
                    className="rounded-lg border border-btc/40 bg-btc/15 px-3 py-1.5 text-xs font-semibold text-btc transition hover:bg-btc hover:text-slate-950"
                  >
                    {uiLang === "zh" ? "载入此楼制作 16:9 卡片" : "Load into Card Studio"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
