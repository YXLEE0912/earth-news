#!/usr/bin/env python3
"""Earth News Briefing batch job.

Fetches RSS news candidates for 6 regions, pre-filters them locally (0 tokens),
asks an OpenAI-compatible LLM to rank, categorize, summarize and translate at
most 10 stories per region, and overwrites public/data/latest.json.

Env vars:
  AI_API_KEY   API key for the OpenAI-compatible endpoint (optional; without
               it the script falls back to raw RSS output everywhere).
  AI_BASE_URL  Base URL of the endpoint, e.g. https://api.openai.com/v1
  AI_MODEL     Model name, e.g. gpt-4o-mini, gemini-2.0-flash, ...

Usage: python scripts/fetch_and_curate.py
"""

from __future__ import annotations

import html
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from typing import Any
from urllib.parse import urlparse, parse_qs

try:
    import feedparser
except ImportError:
    print("feedparser is required: pip install -r requirements.txt", file=sys.stderr)
    raise

try:
    import requests
except ImportError:
    requests = None  # type: ignore[assignment]

# Optional fallback scraper (kept soft so the job runs without it).
try:
    from scrapling.fetchers import Fetcher  # type: ignore

    HAVE_SCRAPLING = True
except Exception:
    HAVE_SCRAPLING = False

MYT = timezone(timedelta(hours=8))

OUTPUT_PATH = os.path.join(os.path.dirname(__file__), "..", "public", "data", "latest.json")

MAX_PER_AREA = 10
CANDIDATES_PER_AREA = 25
MIN_TITLE_LEN = 8

# ---------------------------------------------------------------------------
# Region configuration: Google News RSS editions + supplementary native feeds.
# ---------------------------------------------------------------------------

REGIONS: dict[str, dict[str, Any]] = {
    "MY": {
        "label": {"en": "Malaysia", "ms": "Malaysia", "zh": "马来西亚"},
        "lat": 3.139,
        "lng": 101.6869,
        "google_news": {"hl": "en-MY", "gl": "MY", "ceid": "MY:en"},
        "topic_query": "",
        "feeds": [
            "https://www.thestar.com.my/rss/tags/nation",
            "https://www.malaymail.com/feed/rss/malaysia",
        ],
    },
    "SG": {
        "label": {"en": "Singapore", "ms": "Singapura", "zh": "新加坡"},
        "lat": 1.3521,
        "lng": 103.8198,
        "google_news": {"hl": "en-SG", "gl": "SG", "ceid": "SG:en"},
        "topic_query": "",
        "feeds": ["https://www.channelnewsasia.com/api/v1/rss-outbound-feed?category=singapore_all"],
    },
    "JP": {
        "label": {"en": "Japan", "ms": "Jepun", "zh": "日本"},
        "lat": 35.6762,
        "lng": 139.6503,
        "google_news": {"hl": "en-JP", "gl": "JP", "ceid": "JP:en"},
        "topic_query": "",
        "feeds": [
            "https://www.japantimes.co.jp/feed/",
            "https://www3.nhk.or.jp/nhkworld/en/news/rss/all.xml",
        ],
    },
    "GB": {
        "label": {"en": "United Kingdom", "ms": "United Kingdom", "zh": "英国"},
        "lat": 51.5072,
        "lng": -0.1276,
        "google_news": {"hl": "en-GB", "gl": "GB", "ceid": "GB:en"},
        "topic_query": "",
        "feeds": [
            "https://feeds.bbci.co.uk/news/uk/rss.xml",
            "https://feeds.skynews.com/feeds/rss/uk.xml",
        ],
    },
    "US": {
        "label": {"en": "United States", "ms": "Amerika Syarikat", "zh": "美国"},
        "lat": 38.9072,
        "lng": -77.0369,
        "google_news": {"hl": "en-US", "gl": "US", "ceid": "US:en"},
        "topic_query": "",
        "feeds": [
            "https://feeds.apnews.com/rss/apf-topnews",
            "https://feeds.npr.org/1001/rss.xml",
        ],
    },
    "AU": {
        "label": {"en": "Australia", "ms": "Australia", "zh": "澳大利亚"},
        "lat": -33.8688,
        "lng": 151.2093,
        "google_news": {"hl": "en-AU", "gl": "AU", "ceid": "AU:en"},
        "topic_query": "",
        "feeds": [
            "https://www.abc.net.au/news/feed/51120/rss.xml",
            "https://www.theguardian.com/au/rss",
        ],
    },
}

