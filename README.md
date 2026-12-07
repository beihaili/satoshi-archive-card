# satoshi.bhbtc.xyz — 2008–2010 Satoshi Archive, Quote Fact-Checker & 16:9 Card Studio (v1.5)

Pure client-side static web utility for searching **3,845** early Bitcoin forum posts (543 attributed to Satoshi: 542 from 2009–2010 + 1 disputed 2014 P2P Foundation post) and **72** public mailing-list emails (2008–2010, 39 by Satoshi), fact-checking viral claimed Satoshi quotes against all **3,917** public records, clicking any original sentence to apply `#FFF073` fluorescent highlighting, and exporting X-ready **1600×900 (16:9)** PNG archive & verdict cards (`satoshi.bhbtc.xyz · @bhbtc1337`).

---

## Architecture Highlights

- **Read-only ETL (`scripts/build_archive.py`)**: Reads `Stories-about-Bitcoin/资料/{forum_posts,forum_threads,emails}.json` strictly read-only (zero writes to the source book repo; automatically resolves the local archive directory from `apps/satoshi-card/` or honors `SATOSHI_ARCHIVE_DIR`), splits quoted blocks from author text, segments clickable sentences, and emits split static JSON bundles into `public/data/`:
  - `satoshi-core.json` (582 Satoshi records, loaded first for instant first paint)
  - `community-rest.json` (3,335 early community posts, hydrated in background)
  - `threads-meta.json` (278 threads for full-thread context inspection)
- **Quote Fact-Check Engine (`src/lib/factCheck.ts` + `src/components/FactCheckPanel.tsx`)**: Paste any viral quote (strips curly quotes, ellipses, and `— Satoshi Nakamoto` suffixes) to classify across 4 honest tiers (`VERIFIED_SATOSHI`, `DISPUTED_SATOSHI`, `ATTRIBUTED_TO_OTHER`, `NOT_FOUND`), shareable via `?mode=factcheck&q=...` permalinks, with 1-click export of `1600×900` CN or Pure-EN Verdict Cards.
- **Zero-Backend Bilingual Search (`src/lib/search.ts`) & 25 Curated Presets (`src/data/presets.ts`)**: Word-boundary ASCII matching + Chinese-to-English topic trigger expansion + VIP author weighting + direct Bitcointalk topic lookup (`topic=202`) + 25 categorized iconic presets.
- **Native HTML5 Canvas 2D Engine (`src/lib/cardRenderer.ts`)**: Mirrors `x-ops/scripts/make_archive_card.py` (`1600×900`, `#0F141C` slate, `#F7931A` Bitcoin orange, `#FFF073` inline highlighter) with authentic Bitcointalk / P2P Foundation / Mailing List frames, **X Article Cover Safe Zone** (`240×140px` bottom-left clearance so X's corner badge never covers text), auto-focused excerpt windows, Bilingual vs Pure English CT layout toggle, and 1-click Copy PNG / Download PNG / Copy Citation.

---

## Local Development

```bash
# 1. Refresh static archive JSON bundles from local read-only Stories-about-Bitcoin/资料/
npm run data:build

# 2. Start Vite dev server
npm run dev

# 3. Run unit & data integrity tests
npm test

# 4. Build production static bundle (dist/)
npm run build
```

---

## Deployment Path (Cloudflare Workers + Static Assets — Recommended)

This app builds into a 100% portable static SPA (`dist/`). Cloudflare recommends **Workers + Workers Static Assets** for all new static sites and SPAs (with `cf` CLI, requiring Node.js 22.18+):

### Option A: Deploy via `cf` CLI (Direct to `satoshi.bhbtc.xyz`)

This project already includes `cloudflare.config.ts` and `@cloudflare/vite-plugin` configured for Workers Static Assets + custom domain `satoshi.bhbtc.xyz`:

```bash
# 1. Install Cloudflare official CLI once
npm install --global cf

# 2. Authenticate with your Cloudflare account
cf auth login

# 3. Build and deploy Workers Static Assets (automatically binds satoshi.bhbtc.xyz)
cf deploy
```

Because `bhbtc.xyz` DNS is on Cloudflare, TLS certificates provision automatically when `satoshi.bhbtc.xyz` is attached.

### Option B: Standalone Public Repo + Workers Builds / GitHub Pages

To avoid exposing private operational notes from `x-ops/`, push **only** the contents of `apps/satoshi-card/` to a dedicated clean repository (e.g. `beihaili/satoshi-archive-card`):

- **Cloudflare Workers Builds**: Connect the repo in Cloudflare Dashboard -> Build command: `npm run build`, output directory: `dist`.
- **GitHub Pages fallback**: Publish `dist/` via GitHub Actions (`actions/deploy-pages@v4`) with `CNAME` set to `satoshi.bhbtc.xyz`.

---

## Attribution & License

- Historical primary-source dataset curated from open-source **《比特币那些事儿》（Stories about Bitcoin）** (`CC BY-SA 4.0`, `https://github.com/beihaili/Stories-about-Bitcoin`) and original public 2008–2010 Bitcointalk / P2P Foundation / Cryptography Mailing List archives.
- Application code: MIT. Maintained by `@bhbtc1337`.
