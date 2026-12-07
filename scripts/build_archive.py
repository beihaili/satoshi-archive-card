#!/usr/bin/env python3
"""
Read-only ETL builder for satoshi.bhbtc.xyz.

Reads primary-source 2008-2010 Bitcoin archives strictly read-only from:
  SATOSHI_ARCHIVE_DIR (default: ../Stories-about-Bitcoin/资料/)
    - forum_posts.json
    - forum_threads.json
    - emails.json

Outputs clean, compact static JSON bundles into apps/satoshi-card/public/data/:
  - satoshi-core.json   (all Satoshi Nakamoto posts & emails — loaded first for instant UX)
  - community-rest.json (all other early community posts & emails — hydrated in background)
  - threads-meta.json   (thread directory & stats)
  - manifest.json       (counts, build timestamp, source attribution)

NEVER writes to or modifies Stories-about-Bitcoin.
"""

import argparse
import html
import json
import os
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
APP_DIR = SCRIPT_DIR.parent
DEFAULT_OUT_DIR = APP_DIR / "public" / "data"


def resolve_default_archive_dir() -> Path:
    """Resolve read-only Stories-about-Bitcoin/资料 directory from env or canonical repo layout."""
    env_dir = os.environ.get("SATOSHI_ARCHIVE_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser()

    candidates = [
        # Canonical workspace layout: code/Content-Brand/x-ops/apps/satoshi-card -> code/Bitcoin/bitcoinstory/Stories-about-Bitcoin/资料
        APP_DIR.parent.parent.parent.parent / "Bitcoin" / "bitcoinstory" / "Stories-about-Bitcoin" / "资料",
        Path("/Users/beihai/code/Bitcoin/bitcoinstory/Stories-about-Bitcoin/资料"),
        # Sibling fallback for standalone cloned repo next to Stories-about-Bitcoin
        APP_DIR.parent / "Stories-about-Bitcoin" / "资料",
    ]
    for cand in candidates:
        if (cand / "forum_posts.json").is_file():
            return cand
    return candidates[0]


DEFAULT_ARCHIVE_DIR = resolve_default_archive_dir()

# Abbreviations & tokens that must NOT trigger sentence boundary splits
PROTECTED_DOT_PATTERNS = [
    r"https?://\S+",
    r"www\.\S+",
    r"\b(?:[a-zA-Z0-9-]+\.)+(?:org|com|net|edu|gov|io|info|uk|de|html|pdf|exe|cpp|h|txt|py|js)\b",
    r"\bv?\d+(?:\.\d+)+\b",
    r"\b(?:e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Inc|Ltd|Fig|No|approx|est|Jan|Feb|Mar|Apr|Aug|Sep|Sept|Oct|Nov|Dec)\.",
    r"\.{2,}",
]
PROTECTED_RE = re.compile("|".join(f"(?:{p})" for p in PROTECTED_DOT_PATTERNS), re.IGNORECASE)


def normalize_whitespace(text: str) -> str:
    text = text.replace("\xa0", " ").replace("\r\n", "\n").replace("\r", "\n")
    # Collapse spaces/tabs within lines, keep line breaks
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.split("\n")]
    out = "\n".join(lines)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out.strip()


def split_sentences(paragraph: str) -> List[str]:
    """Split a paragraph into clean clickable English sentences without breaking URLs/versions/abbrs."""
    text = re.sub(r"\s+", " ", paragraph).strip()
    if not text:
        return []

    # Temporarily mask protected dot-containing tokens
    placeholders: List[str] = []

    def _mask(match: re.Match) -> str:
        idx = len(placeholders)
        placeholders.append(match.group(0))
        return f"\uE000{idx}\uE001"

    masked = PROTECTED_RE.sub(_mask, text)

    # Split after sentence-ending punctuation (. ! ?) followed by optional closing quote/bracket + whitespace
    # Also split when next token starts a capitalized word, quote, parenthetical note, or URL
    raw_parts = re.split(r'(?<=[.!?])(?:["\'\)\]]+)?\s+(?=[A-Z0-9"\'\(\[]|https?://)', masked)

    sentences: List[str] = []
    for part in raw_parts:
        # Restore masked tokens
        restored = re.sub(
            r"\uE000(\d+)\uE001",
            lambda m: placeholders[int(m.group(1))],
            part,
        ).strip()
        if not restored:
            continue
        # Merge tiny orphaned fragments (< 4 chars, e.g. stray numbering "1.") with previous or next
        if sentences and len(restored) < 4:
            sentences[-1] = f"{sentences[-1]} {restored}"
        else:
            sentences.append(restored)

    # If a single sentence is huge (> 420 chars) and contains semicolons or newlines, keep as-is unless huge
    return sentences if sentences else [text]


