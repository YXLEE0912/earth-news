#!/usr/bin/env python3
"""Offline news updater for Earth News Briefing.

Fetches fresh stories from direct, region-specific publisher RSS feeds for
every region, dedupes globally across regions, drops stories older than 48
hours, then uses the OpenAI-compatible ILMU API to classify and translate
each story into natural EN / BM / ZH. Writes public/latest.json so the web
app stays 100% static and zero-token at runtime.

Env (from .env or environment):
  ILMU_API_KEY   API key for the ILMU API (required for AI step; without it
                 the script falls back to raw EN headlines marked
                 needs_translation).
  ILMU_BASE_URL  Optional, default https://api.ilmu.ai/v1
  ILMU_MODEL     Optional, default ilmu-mini-v3.3

Usage: python scripts/update_news.py
"""

from __future__ import annotations

import html
import json
import os
import re
import sys
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

try:
    import feedparser
except ImportError:
    print("feedparser is required: pip install -r requirements.txt", file=sys.stderr)
    raise

try:
    import requests
except ImportError:
    requests = None  # type: ignore[assignment]

try:
    # Optional .env loader without python-dotenv dependency.
    from dotenv import load_dotenv  # type: ignore[import-untyped]

    load_dotenv()
except ImportError:
    _ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
    if _ENV_FILE.exists():
        for line in _ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip("'\""))

MYT = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parent.parent
OUTPUT_PATH = ROOT / "public" / "latest.json"

MAX_PER_AREA = 10
MAX_STORY_AGE_H = 48
MIN_TITLE_LEN = 8

CATEGORIES = ("world", "tech", "economy", "safety")

# Direct, region-specific publisher feeds (real permalinks, no expiring
# Google News redirect links).
REGION_FEEDS: dict[str, dict[str, Any]] = {
    "MY": {
        "label": {"en": "Malaysia", "bm": "Malaysia", "zh": "大马"},
        "lat": 3.139,
        "lng": 101.6869,
        "feeds": [
            "https://www.thestar.com.my/rss/tags/nation",
            "https://www.malaymail.com/feed/rss/malaysia",
        ],
    },
    "SG": {
        "label": {"en": "Singapore", "bm": "Singapura", "zh": "新加坡"},
        "lat": 1.3521,
        "lng": 103.8198,
        "feeds": [
            "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?category=singapore_all",
        ],
    },
    "JP": {
        "label": {"en": "Japan", "bm": "Jepun", "zh": "日本"},
        "lat": 35.6762,
        "lng": 139.6503,
        "feeds": [
            "https://www.japantimes.co.jp/feed/",
            "https://www3.nhk.or.jp/nhkworld/en/news/rss/all.xml",
        ],
    },
    "GB": {
        "label": {"en": "United Kingdom", "bm": "United Kingdom", "zh": "英国"},
        "lat": 51.5072,
        "lng": -0.1276,
        "feeds": [
            "https://feeds.bbci.co.uk/news/uk/rss.xml",
            "https://feeds.skynews.com/feeds/rss/uk.xml",
        ],
    },
    "US": {
        "label": {"en": "United States", "bm": "Amerika Syarikat", "zh": "美国"},
        "lat": 38.9072,
        "lng": -77.0369,
        "feeds": [
            "https://feeds.apnews.com/rss/apf-topnews",
            "https://feeds.npr.org/1001/rss.xml",
        ],
    },
    "AU": {
        "label": {"en": "Australia", "bm": "Australia", "zh": "澳洲"},
        "lat": -33.8688,
        "lng": 151.2093,
        "feeds": [
            "https://www.abc.net.au/news/feed/51120/rss.xml",
            "https://www.theguardian.com/au/rss",
        ],
    },
}


