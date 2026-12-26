import { Category, LatestData, RegionCode, Story } from "./types";
import { REGION_CODES } from "./types";

/**
 * Client-side live updater: fetches fresh RSS from region-specific publisher
 * feeds through CORS proxies, dedupes globally across regions, prunes stories
 * older than 48h, and tops each area up to 10 (newest first). Runs on load and
 * then every 15 minutes — no backend, no batch job, zero runtime AI cost.
 */

const REFRESH_MS = 15 * 60 * 1000;
const MAX_PER_AREA = 10;
/** Stories older than this are pruned each cycle so dead links age out. */
const MAX_STORY_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Direct, region-specific publisher feeds (real permalinks, no expiring
 * Google News redirects) and local-language editions per region.
 */
const FEEDS: Record<RegionCode, string[]> = {
  MY: [
    "https://www.thestar.com.my/rss/tags/nation",
    "https://www.malaymail.com/feed/rss/malaysia",
  ],
  SG: [
    "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?category=singapore_all",
  ],
  JP: [
    "https://www.japantimes.co.jp/feed/",
    "https://www3.nhk.or.jp/nhkworld/en/news/rss/all.xml",
  ],
  GB: [
    "https://feeds.bbci.co.uk/news/uk/rss.xml",
    "https://feeds.skynews.com/feeds/rss/uk.xml",
  ],
  US: [
    "https://feeds.apnews.com/rss/apf-topnews",
    "https://feeds.npr.org/1001/rss.xml",
  ],
  AU: [
    "https://www.abc.net.au/news/feed/51120/rss.xml",
    "https://www.theguardian.com/au/rss",
  ],
};

