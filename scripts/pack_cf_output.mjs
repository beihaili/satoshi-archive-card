#!/usr/bin/env node
/**
 * Packages Vite's pure static `dist/` build into Cloudflare CLI (`cf`)
 * Build Output Specification v0 (`.cloudflare/output/v0/`) for assets-only
 * Workers Static Assets deployment (`cf deploy --prebuilt`).
 */
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const v0Dir = path.join(rootDir, ".cloudflare", "output", "v0");
const workerDir = path.join(v0Dir, "workers", "default");
const assetsDir = path.join(workerDir, "assets");

const configMod = await import(path.join(rootDir, "cloudflare.config.ts"));
const cfg = configMod.default;

await rm(path.join(rootDir, ".cloudflare", "output"), { recursive: true, force: true });
await mkdir(assetsDir, { recursive: true });

await writeFile(
  path.join(v0Dir, "config.json"),
  JSON.stringify(
    {
      ...(cfg.accountId ? { accountId: cfg.accountId } : {}),
      buildContext: { isPreview: false },
    },
    null,
    2
  ),
  "utf-8"
);

await writeFile(
  path.join(workerDir, "worker.config.json"),
  JSON.stringify(cfg.worker, null, 2),
  "utf-8"
);

await cp(distDir, assetsDir, { recursive: true });
console.log(`Packaged Cloudflare Build Output v0 -> ${v0Dir}`);