def _clean(text: str) -> str:
    text = html.unescape(text or "")
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def norm_title(t: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", t.lower()).strip()


def title_key(t: str) -> str:
    """Loose similarity key catching wire stories republished with edits."""
    return norm_title(t)[:60]


def fetch_feed(url: str, timeout: int = 30) -> list[Any]:
    for attempt in (1, 2):
        try:
            feed = feedparser.parse(
                url,
                request_headers={"User-Agent": "Mozilla/5.0 (compatible; EarthNewsBriefing/1.0)"},
            )
            if feed.entries:
                return feed.entries
            if getattr(feed, "bozo", False) and attempt == 1:
                continue
        except Exception as exc:
            print(f"  ! feed error {url}: {exc}", file=sys.stderr)
        time.sleep(1.5)
    return []


def parse_published(entry: Any) -> str:
    for attr in ("published_parsed", "updated_parsed"):
        st = getattr(entry, attr, None)
        if st:
            try:
                from calendar import timegm

                dt = datetime.fromtimestamp(timegm(st), tz=timezone.utc)
                return dt.isoformat()
            except Exception:
                continue
    raw = getattr(entry, "published", "") or getattr(entry, "updated", "")
    if raw:
        try:
            from email.utils import parsedate_to_datetime

            return parsedate_to_datetime(raw).astimezone(timezone.utc).isoformat()
        except Exception:
            pass
    return datetime.now(timezone.utc).isoformat()


def collect_candidates(code: str, global_urls: set[str], global_titles: set[str]):
    """Fetch region-specific feeds; return items not seen in ANY region."""
    region = REGION_FEEDS[code]
    items: list[dict[str, Any]] = []
    seen_local: set[str] = set()

    for feed_url in region["feeds"]:
        for entry in fetch_feed(feed_url):
            title = _clean(getattr(entry, "title", ""))
            link = getattr(entry, "link", "") or ""
            if not title or len(title) < MIN_TITLE_LEN or not link.startswith("http"):
                continue
            tk = title_key(title)
            if link in global_urls or tk in global_titles or tk in seen_local:
                continue
            seen_local.add(tk)
            global_urls.add(link)
            global_titles.add(tk)
            host = re.sub(r"^www\d*\.", "", urlparse(link).netloc) or "Unknown"
            items.append(
                {
                    "url": link,
                    "source": host,
                    "title": title,
                    "published_at": parse_published(entry),
                }
            )

    # Newest first, cap the candidate volume sent to the AI.
    items.sort(key=lambda it: it["published_at"], reverse=True)
    return items[:25]


# ---------------------------------------------------------------------------
# ILMU API (OpenAI-compatible) classification + translation
# ---------------------------------------------------------------------------

SYSTEM_PROMPT = (
    "You are a news editor for a multilingual Malaysian briefing app. You receive "
    "JSON articles, each with index, url, source, title, and published_at.\n"
    "For EVERY article, respond in the same order with:\n"
    "1. category: exactly one of world, tech, economy, safety.\n"
    "2. title: natural translations in en (English), bm (natural Malaysian Bahasa "
    "Malaysia - use terms like 'potongan kadar' for rate cut, 'pencerobohan data' "
    "for data breach, 'penipuan' for scam; never word-for-word English), and "
    "zh (natural Simplified Chinese).\n"
    "3. summary: exactly 2 sentences, max 280 characters total, in en, bm, zh. "
    "Use ONLY facts present in the title/source; never invent facts, numbers, or names.\n"
    'Respond with ONLY JSON: {"results":[{"index":0,"category":"world",'
    '"title":{"en":"","bm":"","zh":""},"summary":{"en":"","bm":"","zh":""}}]}'
)


def call_ilmu(candidates: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    api_key = os.environ.get("ILMU_API_KEY")
    if not api_key:
        print("  ! ILMU_API_KEY not set; falling back to untranslated output", file=sys.stderr)
        return None
    if requests is None:
        print("  ! requests not installed; falling back to untranslated output", file=sys.stderr)
        return None

    base_url = os.environ.get("ILMU_BASE_URL", "https://api.ilmu.ai/v1").rstrip("/")
    model = os.environ.get("ILMU_MODEL", "ilmu-mini-v3.3")
    payload_items = [
        {"index": i, "url": c["url"], "source": c["source"], "title": c["title"]}
        for i, c in enumerate(candidates)
    ]
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps(payload_items, ensure_ascii=False)},
        ],
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "max_tokens": 8000,
    }
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    try:
        resp = requests.post(f"{base_url}/chat/completions", headers=headers, json=body, timeout=180)
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"].strip()
        if content.startswith("```"):
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.IGNORECASE)
        data = json.loads(content)
        results = data.get("results")
        return results if isinstance(results, list) else None
    except Exception as exc:
        print(f"  ! ILMU API call failed: {exc}", file=sys.stderr)
        return None


