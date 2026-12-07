import { useEffect } from "react";
import { BookOpen, ExternalLink, ShieldCheck, X } from "lucide-react";
import type { ArchiveManifest, UiLang } from "../types";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  manifest: ArchiveManifest | null;
  uiLang: UiLang;
}

export function AboutModal({ open, onClose, manifest, uiLang }: AboutModalProps) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-modal-title"
        className="w-full max-w-xl rounded-2xl border border-slate-700 bg-archive p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-btc">
              satoshi.bhbtc.xyz
            </div>
            <h2 id="about-modal-title" className="mt-1 text-lg font-bold text-slate-100">
              {uiLang === "zh"
                ? "关于本工具与一手史料出处"
                : "About & Primary-Source Provenance"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm leading-relaxed text-slate-300">
          <p>
            {uiLang === "zh"
              ? `本站面向全网研究人与创作者免费开放：内置 ${manifest?.counts.forumTotal.toLocaleString() ?? "3,845"} 条早期论坛原帖（其中 ${manifest?.counts.satoshiForum ?? 543} 条归因中本聪，含 542 条 2009–2010 原帖及 1 条 2014 争议帖）与 ${manifest?.counts.emailTotal ?? 72} 封 2008–2010 公开邮件（含 ${manifest?.counts.satoshiEmail ?? 39} 封中本聪邮件），支持 25 组高频预置卡、语录鉴伪器、X 文章封面安全区与一键导出 16:9 高亮档案卡。`
              : `Free open utility for Bitcoin researchers & creators: indexes ${manifest?.counts.forumTotal.toLocaleString() ?? "3,845"} early forum posts (${manifest?.counts.satoshiForum ?? 543} attributed to Satoshi: 542 from 2009–2010 + 1 disputed 2014 post) and ${manifest?.counts.emailTotal ?? 72} public mailing-list emails from 2008–2010 (${manifest?.counts.satoshiEmail ?? 39} by Satoshi), with 25 curated presets, a Quote Fact-Checker, X Article cover safe zone, and 16:9 PNG export.`}
          </p>

          <div className="rounded-xl border border-slate-800 bg-panel p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>
                {uiLang === "zh"
                  ? "纯前端零追踪 · 事实可核验"
                  : "100% Client-Side Static · Verifiable Primary Sources"}
              </span>
            </div>
            <ul className="list-disc space-y-1.5 pl-4 text-slate-400">
              <li>
                {uiLang === "zh"
                  ? "所有检索与 HTML5 Canvas 16:9 制图均在浏览器本地完成，无需登录、不上传任何内容。"
                  : "All search and 16:9 HTML5 Canvas rendering execute locally in your browser — no login, no server tracking."}
              </li>
              <li>
                {uiLang === "zh"
                  ? "每张导出的档案卡页脚均自动附带原始 Bitcointalk / P2P Foundation / Cryptography Mailing List 存档链接，便于读者二次核验。"
                  : "Every exported card preserves the primary Bitcointalk, P2P Foundation, or mailing-list citation URL in the footer."}
              </li>
              <li>
                {uiLang === "zh"
                  ? "语录鉴伪器基于上述 3,917 条公开记录（不含未公开私人通信），可识别中本聪原话、2014 争议发帖以及 Hal Finney / Gavin 等他人被张冠李戴的发言。"
                  : "Quote Fact-Check scans all 3,917 public records (excluding private emails) to distinguish verified 2008–2010 Satoshi quotes, the disputed 2014 post, and quotes actually written by Hal Finney, Gavin Andresen, or other early members."}
              </li>
              <li>
                {uiLang === "zh"
                  ? "一手结构化语料整理自开源双语编年史《比特币那些事儿》（CC BY-SA 4.0）。"
                  : "Structured corpus curated from the open-source bilingual book Stories about Bitcoin (CC BY-SA 4.0)."}
              </li>
            </ul>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href={
                uiLang === "zh"
                  ? "https://beihaili.github.io/Stories-about-Bitcoin/zh/"
                  : "https://beihaili.github.io/Stories-about-Bitcoin/en/"
              }
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg border border-slate-700 bg-panel px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:border-btc/60 hover:text-btc"
            >
              <span className="inline-flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-btc" />
                {uiLang === "zh" ? "在线阅读《比特币那些事儿》" : "Stories about Bitcoin"}
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>

            <a
              href="https://x.com/bhbtc1337"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg border border-slate-700 bg-panel px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:border-btc/60 hover:text-btc"
            >
              <span>
                {uiLang === "zh" ? "维护者：@bhbtc1337（北海）" : "Built by @bhbtc1337 (Beihai)"}
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