TOPIC_QUERY = "top news OR headlines"

CATEGORIES = ("world", "tech", "economy", "safety")


@dataclass
class Candidate:
    url: str
    source: str
    title: str
    summary: str
    published_at: str


# ---------------------------------------------------------------------------
# Fetch helpers
# ---------------------------------------------------------------------------


def _clean(text: str) -> str:
    text = html.unescape(text or "")
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _source_from_entry(entry, feed_url: str) -> str:
    try:
        host = urlparse(entry.get("link") or feed_url).netloc
        host = re.sub(r"^www\d*\.", "", host)
        return host or "Unknown"
    except Exception:
        return "Unknown"


def _google_news_url(entry_link: str) -> str:
    """Google News RSS wraps the real article in a `url=` query parameter."""
    try:
        qs = parse_qs(urlparse(entry_link).query)
        if "url" in qs and qs["url"]:
            return qs["url"][0]
    except Exception:
        pass
    return entry_link


def fetch_rss(url: str, timeout: int = 30) -> list[Any]:
    for attempt in (1, 2):
        try:
            feed = feedparser.parse(url, request_headers={"User-Agent": "Mozilla/5.0 (compatible; EarthNewsBriefing/1.0)"})
            if feed.entries:
                return feed.entries
            if getattr(feed, "bozo", False) and attempt == 1:
                continue
        except Exception as exc:
            print(f"  ! feed error {url}: {exc}", file=sys.stderr)
        time.sleep(1.5)
    return []


def collect_candidates(code: str) -> list[Candidate]:
    region = REGIONS[code]
    gn = region["google_news"]
    query = TOPIC_QUERY
    gn_url = (
        f"https://news.google.com/rss/search?q={query}"
        f"&hl={gn['hl']}&gl={gn['gl']}&ceid={gn['ceid']}"
    )

    raw_entries: list[tuple[Any, str]] = []
    for feed_url in [gn_url] + region["feeds"]:
        for entry in fetch_rss(feed_url):
            raw_entries.append((entry, feed_url))

    candidates: list[Candidate] = []
    seen_urls: set[str] = set()
    seen_titles: set[str] = set()

    def norm_title(t: str) -> str:
        return re.sub(r"[^a-z0-9 ]", "", t.lower()).strip()

    def add(entry, feed_url) -> None:
        title = _clean(getattr(entry, "title", ""))
        link = getattr(entry, "link", "") or ""
        if feed_url.startswith("https://news.google.com"):
            link = _google_news_url(link)
        if not title or len(title) < MIN_TITLE_LEN or not link.startswith("http"):
            return
        source = _source_from_entry(entry, feed_url)
        # Google News titles look like "Headline - Publisher"; strip the tail.
        if feed_url.startswith("https://news.google.com") and " - " in title:
            title, _, tail = title.rpartition(" - ")
            if tail and len(tail) < 60:
                source = tail
            else:
                title += " - " + tail
        nt = norm_title(title)
        if link in seen_urls or nt in seen_titles:
            return
        seen_urls.add(link)
        seen_titles.add(nt)
        summary = _clean(getattr(entry, "summary", "") or getattr(entry, "description", ""))
        published = getattr(entry, "published", "") or ""
        candidates.append(
            Candidate(url=link, source=source, title=title, summary=summary[:400], published_at=published)
        )

    for entry, feed_url in raw_entries:
        add(entry, feed_url)

    # Newest first when dates are parseable; keep a stable order otherwise.
    def sort_key(c: Candidate) -> tuple[int, int]:
        dt = None
        for fmt in ("%a, %d %b %Y %H:%M:%S %Z", "%a, %d %b %Y %H:%M:%S %z"):
            try:
                dt = datetime.strptime(c.published_at, fmt)
                break
            except ValueError:
                continue
        return (0, -int(dt.timestamp())) if dt else (1, 0)

    candidates.sort(key=sort_key)
    return candidates[:CANDIDATES_PER_AREA]


