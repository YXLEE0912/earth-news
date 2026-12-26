import { useEffect, useMemo, useState } from "react";
import { Category, LatestData, Lang, RegionCode, Story } from "../types";
import {
  CATEGORY_COLOR,
  CATEGORY_KEYS,
  CATEGORY_LABEL,
  UI,
  liveHeadlineNote,
  relativeTime,
} from "../i18n";

interface Props {
  data: LatestData;
  lang: Lang;
  region: RegionCode | null;
  onClose: () => void;
}

const FILTER_KEY = "enb_category_filter";

function loadSavedFilter(): Category | "all" {
  const saved = localStorage.getItem(FILTER_KEY);
  if (saved === "all" || CATEGORY_KEYS.includes(saved as Category)) {
    return saved as Category | "all";
  }
  return "all";
}

/** True when the card has no real translated summary (live RSS story). */
function isLivePlaceholder(story: Story): boolean {
  return Boolean(story.needs_translation) && !story.summary.en;
}

export default function NewsDrawer({ data, lang, region, onClose }: Props) {
  const t = UI[lang];
  const [filter, setFilter] = useState<Category | "all">(loadSavedFilter);

  useEffect(() => {
    localStorage.setItem(FILTER_KEY, filter);
  }, [filter]);

  const area = region ? data.areas[region] : null;

  const stories = useMemo(() => {
    if (!area) return [];
    const all = area.top_10;
    return filter === "all" ? all : all.filter((s) => s.category === filter);
  }, [area, filter]);

  if (!region || !area) return null;

  const name = area.label[lang] || area.label.en;

  const cachedNote = area.fetch_failed
    ? lang === "zh"
      ? "缓存数据 · 刷新失败"
      : lang === "ms"
        ? "Data cached · muat semula gagal"
        : "Cached · refresh failed"
    : area.last_updated
      ? lang === "zh"
        ? "缓存数据"
        : lang === "ms"
          ? "Data cached"
          : "Cached data"
      : null;

  return (
    <aside className="drawer-in absolute inset-x-0 bottom-0 z-20 flex max-h-[60vh] flex-col rounded-t-3xl border-t border-white/10 bg-slate-950/70 shadow-2xl shadow-black/60 backdrop-blur-xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-full md:max-w-md md:rounded-none md:border-l md:border-t-0">
        {/* Drag-handle affordance on mobile */}
        <div className="flex shrink-0 justify-center pt-2.5 md:hidden">
          <div className="h-1 w-10 rounded-full bg-slate-500/60" />
        </div>

        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-4 pb-3 pt-3 md:pt-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">{name}</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {area.top_10.length} {area.top_10.length === 1 ? t.story : t.stories}
              {cachedNote && <span className="text-amber-300"> · {cachedNote}</span>}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
            aria-label={t.close}
          >
            ✕ {t.close}
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2 border-b border-white/10 px-4 py-3">
          {(["all", ...CATEGORY_KEYS] as const).map((key) => {
            const active = filter === key;
            const label = key === "all" ? t.all : CATEGORY_LABEL[key][lang];
            return (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                    : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="drawer-scroll flex-1 overflow-y-auto p-4">
          {stories.length === 0 ? (
            <div className="mt-16 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-white/5 text-xl">
                📭
              </div>
              <p className="mt-3 text-sm font-medium text-slate-200">{t.emptyTitle}</p>
              <p className="mx-auto mt-1 max-w-[16rem] text-xs text-slate-400">
                {t.emptyBody}
              </p>
            </div>
          ) : (
            <ol className="space-y-3">
              {stories.map((s) => (
                <NewsCard key={`${s.rank}-${s.url}`} story={s} lang={lang} />
              ))}
            </ol>
          )}
        </div>
      </aside>
  );
}

function NewsCard({ story, lang }: { story: Story; lang: Lang }) {
  const t = UI[lang];
  const cat: Category = story.category;
  const placeholder = isLivePlaceholder(story);
  return (
    <li>
      <a
        href={story.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block rounded-2xl border border-white/10 bg-white/5 p-4 transition hover:border-sky-400/40 hover:bg-white/10"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-sky-300">#{story.rank}</span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{
              color: CATEGORY_COLOR[cat],
              backgroundColor: `${CATEGORY_COLOR[cat]}1f`,
            }}
          >
            {CATEGORY_LABEL[cat][lang]}
          </span>
          {story.needs_translation && (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
              {lang === "zh" ? "未翻译" : lang === "ms" ? "Belum diterjemah" : "Untranslated"}
            </span>
          )}
        </div>
        <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-100">
          {story.title[lang] || story.title.en}
        </h3>
        {placeholder ? (
          <p className="mt-1.5 text-xs italic leading-relaxed text-slate-500">
            {liveHeadlineNote(lang, story.source, story.published_at)}
          </p>
        ) : (
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            {story.summary[lang] || story.summary.en}
          </p>
        )}
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
          <span>{story.source}</span>
          <time dateTime={story.published_at}>{relativeTime(story.published_at, lang)}</time>
        </div>
        <span className="sr-only">{t.openArticle}</span>
      </a>
    </li>
  );
}