def to_story(code: str, cand: dict[str, Any], rank: int, ai: dict[str, Any] | None) -> dict[str, Any]:
    """Map a candidate (+optional AI result) to the frontend Story schema."""
    story: dict[str, Any] = {
        "rank": rank,
        "category": "world",
        "url": cand["url"],
        "source": cand["source"],
        "published_at": cand["published_at"],
        "title": {"en": cand["title"], "ms": "", "zh": ""},
        "summary": {"en": "", "ms": "", "zh": ""},
    }
    if ai:
        cat = ai.get("category")
        title = ai.get("title") or {}
        summary = ai.get("summary") or {}
        if cat in CATEGORIES:
            story["category"] = cat
        if all(isinstance(title.get(k), str) and title.get(k) for k in ("en", "bm", "zh")):
            story["title"] = {
                "en": _clean(title["en"])[:200],
                "ms": _clean(title["bm"])[:200],
                "zh": _clean(title["zh"])[:200],
            }
        if all(isinstance(summary.get(k), str) and summary.get(k) for k in ("en", "bm", "zh")):
            story["summary"] = {
                "en": _clean(summary["en"])[:300],
                "ms": _clean(summary["bm"])[:300],
                "zh": _clean(summary["zh"])[:300],
            }
    if not story["summary"]["en"]:
        story["needs_translation"] = True
    return story


# ---------------------------------------------------------------------------
# Document assembly + validation
# ---------------------------------------------------------------------------


def compute_slot(now: datetime) -> str:
    h = now.astimezone(MYT).hour
    if 5 <= h <= 11:
        return "morning"
    if 12 <= h <= 18:
        return "evening"
    return "night"


def build_document(now: datetime) -> dict[str, Any]:
    cutoff = now - timedelta(hours=MAX_STORY_AGE_H)
    areas: dict[str, Any] = {}
    global_urls: set[str] = set()
    global_titles: set[str] = set()
    total = 0

    for code, region in REGION_FEEDS.items():
        print(f"[{code}] fetching region-specific feeds…")
        candidates = [
            c
            for c in collect_candidates(code, global_urls, global_titles)
            if datetime.fromisoformat(c["published_at"]) > cutoff
        ]
        print(f"[{code}] {len(candidates)} fresh unique candidates (48h, cross-region deduped)")

        stories: list[dict[str, Any]] = []
        if candidates:
            results = call_ilmu(candidates)
            by_index = {r.get("index"): r for r in results or [] if isinstance(r, dict)}
            for i, cand in enumerate(candidates[:MAX_PER_AREA]):
                stories.append(to_story(code, cand, 0, by_index.get(i)))
            if by_index:
                print(f"[{code}] ILMU translated {len(by_index)} stories")
            else:
                print(f"[{code}] using untranslated fallback", file=sys.stderr)

        stories = stories[:MAX_PER_AREA]
        for i, s in enumerate(stories):
            s["rank"] = i + 1
        total += len(stories)

        areas[code] = {
            "code": code,
            "label": region["label"],
            "lat": region["lat"],
            "lng": region["lng"],
            "top_10": stories,
            "last_updated": now.astimezone(MYT).isoformat(timespec="seconds"),
            "fetch_failed": len(stories) == 0,
        }

    return {
        "date": now.astimezone(MYT).strftime("%Y-%m-%d"),
        "slot": compute_slot(now),
        "updated_at_myt": now.astimezone(MYT).isoformat(timespec="seconds"),
        "areas": areas,
        "_total": total,
    }


def validate_document(doc: dict[str, Any]) -> bool:
    if doc.get("slot") not in ("morning", "evening", "night"):
        return False
    for code in REGION_FEEDS:
        area = doc.get("areas", {}).get(code)
        if not area or not isinstance(area.get("top_10"), list):
            return False
        urls = set()
        for s in area["top_10"]:
            if not s.get("url", "").startswith("http"):
                return False
            if s.get("category") not in CATEGORIES:
                return False
            if s["url"] in urls:
                return False
            urls.add(s["url"])
    return True


def main() -> int:
    now = datetime.now(timezone.utc)
    print(f"Run at {now.isoformat()} (MYT slot={compute_slot(now)})")

    doc = build_document(now)
    total = doc.pop("_total")

    if not validate_document(doc):
        print("Document failed validation; aborting write.", file=sys.stderr)
        return 1

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    new_json = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"

    old = OUTPUT_PATH.read_text(encoding="utf-8") if OUTPUT_PATH.exists() else None
    with open(OUTPUT_PATH, "w", encoding="utf-8", newline="\n") as f:
        f.write(new_json)

    status = "unchanged" if old == new_json else "updated"
    print(f"Wrote {OUTPUT_PATH} ({status}); {total} stories across {len(doc['areas'])} areas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
