import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  Globe,
  Highlighter,
  Info,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  SearchCheck,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { AboutModal } from "./components/AboutModal";
import { CardPreview } from "./components/CardPreview";
import { FactCheckPanel } from "./components/FactCheckPanel";
import { ThreadDrawer } from "./components/ThreadDrawer";
import { CURATED_PRESETS } from "./data/presets";
import { FACT_CHECK_SAMPLES } from "./lib/factCheck";
import {
  buildDefaultTag,
  buildDefaultTitle,
  formatBeijingDate,
  formatUtcDate,
  getPlatformLabel,
  prepareRecords,
  searchArchive,
} from "./lib/search";
import type {
  ArchiveManifest,
  ArchiveRecord,
  CardConfig,
  CardLayoutMode,
  CuratedPreset,
  RawArchiveRecord,
  SearchFilters,
  ThreadMeta,
  UiLang,
} from "./types";

type WorkbenchMode = "search" | "factcheck";

interface PresetGroup {
  id: string;
  labelZh: string;
  labelEn: string;
  categories?: string[];
}

const PRESET_GROUPS: PresetGroup[] = [
  { id: "all", labelZh: "全部", labelEn: "All" },
  {
    id: "dec2026",
    labelZh: "2026-12 热议",
    labelEn: "Dec-2026 Debates",
    categories: ["2026-12 热议"],
  },
  {
    id: "security",
    labelZh: "密码/危机",
    labelEn: "Crypto & Crisis",
    categories: ["量子/密码学", "危机/回滚"],
  },
  {
    id: "money",
    labelZh: "央行/稀缺",
    labelEn: "Money & Scarcity",
    categories: ["央行/货币", "稀缺/供应", "稀缺/手续费"],
  },
  {
    id: "protocol",
    labelZh: "扩容/协议",
    labelEn: "Scaling & Script",
    categories: ["扩容/架构", "脚本/协议"],
  },
  {
    id: "censorship",
    labelZh: "抗审查/退场",
    labelEn: "Censorship & Exit",
    categories: ["抗审查/监管", "抗审查/退场"],
  },
  {
    id: "genesis",
    labelZh: "创世/支付/算力",
    labelEn: "Genesis & Mining",
    categories: ["创世原档", "电子现金/支付", "算力/安全"],
  },
];

function findPresetByIdOrUid(presetId: string | null, uid: string): CuratedPreset | null {
  if (presetId) {
    const byId = CURATED_PRESETS.find((p) => p.id === presetId && p.uid === uid);
    if (byId) return byId;
  }
  return (
    CURATED_PRESETS.find((p) => p.uid === uid && p.category !== "2026-12 热议") ||
    CURATED_PRESETS.find((p) => p.uid === uid) ||
    null
  );
}

function detectInitialLang(): UiLang {
  if (typeof window === "undefined") return "zh";
  const params = new URLSearchParams(window.location.search);
  const qLang = params.get("lang");
  if (qLang === "en" || qLang === "zh") return qLang;
  return navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
}

function detectInitialWorkbenchMode(): WorkbenchMode {
  if (typeof window === "undefined") return "search";
  const params = new URLSearchParams(window.location.search);
  return params.get("mode") === "factcheck" ? "factcheck" : "search";
}

function detectInitialFactCheckQuote(): string {
  if (typeof window === "undefined") return FACT_CHECK_SAMPLES[3]?.quote ?? "";
  const params = new URLSearchParams(window.location.search);
  const q = params.get("q");
  if (q && q.trim()) return q.trim();
  return FACT_CHECK_SAMPLES[3]?.quote ?? FACT_CHECK_SAMPLES[0]?.quote ?? "";
}

function detectInitialSafeZone(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("safe") === "1" || params.get("safe") === "true";
}

function buildConfigForRecord(
  record: ArchiveRecord,
  lang: UiLang,
  mode: CardLayoutMode,
  preset?: CuratedPreset | null,
  suggestedHighlights?: number[]
): CardConfig {
  const maxSentIdx = Math.max(0, record.flatSentences.length - 1);
  let hl: number[] = [];

  if (preset && preset.uid === record.uid) {
    hl = preset.highlightIndices.filter((i) => i >= 0 && i <= maxSentIdx);
  } else if (suggestedHighlights && suggestedHighlights.length > 0) {
    hl = suggestedHighlights.filter((i) => i >= 0 && i <= maxSentIdx);
  } else if (record.flatSentences.length > 0) {
    hl = record.flatSentences.length >= 2 ? [0, 1] : [0];
  }

  const useZh = lang === "zh" && mode !== "english";
  return {
    mode,
    tag:
      (useZh ? preset?.tagZh : preset?.tagEn) || buildDefaultTag(record, useZh ? "zh" : "en"),
    title:
      preset && preset.uid === record.uid
        ? useZh
          ? preset.titleZh
          : preset.titleEn
        : buildDefaultTitle(record, useZh ? "zh" : "en"),
    quoteText:
      preset && preset.uid === record.uid
        ? useZh
          ? preset.quoteZh
          : preset.quoteEn
        : "",
    subLine:
      preset && preset.uid === record.uid
        ? useZh
          ? preset.subZh
          : preset.subEn
        : `${useZh ? "——" : "—"} ${record.author} · ${record.date.slice(0, 10)}`,
    showQuoteBlock:
      preset && preset.uid === record.uid
        ? preset.showQuote
        : record.quotes.length > 0 && record.ownText.length < 360,
    autoFocusExcerpt: true,
    showCstDate: useZh,
    highlightedSentences: hl,
    showClaimCompare: Boolean(preset && preset.uid === record.uid && preset.enableClaimCompare),
    claimText:
      preset && preset.uid === record.uid
        ? useZh
          ? preset.claimZh || ""
          : preset.claimEn || ""
        : "",
  };
}

