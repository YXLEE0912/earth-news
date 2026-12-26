import { Lang, Slot, Category } from "./types";

export const SLOT_LABELS: Record<Slot, Record<Lang, string>> = {
  morning: { en: "Morning", ms: "Pagi", zh: "早报" },
  evening: { en: "Evening", ms: "Petang", zh: "晚报" },
  night: { en: "Night", ms: "Malam", zh: "夜报" },
};

export const UI: Record<Lang, Record<string, string>> = {
  en: {
    appTitle: "Earth News Briefing",
    updated: "Updated",
    stories: "stories",
    story: "story",
    all: "All",
    world: "World",
    tech: "Tech",
    economy: "Economy",
    safety: "Safety",
    emptyTitle: "Not enough stories yet",
    emptyBody: "This region has fewer stories than expected. Check back after the next batch update.",
    close: "Close",
    language: "Language",
    loading: "Loading latest briefing…",
    errorTitle: "Could not load briefing data",
    errorBody: "Make sure public/data/latest.json exists, then refresh.",
    retry: "Retry",
    openArticle: "Open article",
    backToGlobe: "Back to globe",
  },
  ms: {
    appTitle: "Taklimat Berita Bumi",
    updated: "Dikemas kini",
    stories: "berita",
    story: "berita",
    all: "Semua",
    world: "Dunia",
    tech: "Teknologi",
    economy: "Ekonomi",
    safety: "Keselamatan",
    emptyTitle: "Belum cukup berita",
    emptyBody: "Rantau ini mempunyai lebih sedikit berita daripada biasa. Sila semak selepas kemas kini kelompok seterusnya.",
    close: "Tutup",
    language: "Bahasa",
    loading: "Memuatkan taklimat terkini…",
    errorTitle: "Gagal memuatkan data taklimat",
    errorBody: "Pastikan public/data/latest.json wujud, kemudian muat semula.",
    retry: "Cuba semula",
    openArticle: "Buka artikel",
    backToGlobe: "Kembali ke glob",
  },
  zh: {
    appTitle: "地球新闻简报",
    updated: "更新于",
    stories: "条新闻",
    story: "条新闻",
    all: "全部",
    world: "国际",
    tech: "科技",
    economy: "经济",
    safety: "安全",
    emptyTitle: "新闻数量不足",
    emptyBody: "该地区的新闻少于预期。请在下一次批量更新后再查看。",
    close: "关闭",
    language: "语言",
    loading: "正在加载最新简报…",
    errorTitle: "无法加载简报数据",
    errorBody: "请确认 public/data/latest.json 存在后刷新页面。",
    retry: "重试",
    openArticle: "打开原文",
    backToGlobe: "返回地球",
  },
};

export const CATEGORY_KEYS: Category[] = ["world", "tech", "economy", "safety"];

export const LIVE_STATUS: Record<string, Record<Lang, string>> = {
  refreshing: { en: "refreshing", ms: "menyegarkan", zh: "刷新中" },
  ok: { en: "live", ms: "langsung", zh: "实时" },
  partial: {
    en: "some regions delayed",
    ms: "sesetengah rantau tertunda",
    zh: "部分地区延迟",
  },
  error: {
    en: "offline, showing cached",
    ms: "luar talian, tunjuk cached",
    zh: "离线，显示缓存",
  },
};

/** Relative time like "2h ago" / "2j lalu" / "2小时前". */
export function relativeTime(iso: string, lang: Lang): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (lang === "zh") {
    if (mins < 1) return "刚刚";
    if (mins < 60) return `${mins}分钟前`;
    if (hours < 24) return `${hours}小时前`;
    return `${days}天前`;
  }
  if (lang === "ms") {
    if (mins < 1) return "baru sahaja";
    if (mins < 60) return `${mins}m lalu`;
    if (hours < 24) return `${hours}j lalu`;
    return `${days}h lalu`;
  }
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

/** Localized placeholder for live-fetched stories without a translation. */
export function liveHeadlineNote(lang: Lang, source: string, iso: string): string {
  const when = relativeTime(iso, lang);
  if (lang === "zh") return `来自 ${source} 的实时标题 · ${when}`;
  if (lang === "ms") return `Tajuk utama langsung dari ${source} · ${when}`;
  return `Live headline from ${source} · ${when}`;
}

export const CATEGORY_LABEL: Record<Category, Record<Lang, string>> = {
  world: { en: "World", ms: "Dunia", zh: "国际" },
  tech: { en: "Tech", ms: "Teknologi", zh: "科技" },
  economy: { en: "Economy", ms: "Ekonomi", zh: "经济" },
  safety: { en: "Safety", ms: "Keselamatan", zh: "安全" },
};

export const CATEGORY_COLOR: Record<Category, string> = {
  world: "#60a5fa",
  tech: "#a78bfa",
  economy: "#34d399",
  safety: "#f87171",
};