class ForumPostHTMLParser(HTMLParser):
    """Structured parser for Bitcointalk / P2PFoundation HTML posts separating nested quotes from own text."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.quotes: List[Dict[str, str]] = []
        self.own_chunks: List[str] = []

        self._stack: List[Tuple[str, str]] = []  # (tag, role)
        self._quote_depth = 0
        self._in_quoteheader = False
        self._current_header_chunks: List[str] = []
        self._pending_header: str = ""
        self._current_quote_chunks: List[str] = []

    def _append_text(self, s: str) -> None:
        if self._in_quoteheader:
            self._current_header_chunks.append(s)
        elif self._quote_depth > 0:
            self._current_quote_chunks.append(s)
        else:
            self.own_chunks.append(s)

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        cls = set(attr_map.get("class", "").lower().split())

        role = "other"
        if t == "div" and "quoteheader" in cls:
            role = "quoteheader"
            self._in_quoteheader = True
            self._current_header_chunks = []
        elif (t == "div" and "quote" in cls) or t == "blockquote":
            role = "quote"
            if self._quote_depth == 0:
                self._current_quote_chunks = []
            else:
                self._current_quote_chunks.append("\n")
            self._quote_depth += 1
        elif t == "br":
            self._append_text("\n")
            return
        elif t in ("p", "li", "tr"):
            self._append_text("\n")
        elif t == "img":
            # Skip broken relative emoticon paths; optionally ignore decorative smileys
            return

        if t not in ("br", "img", "hr", "input", "meta", "link"):
            self._stack.append((t, role))

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("br", "img", "hr"):
            return

        # Pop matching tag if on stack
        role = "other"
        for i in range(len(self._stack) - 1, -1, -1):
            if self._stack[i][0] == t:
                _, role = self._stack.pop(i)
                break

        if role == "quoteheader":
            self._in_quoteheader = False
            self._pending_header = normalize_whitespace("".join(self._current_header_chunks))
            self._current_header_chunks = []
        elif role == "quote":
            self._quote_depth = max(0, self._quote_depth - 1)
            if self._quote_depth == 0:
                q_text = normalize_whitespace("".join(self._current_quote_chunks))
                if q_text:
                    self.quotes.append({
                        "header": self._pending_header or "Quoted post",
                        "text": q_text,
                    })
                self._pending_header = ""
                self._current_quote_chunks = []
                # Separate author reply after quote block as a fresh paragraph
                self.own_chunks.append("\n\n")
        elif t in ("p", "div", "li", "tr", "pre", "tt"):
            self._append_text("\n")

    def handle_data(self, data: str) -> None:
        self._append_text(data)


def parse_forum_html(raw_html: str) -> Tuple[List[Dict[str, str]], List[List[str]]]:
    """Return (quotes, paragraphs_of_sentences) for a forum post."""
    if not raw_html:
        return [], []
    parser = ForumPostHTMLParser()
    parser.feed(raw_html)
    parser.close()

    own_clean = normalize_whitespace("".join(parser.own_chunks))
    raw_paras = [p.strip() for p in re.split(r"\n{2,}", own_clean) if p.strip()]

    # If a single paragraph has single newlines (e.g. bullet list or signature), keep bullets tidy
    paragraphs: List[List[str]] = []
    for p in raw_paras:
        sents = split_sentences(p)
        if sents:
            paragraphs.append(sents)

    return parser.quotes, paragraphs


def parse_email_body(raw_text: str) -> Tuple[List[Dict[str, str]], List[List[str]]]:
    """Parse cryptography / p2p-research mailing list email into (quotes, paragraphs_of_sentences)."""
    if not raw_text:
        return [], []

    # Unescape HTML entities & strip inline HTML tags present in p2p-research pipermail dumps
    text = raw_text
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = text.replace("\xa0", " ").replace("\r\n", "\n").replace("\r", "\n")

    # Strip mailing list footers & scrubbed attachment tails
    footer_patterns = [
        r"\n-{10,}\s*\nThe Cryptography Mailing List.*$",
        r"\n_{15,}\s*\np2presearch mailing list.*$",
        r"\n-{10,}\s*next part\s*-{10,}.*$",
    ]
    for pat in footer_patterns:
        text = re.sub(pat, "", text, flags=re.IGNORECASE | re.DOTALL)

    lines = text.split("\n")
    quotes: List[Dict[str, str]] = []
    own_lines: List[str] = []

    pending_header = ""
    current_quote_lines: List[str] = []

    def flush_quote() -> None:
        nonlocal pending_header, current_quote_lines
        if current_quote_lines:
            q_body = normalize_whitespace("\n".join(current_quote_lines))
            if q_body:
                quotes.append({
                    "header": pending_header or "Quoted message",
                    "text": q_body,
                })
        pending_header = ""
        current_quote_lines = []

    for line in lines:
        stripped = line.lstrip()
        if re.match(r"^(On .+ (?:wrote|writes):|.+ (?:wrote|writes):)\s*$", stripped):
            flush_quote()
            pending_header = stripped.rstrip(":")
            continue
        if stripped.startswith(">"):
            # Strip leading '>' markers cleanly
            unquoted = re.sub(r"^(?:>\s*)+", "", stripped)
            current_quote_lines.append(unquoted)
            continue
        # Non-quoted line
        if current_quote_lines:
            # Allow single blank line inside a multi-paragraph quote only if next lines are quoted?
            # Simpler & cleaner: flush quote on any non-quoted text line
            if stripped == "":
                current_quote_lines.append("")
                continue
            flush_quote()
            own_lines.append("")  # paragraph break
        own_lines.append(line)

    flush_quote()

    own_clean = normalize_whitespace("\n".join(own_lines))
    # Unwrap hard 72-col email line wraps within paragraphs (preserve bullet lines and short lines)
    raw_paras = [p.strip() for p in re.split(r"\n{2,}", own_clean) if p.strip()]
    paragraphs: List[List[str]] = []
    for p in raw_paras:
        p_lines = p.split("\n")
        # If looks like a bullet list or schedule table (like halving schedule), keep lines as separate sentences
        is_list_like = len(p_lines) >= 2 and all(
            len(ln) < 75 and (ln.startswith("-") or ln.startswith("*") or ":" in ln[:22])
            for ln in p_lines
        )
        if is_list_like:
            sents = [ln.strip() for ln in p_lines if ln.strip()]
        else:
            joined = re.sub(r"\s*\n\s*", " ", p)
            sents = split_sentences(joined)
        if sents:
            paragraphs.append(sents)

    return quotes, paragraphs


def build_bundles(archive_dir: Path, out_dir: Path) -> Dict[str, Any]:
    threads_path = archive_dir / "forum_threads.json"
    posts_path = archive_dir / "forum_posts.json"
    emails_path = archive_dir / "emails.json"

    for p in (threads_path, posts_path, emails_path):
        if not p.exists():
            raise FileNotFoundError(f"Required read-only source not found: {p}")

    with open(threads_path, "r", encoding="utf-8") as f:
        raw_threads = json.load(f)
    threads_by_id = {t["id"]: t for t in raw_threads}

    satoshi_core: List[Dict[str, Any]] = []
    community_rest: List[Dict[str, Any]] = []
    thread_counts: Dict[str, Dict[str, Any]] = {}

    def register_thread(t_key: str, kind: str, thread_id: int, title: str, platform: str, bct_topic: Optional[int], date_iso: str, is_satoshi: bool) -> None:
        if t_key not in thread_counts:
            thread_counts[t_key] = {
                "threadKey": t_key,
                "kind": kind,
                "threadId": thread_id,
                "title": title,
                "platform": platform,
                "bctTopic": bct_topic,
                "date": date_iso,
                "postCount": 0,
                "satoshiCount": 0,
            }
        meta = thread_counts[t_key]
        meta["postCount"] += 1
        if is_satoshi:
            meta["satoshiCount"] += 1
        if date_iso and (not meta["date"] or date_iso < meta["date"]):
            meta["date"] = date_iso

    with open(posts_path, "r", encoding="utf-8") as f:
        raw_posts = json.load(f)

    for p in raw_posts:
        t_meta = threads_by_id.get(p.get("thread_id"), {})
        url = p.get("url") or t_meta.get("url") or ""
        m_topic = re.search(r"topic=(\d+)", url)
        bct_topic = int(m_topic.group(1)) if m_topic else None
        platform = t_meta.get("source") or ("bitcointalk" if "bitcointalk" in url else "forum")
        author = (p.get("poster_name") or "Unknown").strip()
        is_satoshi = p.get("satoshi_id") is not None or author.lower() in ("satoshi", "satoshi nakamoto")
        subject = (p.get("subject") or t_meta.get("title") or "(untitled)").strip()
        date_iso = p.get("date") or ""
        thread_id = p.get("thread_id")

        quotes, paragraphs = parse_forum_html(p.get("text", ""))
        rec = {
            "uid": f"forum-{p['id']}",
            "kind": "forum",
            "platform": platform,
            "id": p["id"],
            "threadId": thread_id,
            "threadKey": f"forum-{thread_id}",
            "bctTopic": bct_topic,
            "postNum": str(p.get("source_id") or ""),
            "satoshiId": p.get("satoshi_id"),
            "isSatoshi": is_satoshi,
            "author": author,
            "subject": subject,
            "date": date_iso,
            "url": url,
            "quotes": quotes,
            "paragraphs": paragraphs,
        }
        if is_satoshi:
            satoshi_core.append(rec)
        else:
            community_rest.append(rec)

        register_thread(
            t_key=f"forum-{thread_id}",
            kind="forum",
            thread_id=thread_id,
            title=t_meta.get("title") or subject,
            platform=platform,
            bct_topic=bct_topic,
            date_iso=t_meta.get("date") or date_iso,
            is_satoshi=is_satoshi,
        )

    with open(emails_path, "r", encoding="utf-8") as f:
        raw_emails = json.load(f)

    for e in raw_emails:
        author = (e.get("sent_from") or "Unknown").strip()
        is_satoshi = e.get("satoshi_id") is not None or "satoshi" in author.lower()
        platform = e.get("source") or "cryptography"
        subject = (e.get("subject") or "(untitled)").strip()
        date_iso = e.get("date") or ""
        thread_id = e.get("thread_id") or e["id"]

        quotes, paragraphs = parse_email_body(e.get("text", ""))
        rec = {
            "uid": f"email-{e['id']}",
            "kind": "email",
            "platform": platform,
            "id": e["id"],
            "threadId": thread_id,
            "threadKey": f"email-{thread_id}",
            "bctTopic": None,
            "postNum": str(e.get("source_id") or ""),
            "satoshiId": e.get("satoshi_id"),
            "isSatoshi": is_satoshi,
            "author": author,
            "subject": subject,
            "date": date_iso,
            "originalDate": e.get("original_date") or "",
            "url": e.get("url") or "",
            "quotes": quotes,
            "paragraphs": paragraphs,
        }
        if is_satoshi:
            satoshi_core.append(rec)
        else:
            community_rest.append(rec)

        register_thread(
            t_key=f"email-{thread_id}",
            kind="email",
            thread_id=thread_id,
            title=subject,
            platform=platform,
            bct_topic=None,
            date_iso=date_iso,
            is_satoshi=is_satoshi,
        )

    # Sort chronologically for deterministic builds
    satoshi_core.sort(key=lambda r: (r["date"], r["uid"]))
    community_rest.sort(key=lambda r: (r["date"], r["uid"]))
    threads_list = sorted(thread_counts.values(), key=lambda t: (t["date"], t["threadKey"]))

    out_dir.mkdir(parents=True, exist_ok=True)

    def write_compact(path: Path, payload: Any) -> int:
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        path.write_text(raw, encoding="utf-8")
        return len(raw.encode("utf-8"))

    size_core = write_compact(out_dir / "satoshi-core.json", satoshi_core)
    size_rest = write_compact(out_dir / "community-rest.json", community_rest)
    size_threads = write_compact(out_dir / "threads-meta.json", threads_list)

    manifest = {
        "schemaVersion": 1,
        "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "counts": {
            "total": len(satoshi_core) + len(community_rest),
            "satoshiTotal": len(satoshi_core),
            "satoshiForum": sum(1 for r in satoshi_core if r["kind"] == "forum"),
            "satoshiEmail": sum(1 for r in satoshi_core if r["kind"] == "email"),
            "communityTotal": len(community_rest),
            "forumTotal": len(raw_posts),
            "emailTotal": len(raw_emails),
            "threadTotal": len(threads_list),
        },
        "bytes": {
            "satoshiCore": size_core,
            "communityRest": size_rest,
            "threadsMeta": size_threads,
        },
        "attribution": {
            "sourceBook": "Stories about Bitcoin (CC BY-SA 4.0)",
            "sourceRepo": "https://github.com/beihaili/Stories-about-Bitcoin",
            "toolHandle": "@bhbtc1337",
            "toolDomain": "satoshi.bhbtc.xyz",
        },
    }
    write_compact(out_dir / "manifest.json", manifest)
    return manifest


def main() -> None:
    p = argparse.ArgumentParser(description="Build static JSON archive bundles for satoshi.bhbtc.xyz")
    p.add_argument("--archive-dir", type=Path, default=DEFAULT_ARCHIVE_DIR, help="Read-only Stories-about-Bitcoin/资料 directory")
    p.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR, help="Output directory for generated static JSON files")
    args = p.parse_args()

    manifest = build_bundles(args.archive_dir, args.out_dir)
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