export default function App() {
  const initialLang = useMemo(detectInitialLang, []);
  const [uiLang, setUiLang] = useState<UiLang>(initialLang);
  const [workbenchMode, setWorkbenchMode] = useState<WorkbenchMode>(detectInitialWorkbenchMode);
  const [factCheckQuoteInput, setFactCheckQuoteInput] = useState<string>(
    detectInitialFactCheckQuote
  );
  const [articleCoverSafeZone, setArticleCoverSafeZone] = useState<boolean>(detectInitialSafeZone);
  const [presetGroupId, setPresetGroupId] = useState<string>("all");
  const [presetsExpanded, setPresetsExpanded] = useState<boolean>(false);
  const [cardMode, setCardMode] = useState<CardLayoutMode>(
    initialLang === "zh" ? "bilingual" : "english"
  );

  // Archive data states
  const [manifest, setManifest] = useState<ArchiveManifest | null>(null);
  const [threadsByKey, setThreadsByKey] = useState<Record<string, ThreadMeta>>({});
  const [coreRecords, setCoreRecords] = useState<ArchiveRecord[]>([]);
  const [communityRecords, setCommunityRecords] = useState<ArchiveRecord[]>([]);
  const [isLoadingCore, setIsLoadingCore] = useState(true);
  const [isHydratingCommunity, setIsHydratingCommunity] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Search & Filter states
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<SearchFilters>({
    satoshiOnly: true,
    source: "all",
    year: "all",
  });

  // Active selection & card config
  const [activeRecord, setActiveRecord] = useState<ArchiveRecord | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>("quantum-satoshi");
  const [pendingUid, setPendingUid] = useState<string | null>(null);
  const [cardConfig, setCardConfig] = useState<CardConfig | null>(null);

  // Drawers & Modals
  const [threadDrawerOpen, setThreadDrawerOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const allRecords = useMemo(
    () => (communityRecords.length ? [...coreRecords, ...communityRecords] : coreRecords),
    [coreRecords, communityRecords]
  );

  const recordsByUid = useMemo(() => {
    const map = new Map<string, ArchiveRecord>();
    for (const r of allRecords) map.set(r.uid, r);
    return map;
  }, [allRecords]);

  // Initial load: satoshi-core + manifest + threads-meta first, then background hydrate community-rest
  useEffect(() => {
    let cancelled = false;
    const base = import.meta.env.BASE_URL || "/";
    const dataUrl = (name: string) => `${base}data/${name}`;

    const params = new URLSearchParams(window.location.search);
    const urlPresetId = params.get("preset");
    const urlPreset = urlPresetId ? CURATED_PRESETS.find((p) => p.id === urlPresetId) || null : null;
    const urlUid = params.get("uid") || urlPreset?.uid || null;
    const urlHl = params.get("hl");
    const urlClaim = params.get("claim");
    const urlMode = params.get("mode");
    const initMode: CardLayoutMode =
      urlMode === "english" || urlMode === "bilingual"
        ? urlMode
        : initialLang === "zh"
          ? "bilingual"
          : "english";
    if (urlMode === "english" || urlMode === "bilingual") {
      setCardMode(urlMode);
    }

    async function loadCore() {
      try {
        const [manifestRes, threadsRes, coreRes] = await Promise.all([
          fetch(dataUrl("manifest.json")),
          fetch(dataUrl("threads-meta.json")),
          fetch(dataUrl("satoshi-core.json")),
        ]);
        if (!coreRes.ok) throw new Error(`HTTP ${coreRes.status}`);

        const [manifestData, threadsData, coreRaw]: [
          ArchiveManifest,
          ThreadMeta[],
          RawArchiveRecord[],
        ] = await Promise.all([manifestRes.json(), threadsRes.json(), coreRes.json()]);

        if (cancelled) return;

        const preparedCore = prepareRecords(coreRaw);
        const tMap: Record<string, ThreadMeta> = {};
        for (const t of threadsData) tMap[t.threadKey] = t;

        setManifest(manifestData);
        setThreadsByKey(tMap);
        setCoreRecords(preparedCore);
        setIsLoadingCore(false);

        // Select initial record from URL permalink or default hero preset
        const targetUid = urlUid || CURATED_PRESETS[0].uid;
        const foundInCore = preparedCore.find((r) => r.uid === targetUid);
        const matchingPreset = urlPreset || findPresetByIdOrUid(null, targetUid);

        if (foundInCore) {
          const parsedHl = urlHl
            ? urlHl
                .split(",")
                .map((x) => parseInt(x, 10))
                .filter((n) => !Number.isNaN(n))
            : undefined;
          const initialCfg = buildConfigForRecord(
            foundInCore,
            initialLang,
            initMode,
            matchingPreset,
            parsedHl
          );
          if (urlClaim && urlClaim.trim()) {
            initialCfg.showClaimCompare = true;
            initialCfg.claimText = urlClaim.trim();
          }
          setActiveRecord(foundInCore);
          setActivePresetId(matchingPreset?.id ?? null);
          setCardConfig(initialCfg);
        } else {
          // Probably a non-Satoshi record (e.g. Hal Finney or Gavin) — load hero first, then auto-switch once hydrated
          setPendingUid(targetUid);
          const hero = preparedCore.find((r) => r.uid === CURATED_PRESETS[0].uid) || preparedCore[0];
          if (hero) {
            setActiveRecord(hero);
            setActivePresetId(CURATED_PRESETS[0].id);
            setCardConfig(buildConfigForRecord(hero, initialLang, initMode, CURATED_PRESETS[0]));
          }
        }

        // Background-hydrate remaining 3,335 community records
        const restRes = await fetch(dataUrl("community-rest.json"));
        if (!restRes.ok) return;
        const restRaw: RawArchiveRecord[] = await restRes.json();
        if (cancelled) return;
        const preparedRest = prepareRecords(restRaw);
        setCommunityRecords(preparedRest);
        setIsHydratingCommunity(false);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to load archive data");
          setIsLoadingCore(false);
          setIsHydratingCommunity(false);
        }
      }
    }

    loadCore();
    return () => {
      cancelled = true;
    };
  }, [initialLang]);

  // Resolve pending non-Satoshi preset/permalink once community-rest finishes hydrating
  useEffect(() => {
    if (!pendingUid || isHydratingCommunity) return;
    const target = recordsByUid.get(pendingUid);
    if (target) {
      const preset = findPresetByIdOrUid(activePresetId, target.uid);
      setActiveRecord(target);
      setActivePresetId(preset?.id ?? null);
      setCardConfig(buildConfigForRecord(target, uiLang, cardMode, preset));
      if (!target.isSatoshi) {
        setFilters((prev) => ({ ...prev, satoshiOnly: false }));
      }
    }
    setPendingUid(null);
  }, [pendingUid, isHydratingCommunity, recordsByUid, uiLang, cardMode, activePresetId]);

  // Keep <html lang> aligned with active UI language for screen readers & browsers
  useEffect(() => {
    document.documentElement.lang = uiLang === "zh" ? "zh-CN" : "en";
  }, [uiLang]);

  // Sync Fact-Check mode & query cleanly into URL for instant sharing/refresh persistence
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (workbenchMode === "factcheck") {
      url.searchParams.set("mode", "factcheck");
      if (factCheckQuoteInput.trim()) {
        url.searchParams.set("q", factCheckQuoteInput.trim());
      } else {
        url.searchParams.delete("q");
      }
      url.searchParams.delete("uid");
      url.searchParams.delete("hl");
      url.searchParams.set("lang", uiLang);
      if (articleCoverSafeZone) {
        url.searchParams.set("safe", "1");
      } else {
        url.searchParams.delete("safe");
      }
      window.history.replaceState(null, "", url.toString());
    } else if (url.searchParams.get("mode") === "factcheck") {
      url.searchParams.delete("mode");
      url.searchParams.delete("q");
      window.history.replaceState(null, "", url.toString());
    }
  }, [workbenchMode, factCheckQuoteInput, uiLang, articleCoverSafeZone]);

  // Keyboard shortcut: '/' focuses search when in Archive Search mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        workbenchMode === "search" &&
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workbenchMode]);

  const visiblePresets = useMemo(() => {
    if (presetGroupId === "all") return CURATED_PRESETS;
    const grp = PRESET_GROUPS.find((g) => g.id === presetGroupId);
    if (!grp?.categories) return CURATED_PRESETS;
    return CURATED_PRESETS.filter((p) => grp.categories!.includes(p.category));
  }, [presetGroupId]);

  // Live instant search
  const { hits, expanded } = useMemo(
    () => searchArchive(allRecords, query, filters, 60),
    [allRecords, query, filters]
  );

  // Thread posts for active record
  const activeThreadPosts = useMemo(() => {
    if (!activeRecord) return [];
    return allRecords
      .filter((r) => r.threadKey === activeRecord.threadKey)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  }, [activeRecord, allRecords]);

  const activeThreadMeta = activeRecord ? threadsByKey[activeRecord.threadKey] || null : null;

  const selectRecord = (
    record: ArchiveRecord,
    suggestedHighlights?: number[],
    explicitPreset?: CuratedPreset | null
  ) => {
    const preset =
      explicitPreset !== undefined
        ? explicitPreset
        : findPresetByIdOrUid(null, record.uid);
    setActiveRecord(record);
    setActivePresetId(preset?.id ?? null);
    setCardConfig(buildConfigForRecord(record, uiLang, cardMode, preset, suggestedHighlights));
  };

  const handleSelectPreset = (preset: CuratedPreset) => {
    const rec = recordsByUid.get(preset.uid);
    if (!rec) {
      setActivePresetId(preset.id);
      setPendingUid(preset.uid);
      return;
    }
    if (!rec.isSatoshi) {
      setFilters((prev) => ({ ...prev, satoshiOnly: false }));
    }
    selectRecord(rec, preset.highlightIndices, preset);
  };

  const handleToggleLang = (nextLang: UiLang) => {
    setUiLang(nextLang);
    const nextMode: CardLayoutMode = nextLang === "zh" ? "bilingual" : "english";
    setCardMode(nextMode);
    if (activeRecord) {
      const preset = findPresetByIdOrUid(activePresetId, activeRecord.uid);
      setCardConfig((prev) => {
        const baseCfg = buildConfigForRecord(
          activeRecord,
          nextLang,
          nextMode,
          preset,
          prev?.highlightedSentences
        );
        const keepCustomClaim =
          prev?.claimText &&
          prev.claimText !== preset?.claimZh &&
          prev.claimText !== preset?.claimEn;
        return {
          ...baseCfg,
          highlightedSentences: prev?.highlightedSentences ?? baseCfg.highlightedSentences,
          showClaimCompare: prev?.showClaimCompare ?? baseCfg.showClaimCompare,
          claimText: keepCustomClaim ? prev?.claimText : baseCfg.claimText,
        };
      });
    }
  };

  const handleModeSwitch = (nextMode: CardLayoutMode) => {
    setCardMode(nextMode);
    if (!activeRecord) return;
    const preset = findPresetByIdOrUid(activePresetId, activeRecord.uid);
    setCardConfig((prev) => {
      if (!prev) return prev;
      const fresh = buildConfigForRecord(
        activeRecord,
        uiLang,
        nextMode,
        preset,
        prev.highlightedSentences
      );
      const keepCustomClaim =
        prev.claimText &&
        prev.claimText !== preset?.claimZh &&
        prev.claimText !== preset?.claimEn;
      return {
        ...fresh,
        showQuoteBlock: prev.showQuoteBlock,
        autoFocusExcerpt: prev.autoFocusExcerpt,
        highlightedSentences: prev.highlightedSentences,
        showClaimCompare: prev.showClaimCompare,
        claimText: keepCustomClaim ? prev.claimText : fresh.claimText,
      };
    });
  };

  const toggleSentenceHighlight = (sentIdx: number) => {
    setCardConfig((prev) => {
      if (!prev) return prev;
      const exists = prev.highlightedSentences.includes(sentIdx);
      const next = exists
        ? prev.highlightedSentences.filter((i) => i !== sentIdx)
        : [...prev.highlightedSentences, sentIdx].sort((a, b) => a - b);
      return { ...prev, highlightedSentences: next };
    });
  };

  const handleCopyPermalink = () => {
    if (!activeRecord || !cardConfig) return;
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("uid", activeRecord.uid);
    if (activePresetId) {
      url.searchParams.set("preset", activePresetId);
    }
    if (cardConfig.highlightedSentences.length > 0) {
      url.searchParams.set("hl", cardConfig.highlightedSentences.join(","));
    }
    url.searchParams.set("mode", cardConfig.mode);
    url.searchParams.set("lang", uiLang);
    if (cardConfig.showClaimCompare && cardConfig.claimText?.trim()) {
      url.searchParams.set("claim", cardConfig.claimText.trim());
    }
    if (articleCoverSafeZone) {
      url.searchParams.set("safe", "1");
    }
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
  };

  const handleOpenFactCheckRecordInStudio = (
    record: ArchiveRecord,
    highlightedSentences?: number[]
  ) => {
    if (!record.isSatoshi) {
      setFilters((prev) => ({ ...prev, satoshiOnly: false }));
    }
    selectRecord(record, highlightedSentences);
    setWorkbenchMode("search");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Global sentence indexing helper for rendering clickable paragraphs
  const activeIndexedParagraphs = useMemo(() => {
    if (!activeRecord) return [];
    let cursor = 0;
    return activeRecord.paragraphs.map((p) =>
      p.map((text) => {
        const item = { idx: cursor, text };
        cursor += 1;
        return item;
      })
    );
  }, [activeRecord]);

  return (
    <div className="min-h-screen bg-obsidian text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-archive/95 backdrop-blur">
        <div className="h-1 w-full bg-btc" />
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-btc/15 font-bold text-btc ring-1 ring-btc/40">
              ₿
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-mono text-sm font-bold tracking-tight text-slate-100 sm:text-base">
                  satoshi.bhbtc.xyz
                </h1>
                <span className="hidden rounded-full border border-btc/30 bg-btc/10 px-2 py-0.5 text-[10px] font-semibold text-btc sm:inline-block">
                  2008–2010 PRIMARY ARCHIVE
                </span>
              </div>
              <p className="hidden truncate text-xs text-slate-400 xl:block">
                {uiLang === "zh"
                  ? "3,917 条 2008–2010 一手档案秒搜 · 语录鉴伪器 · 16:9 荧光高亮制图"
                  : "Search 3,917 primary records · Quote Fact-Check · 16:9 Highlighted X Cards"}
              </p>
            </div>
          </div>

          {/* Desktop Top Mode Switcher */}
          <nav
            aria-label={uiLang === "zh" ? "工作台模式切换" : "Workbench mode switcher"}
            className="hidden items-center rounded-xl border border-slate-700/80 bg-panel p-0.5 text-xs md:inline-flex shrink-0"
          >
            <button
              type="button"
              aria-pressed={workbenchMode === "search"}
              onClick={() => setWorkbenchMode("search")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                workbenchMode === "search"
                  ? "bg-btc text-slate-950 font-semibold shadow-sm"
                  : "text-slate-300 hover:text-slate-100"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>{uiLang === "zh" ? "档案检索" : "Archive Search"}</span>
            </button>
            <button
              type="button"
              aria-pressed={workbenchMode === "factcheck"}
              onClick={() => setWorkbenchMode("factcheck")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                workbenchMode === "factcheck"
                  ? "bg-btc text-slate-950 font-semibold shadow-sm"
                  : "text-slate-300 hover:text-slate-100"
              }`}
            >
              <SearchCheck className="h-3.5 w-3.5" />
              <span>{uiLang === "zh" ? "语录鉴伪" : "Fact-Check"}</span>
              <span
                className={`rounded px-1 py-0.5 font-mono text-[9px] font-bold ${
                  workbenchMode === "factcheck"
                    ? "bg-slate-950/20 text-slate-950"
                    : "bg-btc/15 text-btc"
                }`}
              >
                v1.5
              </span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {/* Language switcher */}
            <div
              role="group"
              aria-label={uiLang === "zh" ? "切换界面语言" : "Switch language"}
              className="inline-flex items-center rounded-lg border border-slate-700/80 bg-panel p-0.5 text-xs"
            >
              <button
                type="button"
                aria-pressed={uiLang === "zh"}
                onClick={() => handleToggleLang("zh")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  uiLang === "zh"
                    ? "bg-btc text-slate-950"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                中文
              </button>
              <button
                type="button"
                aria-pressed={uiLang === "en"}
                onClick={() => handleToggleLang("en")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  uiLang === "en"
                    ? "bg-btc text-slate-950"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                EN
              </button>
            </div>

            <a
              href={
                uiLang === "zh"
                  ? "https://beihaili.github.io/Stories-about-Bitcoin/zh/"
                  : "https://beihaili.github.io/Stories-about-Bitcoin/en/"
              }
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1.5 rounded-lg border border-slate-700/80 bg-panel px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-btc/50 hover:text-btc sm:inline-flex"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>{uiLang === "zh" ? "《比特币那些事儿》" : "The Book"}</span>
            </a>

            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-panel px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
            >
              <Info className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{uiLang === "zh" ? "出处" : "About"}</span>
            </button>
          </div>
        </div>

        {/* Mobile Full-Width Mode Switcher (zero crowding on 390px) */}
        <div className="border-t border-slate-800/80 px-4 py-2 md:hidden">
          <div
            role="group"
            aria-label={uiLang === "zh" ? "工作台模式切换" : "Workbench mode switcher"}
            className="grid grid-cols-2 rounded-xl border border-slate-700/80 bg-panel p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={workbenchMode === "search"}
              onClick={() => setWorkbenchMode("search")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition ${
                workbenchMode === "search"
                  ? "bg-btc text-slate-950 font-semibold"
                  : "text-slate-300"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>{uiLang === "zh" ? "档案检索" : "Archive Search"}</span>
            </button>
            <button
              type="button"
              aria-pressed={workbenchMode === "factcheck"}
              onClick={() => setWorkbenchMode("factcheck")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition ${
                workbenchMode === "factcheck"
                  ? "bg-btc text-slate-950 font-semibold"
                  : "text-slate-300"
              }`}
            >
              <SearchCheck className="h-3.5 w-3.5" />
              <span>{uiLang === "zh" ? "语录鉴伪" : "Fact-Check"}</span>
              <span
                className={`rounded px-1 py-0.5 font-mono text-[9px] font-bold ${
                  workbenchMode === "factcheck"
                    ? "bg-slate-950/20 text-slate-950"
                    : "bg-btc/15 text-btc"
                }`}
              >
                v1.5
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Search & Preset Command Bar (Archive Search mode only) */}
      {workbenchMode === "search" && (
      <section className="border-b border-slate-800/80 bg-archive/60">
        <div className="mx-auto max-w-[1600px] space-y-2.5 px-4 py-3 sm:px-6">
          {/* Search input + Filters */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={
                  uiLang === "zh"
                    ? "检索 2008–2010 比特币一手档案"
                    : "Search 2008–2010 Bitcoin primary sources"
                }
                placeholder={
                  uiLang === "zh"
                    ? "输入英文原词或中文母题秒搜（如 quantum / 量子 / Visa / 丢币 / Chaum / topic=202）… 按 / 聚焦"
                    : "Search primary sources (e.g. quantum, Visa, lost coins, Chaum, WikiLeaks, topic=202)… Press /"
                }
                className="w-full rounded-xl border border-slate-700 bg-obsidian py-2.5 pl-10 pr-10 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-btc focus:ring-2 focus:ring-btc/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Compact filter pills */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                aria-pressed={filters.satoshiOnly}
                onClick={() =>
                  setFilters((f) => ({ ...f, satoshiOnly: !f.satoshiOnly }))
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 font-medium transition ${
                  filters.satoshiOnly
                    ? "border-btc/60 bg-btc/15 text-btc"
                    : "border-slate-700 bg-panel text-slate-300 hover:border-slate-500"
                }`}
              >
                {filters.satoshiOnly ? (
                  <CheckSquare className="h-3.5 w-3.5" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                <span>
                  {uiLang === "zh"
                    ? `只看 Satoshi (${manifest?.counts.satoshiTotal ?? 582})`
                    : `Satoshi Only (${manifest?.counts.satoshiTotal ?? 582})`}
                </span>
              </button>

              <div className="inline-flex items-center rounded-lg border border-slate-700 bg-panel p-0.5">
                {(["all", "forum", "email"] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, source: src }))}
                    className={`rounded-md px-2.5 py-1.5 font-medium transition ${
                      filters.source === src
                        ? "bg-slate-700 text-slate-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {src === "all"
                      ? uiLang === "zh"
                        ? "全部"
                        : "All"
                      : src === "forum"
                        ? uiLang === "zh"
                          ? "论坛"
                          : "Forum"
                        : uiLang === "zh"
                          ? "邮件"
                          : "Email"}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center rounded-lg border border-slate-700 bg-panel p-0.5 font-mono">
                {(["all", "2008", "2009", "2010"] as const).map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, year: yr }))}
                    className={`rounded-md px-2 py-1.5 font-medium transition ${
                      filters.year === yr
                        ? "bg-slate-700 text-slate-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {yr === "all" ? (uiLang === "zh" ? "全年" : "All") : yr}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Bilingual Expansion Notice */}
          {expanded.usedChineseExpansion && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-btcAmber">
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>
                {uiLang === "zh"
                  ? `中文母题自动扩展检索英文原档：`
                  : `Expanded Chinese query to English primary terms:`}
              </span>
              {expanded.searchTerms.map((term) => (
                <span
                  key={term}
                  className="rounded bg-btc/15 px-1.5 py-0.5 font-mono text-[11px] text-btc"
                >
                  {term}
                </span>
              ))}
            </div>
          )}

          {/* Curated 25 Iconic Presets Browser (Grouped + Collapsible for 1440px & 390px) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-btc" />
                  {uiLang === "zh"
                    ? `高频预置 (${CURATED_PRESETS.length})`
                    : `Presets (${CURATED_PRESETS.length})`}
                </span>
                {PRESET_GROUPS.map((grp) => {
                  const active = presetGroupId === grp.id;
                  return (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={() => setPresetGroupId(grp.id)}
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "bg-slate-700 text-btc"
                          : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-200"
                      }`}
                    >
                      {uiLang === "zh" ? grp.labelZh : grp.labelEn}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setPresetsExpanded((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700/80 bg-panel px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
              >
                <span>
                  {presetsExpanded
                    ? uiLang === "zh"
                      ? "收起"
                      : "Compact"
                    : uiLang === "zh"
                      ? `展开 (${visiblePresets.length})`
                      : `Grid (${visiblePresets.length})`}
                </span>
                {presetsExpanded ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            </div>

            <div
              className={
                presetsExpanded
                  ? "flex flex-wrap items-center gap-1.5"
                  : "flex items-center gap-2 overflow-x-auto pb-1"
              }
            >
              {visiblePresets.map((preset) => {
                const isSelected = activePresetId === preset.id;
                const isDebate = preset.category === "2026-12 热议";
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      isSelected
                        ? "border-btc bg-btc text-slate-950 font-semibold"
                        : isDebate
                          ? "border-rose-500/50 bg-rose-950/30 text-rose-200 hover:border-rose-400 hover:text-white"
                          : "border-slate-700/90 bg-panel text-slate-300 hover:border-btc/60 hover:text-slate-100"
                    }`}
                  >
                    {uiLang === "zh" ? preset.chipZh : preset.chipEn}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* Main Split Workspace */}
      {loadError ? (
        <div className="mx-auto my-12 max-w-lg rounded-xl border border-red-500/40 bg-red-950/30 p-6 text-center text-sm text-red-200">
          Failed to load local archive bundles: {loadError}
        </div>
      ) : isLoadingCore || !activeRecord || !cardConfig ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-20 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-btc" />
          <span>
            {uiLang === "zh"
              ? "正在加载 2008–2010 中本聪一手档案库…"
              : "Loading 2008–2010 Satoshi primary-source archive…"}
          </span>
        </div>
      ) : workbenchMode === "factcheck" ? (
        <FactCheckPanel
          allRecords={allRecords}
          isHydratingCommunity={isHydratingCommunity}
          uiLang={uiLang}
          quoteInput={factCheckQuoteInput}
          onQuoteChange={setFactCheckQuoteInput}
          articleCoverSafeZone={articleCoverSafeZone}
          onToggleSafeZone={setArticleCoverSafeZone}
          onOpenInStudio={handleOpenFactCheckRecordInStudio}
        />
      ) : (
        <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-5 px-4 py-4 sm:px-6 lg:grid-cols-12">
          {/* LEFT PANE (5 cols / ~42%): Search Results + Interactive Sentence Highlighter */}
          <section className="flex flex-col gap-4 lg:col-span-5">
            {/* Search Hit List */}
            <div className="flex flex-col rounded-xl border border-slate-800 bg-archive overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
                  <Filter className="h-3.5 w-3.5 text-btc" />
                  {query.trim()
                    ? uiLang === "zh"
                      ? `检索命中 ${hits.length} 条`
                      : `${hits.length} matches`
                    : uiLang === "zh"
                      ? `档案浏览器（当前显示 Top ${hits.length}）`
                      : `Archive Browser (Top ${hits.length})`}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {isHydratingCommunity
                    ? uiLang === "zh"
                      ? "Satoshi 已就绪 · 社区库同步中…"
                      : "Satoshi ready · syncing community…"
                    : `${allRecords.length.toLocaleString()} ${uiLang === "zh" ? "条已就绪" : "indexed"}`}
                </span>
              </div>

              <div className="max-h-[260px] divide-y divide-slate-800/80 overflow-y-auto">
                {hits.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-400">
                    {uiLang === "zh"
                      ? "未命中匹配档案。试试英文原词（如 quantum、Visa、SHA-256、Chaum）或取消“只看 Satoshi”。"
                      : "No matching records. Try another keyword or toggle off 'Satoshi Only'."}
                  </div>
                ) : (
                  hits.map((hit) => {
                    const rec = hit.record;
                    const isSelected = rec.uid === activeRecord.uid;
                    return (
                      <button
                        key={rec.uid}
                        type="button"
                        onClick={() =>
                          selectRecord(
                            rec,
                            hit.matchedSentenceIndices.length
                              ? hit.matchedSentenceIndices
                              : undefined
                          )
                        }
                        className={`block w-full px-3.5 py-2.5 text-left transition ${
                          isSelected
                            ? "bg-btc/12 border-l-2 border-l-btc"
                            : "hover:bg-panelHover/80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {rec.isSatoshi && (
                              <span className="shrink-0 rounded bg-btc/20 px-1.5 py-0.5 text-[10px] font-bold text-btc">
                                SATOSHI
                              </span>
                            )}
                            <span className="truncate text-xs font-semibold text-slate-200">
                              {rec.author}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-slate-500">
                              · {getPlatformLabel(rec.platform, uiLang)}
                              {rec.bctTopic ? ` #${rec.bctTopic}` : ""}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400">
                            {rec.date.slice(0, 10)}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-slate-300">
                          {rec.subject}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                          {hit.snippet}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Interactive Original Post Reader & Click-to-Highlight Picker */}
            <div className="flex flex-1 flex-col rounded-xl border border-slate-800 bg-archive overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-panel/60 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <Highlighter className="h-4 w-4 text-highlighter" />
                  <span>
                    {uiLang === "zh"
                      ? "点击下方英文原句即可荧光高亮"
                      : "Click original sentences to highlight"}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-btcAmber">
                    {cardConfig.highlightedSentences.length}{" "}
                    {uiLang === "zh" ? "句已高亮" : "selected"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setThreadDrawerOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-obsidian px-2 py-1 text-slate-300 transition hover:border-btc/60 hover:text-btc"
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>
                      {uiLang === "zh"
                        ? `完整串帖 (${activeThreadMeta?.postCount ?? activeThreadPosts.length})`
                        : `Thread (${activeThreadMeta?.postCount ?? activeThreadPosts.length})`}
                    </span>
                  </button>
                  {activeRecord.url && (
                    <a
                      href={activeRecord.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-obsidian px-2 py-1 text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>{uiLang === "zh" ? "原帖" : "Source"}</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Active Post Meta */}
              <div className="border-b border-slate-800/70 px-4 py-2 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-1">
                <span>
                  {activeRecord.author} · {activeRecord.subject}
                </span>
                <span>
                  {uiLang === "zh"
                    ? `${formatBeijingDate(activeRecord.date)} (${formatUtcDate(activeRecord.date)})`
                    : formatUtcDate(activeRecord.date)}
                </span>
              </div>

              {/* Interactive Paper View */}
              <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[460px]">
                {/* Optional Quoted Context toggle */}
                {activeRecord.quotes.length > 0 && (
                  <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-sky-400">
                        {activeRecord.quotes[0].header}
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={cardConfig.showQuoteBlock}
                          onChange={(e) =>
                            setCardConfig((prev) =>
                              prev ? { ...prev, showQuoteBlock: e.target.checked } : prev
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-600 accent-btc"
                        />
                        <span>
                          {uiLang === "zh" ? "显示在卡片中" : "Show in card"}
                        </span>
                      </label>
                    </div>
                    <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-400">
                      {activeRecord.quotes[0].text}
                    </p>
                  </div>
                )}

                {/* Clickable Sentences */}
                <div className="space-y-3 rounded-lg border border-slate-200/10 bg-[#F8FAFC] p-4 text-slate-900 shadow-inner">
                  {activeIndexedParagraphs.length === 0 ? (
                    <p className="text-xs italic text-slate-500">
                      (This post only contains quoted text.)
                    </p>
                  ) : (
                    activeIndexedParagraphs.map((para, pIdx) => (
                      <p key={pIdx} className="text-[13.5px] leading-[1.7] font-sans">
                        {para.map((sent, sIdx) => {
                          const isHl = cardConfig.highlightedSentences.includes(sent.idx);
                          return (
                            <span key={sent.idx}>
                              {sIdx > 0 && " "}
                              <span
                                role="button"
                                tabIndex={0}
                                aria-pressed={isHl}
                                onClick={() => toggleSentenceHighlight(sent.idx)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    toggleSentenceHighlight(sent.idx);
                                  }
                                }}
                                className={`cursor-pointer rounded px-0.5 py-0.5 transition ${
                                  isHl
                                    ? "archive-highlight-pill font-medium shadow-sm"
                                    : "hover:bg-amber-200/60"
                                }`}
                              >
                                {sent.text}
                              </span>
                            </span>
                          );
                        })}
                      </p>
                    ))
                  )}
                </div>

                {/* Quick Highlight Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, highlightedSentences: [] } : prev
                        )
                      }
                      className="rounded-md border border-slate-700 bg-panel px-2.5 py-1 text-slate-300 hover:border-slate-500"
                    >
                      {uiLang === "zh" ? "清空高亮" : "Clear highlights"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCardConfig((prev) =>
                          prev
                            ? {
                                ...prev,
                                highlightedSentences: activeRecord.flatSentences
                                  .slice(0, Math.min(4, activeRecord.flatSentences.length))
                                  .map((_, i) => i),
                              }
                            : prev
                        )
                      }
                      className="rounded-md border border-slate-700 bg-panel px-2.5 py-1 text-slate-300 hover:border-slate-500"
                    >
                      {uiLang === "zh" ? "高亮前 4 句" : "Highlight first 4"}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {uiLang === "zh"
                      ? "提示：建议每次只高亮 1–3 句核心原话"
                      : "Tip: Highlight 1–3 punchy sentences for mobile readability"}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* RIGHT PANE (7 cols / ~58%): Live 16:9 Canvas Studio & Editor */}
          <section className="flex flex-col gap-4 lg:col-span-7">
            <CardPreview
              record={activeRecord}
              config={cardConfig}
              uiLang={uiLang}
              articleCoverSafeZone={articleCoverSafeZone}
              onToggleSafeZone={setArticleCoverSafeZone}
              onCopyPermalink={handleCopyPermalink}
            />

            {/* Card Styling & Copy Controls */}
            <div className="rounded-xl border border-slate-800 bg-archive p-4 space-y-4">
              {/* Top control bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="inline-flex rounded-lg border border-slate-700 bg-panel p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleModeSwitch("bilingual")}
                    className={`rounded-md px-3 py-1.5 font-medium transition ${
                      cardConfig.mode === "bilingual"
                        ? "bg-btc text-slate-950 font-semibold"
                        : "text-slate-300 hover:text-slate-100"
                    }`}
                  >
                    {uiLang === "zh" ? "双语带批注版" : "Annotated Card"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeSwitch("english")}
                    className={`rounded-md px-3 py-1.5 font-medium transition ${
                      cardConfig.mode === "english"
                        ? "bg-btc text-slate-950 font-semibold"
                        : "text-slate-300 hover:text-slate-100"
                    }`}
                  >
                    {uiLang === "zh" ? "纯英文原档版 (EN CT)" : "Pure EN Archive"}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={cardConfig.autoFocusExcerpt}
                      onChange={(e) =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, autoFocusExcerpt: e.target.checked } : prev
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-btc"
                    />
                    <span>
                      {uiLang === "zh" ? "智能裁切长帖" : "Auto-focus excerpt"}
                    </span>
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={cardConfig.showCstDate}
                      onChange={(e) =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, showCstDate: e.target.checked } : prev
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-btc"
                    />
                    <span>
                      {uiLang === "zh" ? "附加北京时间" : "Include UTC+8"}
                    </span>
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(cardConfig.showClaimCompare)}
                      onChange={(e) =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, showClaimCompare: e.target.checked } : prev
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-rose-500"
                    />
                    <span className={cardConfig.showClaimCompare ? "text-rose-300 font-medium" : ""}>
                      {uiLang === "zh" ? "流言对照" : "Claim vs. Primary"}
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      const preset = findPresetByIdOrUid(activePresetId, activeRecord.uid);
                      setCardConfig(
                        buildConfigForRecord(activeRecord, uiLang, cardConfig.mode, preset)
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-panel px-2.5 py-1 text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{uiLang === "zh" ? "重置文案" : "Reset"}</span>
                  </button>
                </div>
              </div>

              {/* Editable Card Fields */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    {uiLang === "zh" ? "主标题（卡片顶部大白字）" : "Card Headline"}
                  </label>
                  <input
                    type="text"
                    value={cardConfig.title}
                    onChange={(e) =>
                      setCardConfig((prev) =>
                        prev ? { ...prev, title: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-slate-100 outline-none focus:border-btc"
                  />
                </div>

                {/* Optional Viral Claim vs. Primary Text Split Strip */}
                <div className="sm:col-span-2 rounded-lg border border-slate-800/90 bg-panel/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-200">
                      <input
                        type="checkbox"
                        checked={Boolean(cardConfig.showClaimCompare)}
                        onChange={(e) =>
                          setCardConfig((prev) =>
                            prev ? { ...prev, showClaimCompare: e.target.checked } : prev
                          )
                        }
                        className="h-3.5 w-3.5 rounded accent-rose-500"
                      />
                      <span>
                        {uiLang === "zh"
                          ? "流言对照模式（Viral Claim vs. Primary Text）"
                          : "Viral Claim vs. Primary Text (Myth Debunk Strip)"}
                      </span>
                    </label>
                    {cardConfig.showClaimCompare && cardConfig.claimText && (
                      <button
                        type="button"
                        onClick={() =>
                          setCardConfig((prev) =>
                            prev ? { ...prev, claimText: "" } : prev
                          )
                        }
                        className="text-[11px] text-slate-500 hover:text-slate-300"
                      >
                        {uiLang === "zh" ? "清空流言" : "Clear claim"}
                      </button>
                    )}
                  </div>
                  {cardConfig.showClaimCompare && (
                    <input
                      type="text"
                      value={cardConfig.claimText || ""}
                      onChange={(e) =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, claimText: e.target.value } : prev
                        )
                      }
                      placeholder={
                        uiLang === "zh"
                          ? "粘贴一条网传中本聪流言/断章观点，将在卡片原档上方以划除对照栏呈现…"
                          : "Paste a viral Satoshi myth or truncated claim to display struck-through above the primary source…"
                      }
                      className="w-full rounded-lg border border-rose-500/40 bg-obsidian px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-rose-400"
                    />
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    {uiLang === "zh" ? "顶部橙色档案标签" : "Top Orange Archive Tag"}
                  </label>
                  <input
                    type="text"
                    value={cardConfig.tag}
                    onChange={(e) =>
                      setCardConfig((prev) =>
                        prev ? { ...prev, tag: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 font-mono text-xs text-btc outline-none focus:border-btc"
                  />
                </div>

                {cardConfig.mode === "bilingual" && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-400">
                      {uiLang === "zh" ? "底部琥珀色署名 / 备注" : "Attribution Sub-line"}
                    </label>
                    <input
                      type="text"
                      value={cardConfig.subLine}
                      onChange={(e) =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, subLine: e.target.value } : prev
                        )
                      }
                      className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-xs text-btcAmber outline-none focus:border-btc"
                    />
                  </div>
                )}

                {cardConfig.mode === "bilingual" && (
                  <div className="sm:col-span-2">
                    <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span>
                        {uiLang === "zh"
                          ? "下方核心译文 / 一句话批注（留空则自动隐藏批注区并放大原档）"
                          : "Bottom Takeaway / Translation (leave blank to expand archive frame)"}
                      </span>
                      {cardConfig.quoteText && (
                        <button
                          type="button"
                          onClick={() =>
                            setCardConfig((prev) =>
                              prev ? { ...prev, quoteText: "" } : prev
                            )
                          }
                          className="text-slate-500 hover:text-slate-300"
                        >
                          {uiLang === "zh" ? "清空" : "Clear"}
                        </button>
                      )}
                    </label>
                    <textarea
                      rows={2}
                      value={cardConfig.quoteText}
                      onChange={(e) =>
                        setCardConfig((prev) =>
                          prev ? { ...prev, quoteText: e.target.value } : prev
                        )
                      }
                      placeholder={
                        uiLang === "zh"
                          ? "输入 1–2 句精炼中文译文或核心观点，将自动渲染在卡片底部橙色竖条旁…"
                          : "Optional 1–2 line punchy takeaway rendered beside the orange quote bar…"
                      }
                      className="w-full resize-none rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-btc"
                    />
                  </div>
                )}
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Subtle Footer */}
      <footer className="border-t border-slate-800/70 bg-archive/50 py-3">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:px-6">
          <span>
            {uiLang === "zh"
              ? "纯前端静态工具 · 数据只读整理自开源《比特币那些事儿》(CC BY-SA 4.0) 与 2008–2010 公开档案"
              : "100% static client-side tool · Primary sources curated from Stories about Bitcoin (CC BY-SA 4.0)"}
          </span>
          <a
            href="https://x.com/bhbtc1337"
            target="_blank"
            rel="noreferrer"
            className="font-mono text-slate-400 transition hover:text-btc"
          >
            satoshi.bhbtc.xyz · @bhbtc1337
          </a>
        </div>
      </footer>

      {/* Thread Drawer & About Modal */}
      <ThreadDrawer
        open={threadDrawerOpen}
        onClose={() => setThreadDrawerOpen(false)}
        threadMeta={activeThreadMeta}
        posts={activeThreadPosts}
        activeUid={activeRecord?.uid ?? ""}
        isHydratingCommunity={isHydratingCommunity}
        uiLang={uiLang}
        onSelectPost={(rec) => selectRecord(rec)}
      />

      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        manifest={manifest}
        uiLang={uiLang}
      />
    </div>
  );
}