/** Public RSS CORS proxies, tried in order (round-robin remembered). */
const PROXIES = [
  (url: string) => `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
];

const PROXY_INDEX_KEY = "enb_proxy_index";

function guessCategory(title: string): Category {
  const t = title.toLowerCase();
  if (/(chip|ai |tech|software|iphone|google|apple|cyber|robot|digital|startup)/.test(t)) return "tech";
  if (/(econom|market|inflation|bank|rate|trade|export|import|stock|gdp|billion|million|currency|yen|dollar|ringgit)/.test(t)) return "economy";
  if (/(police|attack|accident|crash|flood|fire|quake|storm|warn|safety|security|court|law|arrest|scam|crime)/.test(t)) return "safety";
  return "world";
}

function normTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
}

/** Loose title-similarity key: first 60 normalized chars, to catch wire
    stories republished with slightly different headlines. */
function titleKey(t: string): string {
  return normTitle(t).slice(0, 60);
}

/** Human-readable publisher name from a feed URL, e.g. japantimes.co.jp. */
function feedPublisher(feedUrl: string): string {
  try {
    const host = new URL(feedUrl).hostname.replace(/^www\d*\./, "");
    return host;
  } catch {
    return "Live RSS";
  }
}

function decodeEntities(text: string): string {
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function fetchWithProxies(feedUrl: string): Promise<any | null> {
  let start = 0;
  const saved = Number(localStorage.getItem(PROXY_INDEX_KEY) ?? "0");
  if (Number.isInteger(saved) && saved >= 0 && saved < PROXIES.length) start = saved;
  for (let i = 0; i < PROXIES.length; i++) {
    const idx = (start + i) % PROXIES.length;
    try {
      const res = await fetch(PROXIES[idx](feedUrl), { signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      const json = await res.json();
      localStorage.setItem(PROXY_INDEX_KEY, String(idx));
      return json;
    } catch {
      // Try the next proxy.
    }
  }
  return null;
}

interface RawItem {
  title: string;
  link: string;
  pubDate?: string;
}

function parseFeedJson(json: any): RawItem[] {
  if (json?.items && Array.isArray(json.items)) {
    // rss2json format
    return json.items.map((it: any) => ({
      title: String(it.title ?? ""),
      link: String(it.link ?? ""),
      pubDate: it.pubDate,
    }));
  }
  if (typeof json === "string") {
    // raw XML fallback (allorigins raw)
    try {
      const doc = new DOMParser().parseFromString(json, "text/xml");
      return Array.from(doc.querySelectorAll("item")).map((item) => ({
        title: item.querySelector("title")?.textContent ?? "",
        link: item.querySelector("link")?.textContent ?? "",
        pubDate: item.querySelector("pubDate")?.textContent ?? undefined,
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export interface FetchResult {
  added: number;
  failed: RegionCode[];
  deduped: number;
}

export async function refreshAllRegions(data: LatestData): Promise<FetchResult> {
  const result: FetchResult = { added: 0, failed: [], deduped: 0 };
  const now = Date.now();

  // Global cross-region dedupe: the same wire story must never appear in two
  // regions. First region to claim a URL/title wins.
  const globalUrls = new Set<string>();
  const globalTitleKeys = new Set<string>();

  for (const code of REGION_CODES) {
    const area = data.areas[code];
    if (!area) continue;

    let items: RawItem[] = [];
    let sourceHost = "Live RSS";
    for (const feed of FEEDS[code]) {
      const json = await fetchWithProxies(feed);
      items = parseFeedJson(json);
      if (items.length > 0) {
        // Attribute stories to the real publisher, not a generic label.
        sourceHost = feedPublisher(feed);
        break;
      }
    }

    if (items.length === 0) {
      area.fetch_failed = true;
      result.failed.push(code);
      continue;
    }
    area.fetch_failed = false;

    // Freshness guard: drop stories older than 48h so dead links age out.
    area.top_10 = area.top_10.filter(
      (s) => now - new Date(s.published_at).getTime() < MAX_STORY_AGE_MS
    );

    // Claim this region's surviving stories in the global sets first.
    for (const s of area.top_10) {
      globalUrls.add(s.url);
      globalTitleKeys.add(titleKey(s.title.en));
    }

    const localUrls = new Set(area.top_10.map((s) => s.url));
    const localTitleKeys = new Set(area.top_10.map((s) => titleKey(s.title.en)));

    for (const it of items) {
      if (area.top_10.length >= MAX_PER_AREA) break;
      if (!it.title || !it.link || !it.link.startsWith("http")) continue;
      const title = decodeEntities(it.title);
      if (!title) continue;
      const url = it.link;
      const tk = titleKey(title);
      if (globalUrls.has(url) || globalTitleKeys.has(tk)) {
        result.deduped++;
        continue;
      }
      globalUrls.add(url);
      globalTitleKeys.add(tk);
      if (localUrls.has(url) || localTitleKeys.has(tk)) continue;
      localUrls.add(url);
      localTitleKeys.add(tk);
      const story: Story = {
        rank: 0,
        category: guessCategory(title),
        url,
        source: sourceHost,
        published_at: it.pubDate ? new Date(it.pubDate).toISOString() : new Date().toISOString(),
        needs_translation: true,
        title: { en: title, ms: "", zh: "" },
        summary: { en: "", ms: "", zh: "" },
      };
      area.top_10.push(story);
      result.added++;
    }

    // Newest first, then re-rank.
    area.top_10.sort(
      (a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
    );
    area.top_10 = area.top_10.slice(0, MAX_PER_AREA);
    area.top_10.forEach((s, i) => (s.rank = i + 1));
    area.last_updated = toMytIso(new Date());
  }

  data.updated_at_myt = toMytIso(new Date());
  return result;
}

export function toMytIso(d: Date): string {
  const myt = new Date(d.getTime() + 8 * 3600_000);
  return myt.toISOString().replace("Z", "+08:00");
}

export function computeSlot(d: Date): "morning" | "evening" | "night" {
  const h = Number(
    d.toLocaleString("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", hour12: false })
  );
  if (h >= 5 && h <= 11) return "morning";
  if (h >= 12 && h <= 18) return "evening";
  return "night";
}

export type LiveStatus = "refreshing" | "ok" | "partial" | "error";

/** Kick off periodic refresh; returns a cleanup function plus a manual
    trigger so the UI can offer a "refresh now" action. */
export function startLiveUpdates(
  getData: () => LatestData | null,
  onDataChanged: (d: LatestData) => void,
  onStatus: (status: LiveStatus) => void
): { stop: () => void; refreshNow: () => Promise<void> } {
  let timer: number | undefined;
  let running = false;

  const run = async () => {
    const data = getData();
    if (!data || running) return;
    running = true;
    onStatus("refreshing");
    try {
      const res = await refreshAllRegions(data);
      data.slot = computeSlot(new Date());
      onDataChanged({ ...data });
      if (res.failed.length === 0) onStatus("ok");
      else if (res.failed.length === REGION_CODES.length) onStatus("error");
      else onStatus("partial");
    } catch {
      onStatus("error");
    } finally {
      running = false;
    }
  };

  const firstRun = window.setTimeout(run, 2500);
  timer = window.setInterval(run, REFRESH_MS);

  return {
    stop: () => {
      window.clearTimeout(firstRun);
      if (timer) window.clearInterval(timer);
    },
    refreshNow: run,
  };
}