def scrape_teaser(url: str) -> str:
    """Optional scrapling fallback when the RSS teaser is too short."""
    if not HAVE_SCRAPLING or requests is None:
        return ""
    try:
        page = Fetcher.get(url)
        text = _clean(getattr(page, "text", "") or "")
        if len(text) > 120:
            return text[:500]
    except Exception as exc:
        print(f"  ! scrapling fallback failed for {url}: {exc}", file=sys.stderr)
    return ""


# ---------------------------------------------------------------------------
# AI curation (OpenAI-compatible endpoint, strict JSON output)
# ---------------------------------------------------------------------------

SYSTEM_PROMPT = """You are a news editor for a multilingual briefing app. You receive a JSON list of candidate articles for one country, each with url, source, title, and maybe summary.

Your job:
1. Select and rank AT MOST 10 unique, most newsworthy stories. Discard duplicates, near-duplicates, opinion pieces, and low-value items.
2. For each selected story assign exactly one category from: world, tech, economy, safety.
3. Write a 2-sentence summary (max 280 chars total) in English, Standard Bahasa Melayu, and Simplified Chinese.
4. Translate the headline into the same three languages. Keep proper nouns accurate.
5. Use ONLY facts present in the provided articles. NEVER invent headlines, URLs, facts, or numbers. Preserve the exact "url" and "source" strings from the input.

Respond with ONLY this JSON (no markdown fences, no commentary):
{"stories":[{"rank":1,"category":"world","url":"<exact input url>","source":"<exact input source>","title":{"en":"","ms":"","zh":""},"summary":{"en":"","ms":"","zh":""}}]}"""


def build_user_prompt(code: str, candidates: list[Candidate]) -> str:
    items = [
        {
            "index": i,
            "url": c.url,
            "source": c.source,
            "title": c.title,
            "summary": c.summary[:220],
        }
        for i, c in enumerate(candidates)
    ]
    return json.dumps(
        {"country": REGIONS[code]["label"]["en"], "candidates": items},
        ensure_ascii=False,
    )


def call_llm(prompt: str) -> str | None:
    api_key = os.environ.get("AI_API_KEY")
    base_url = os.environ.get("AI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.environ.get("AI_MODEL", "gpt-4o-mini")
    if not api_key:
        print("  ! AI_API_KEY not set; skipping AI curation", file=sys.stderr)
        return None
    if requests is None:
        print("  ! requests not installed; skipping AI curation", file=sys.stderr)
        return None

    url = f"{base_url}/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "max_tokens": 4096,
    }
    try:
        resp = requests.post(url, headers=headers, json=payload, timeout=120)
        resp.raise_for_status()
        data = resp.json()
        return data["choices"][0]["message"]["content"]
    except Exception as exc:
        print(f"  ! LLM call failed: {exc}", file=sys.stderr)
        return None


def parse_llm_json(raw: str | None) -> list[dict[str, Any]] | None:
    if not raw:
        return None
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE)
    try:
        data = json.loads(text)
        stories = data.get("stories")
        if not isinstance(stories, list) or not stories:
            return None
        return stories
    except (json.JSONDecodeError, AttributeError):
        return None


def validate_story(story: dict[str, Any], url_to_candidate: dict[str, Candidate]) -> dict[str, Any] | None:
    url = story.get("url")
    if not isinstance(url, str) or url not in url_to_candidate:
        return None  # Reject invented URLs outright.
    cand = url_to_candidate[url]
    title = story.get("title")
    summary = story.get("summary")
    category = story.get("category", "world")
    if category not in CATEGORIES:
        category = "world"
    if not isinstance(title, dict) or not all(title.get(k) for k in ("en", "ms", "zh")):
        title = {"en": cand.title, "ms": cand.title, "zh": cand.title}
    if not isinstance(summary, dict) or not all(summary.get(k) for k in ("en", "ms", "zh")):
        summary = {"en": cand.summary or cand.title, "ms": cand.summary or cand.title, "zh": cand.summary or cand.title}
    return {
        "rank": 0,  # filled after re-ranking
        "category": category,
        "url": cand.url,
        "source": story.get("source") or cand.source,
        "published_at": cand.published_at,
        "title": {k: _clean(str(title[k]))[:200] for k in ("en", "ms", "zh")},
        "summary": {k: _clean(str(summary[k]))[:300] for k in ("en", "ms", "zh")},
    }


def fallback_story(rank: int, cand: Candidate) -> dict[str, Any]:
    return {
        "rank": rank,
        "category": "world",
        "url": cand.url,
        "source": cand.source,
        "published_at": cand.published_at,
        "needs_translation": True,
        "title": {"en": cand.title, "ms": cand.title, "zh": cand.title},
        "summary": {
            "en": cand.summary or cand.title,
            "ms": cand.summary or cand.title,
            "zh": cand.summary or cand.title,
        },
    }


# ---------------------------------------------------------------------------
# Slot computation + output
# ---------------------------------------------------------------------------


def compute_slot(now: datetime) -> str:
    h = now.hour
    if 5 <= h <= 11:
        return "morning"
    if 12 <= h <= 18:
        return "evening"
    return "night"


def build_document(now: datetime) -> dict[str, Any]:
    slot = compute_slot(now)
    areas: dict[str, Any] = {}

    for code, region in REGIONS.items():
        print(f"[{code}] collecting candidates…")
        candidates = collect_candidates(code)
        print(f"[{code}] {len(candidates)} candidates after pre-filter")

        stories: list[dict[str, Any]] = []
        if candidates:
            raw = call_llm(build_user_prompt(code, candidates))
            parsed = parse_llm_json(raw)
            url_to_candidate = {c.url: c for c in candidates}
            if parsed:
                seen: set[str] = set()
                for s in parsed:
                    v = validate_story(s, url_to_candidate)
                    if v and v["url"] not in seen:
                        seen.add(v["url"])
                        stories.append(v)
            if stories:
                print(f"[{code}] AI curated {len(stories)} stories")
            else:
                print(f"[{code}] AI curation failed/invalid → raw fallback", file=sys.stderr)

        if not stories:
            stories = [fallback_story(i + 1, c) for i, c in enumerate(candidates[:MAX_PER_AREA])]

        stories = stories[:MAX_PER_AREA]
        for i, s in enumerate(stories):
            s["rank"] = i + 1

        areas[code] = {
            "code": code,
            "label": region["label"],
            "lat": region["lat"],
            "lng": region["lng"],
            "top_10": stories,
        }

    return {
        "date": now.strftime("%Y-%m-%d"),
        "slot": slot,
        "updated_at_myt": now.astimezone(MYT).isoformat(timespec="seconds"),
        "areas": areas,
    }


def validate_document(doc: dict[str, Any]) -> bool:
    if doc.get("slot") not in ("morning", "evening", "night"):
        return False
    for code in REGIONS:
        area = doc.get("areas", {}).get(code)
        if not area or not isinstance(area.get("top_10"), list):
            return False
        for s in area["top_10"]:
            if not s.get("url", "").startswith("http") or s.get("category") not in CATEGORIES:
                return False
    return True


def main() -> int:
    now = datetime.now(timezone.utc)
    print(f"Run at {now.isoformat()} (slot={compute_slot(now)})")

    doc = build_document(now)

    if not validate_document(doc):
        print("Document failed validation; aborting write.", file=sys.stderr)
        return 1

    out_path = os.path.normpath(os.path.abspath(OUTPUT_PATH))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    old = None
    if os.path.exists(out_path):
        try:
            with open(out_path, encoding="utf-8") as f:
                old = f.read()
        except OSError:
            old = None

    new_json = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(new_json)

    status = "unchanged" if old == new_json else "updated"
    total = sum(len(a["top_10"]) for a in doc["areas"].values())
    print(f"Wrote {out_path} ({status}); {total} stories across {len(doc['areas'])} areas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
