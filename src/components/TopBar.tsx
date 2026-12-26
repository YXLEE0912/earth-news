import { LatestData, Lang } from "../types";
import { LIVE_STATUS, SLOT_LABELS, UI } from "../i18n";

interface Props {
  data: LatestData | null;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  onHome: () => void;
  liveStatus?: "refreshing" | "ok" | "partial" | "error";
  onRefresh?: () => void;
}

function formatMyt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export default function TopBar({ data, lang, onLangChange, onHome, liveStatus, onRefresh }: Props) {
  const t = UI[lang];

  const langs: { key: Lang; label: string }[] = [
    { key: "en", label: "EN" },
    { key: "ms", label: "BM" },
    { key: "zh", label: "中文" },
  ];

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 p-4">
      <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 shadow-lg shadow-black/40 backdrop-blur-md">
        <button
          onClick={onHome}
          className="flex items-center gap-2.5"
          title={t.backToGlobe}
        >
          <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-base shadow-inner">
            🌏
          </span>
          <span className="hidden sm:block text-left">
            <span className="block text-sm font-semibold leading-tight text-slate-100">
              {t.appTitle}
            </span>
            {data && (
              <button
                onClick={onRefresh}
                className="flex items-center gap-1.5 text-left text-[11px] leading-tight text-slate-400 hover:text-slate-200"
                title={lang === "zh" ? "点击立即刷新新闻" : lang === "ms" ? "Klik untuk segar semula sekarang" : "Click to refresh news now"}
              >
                <span
                  className={`live-dot inline-block h-1.5 w-1.5 rounded-full ${
                    liveStatus === "refreshing"
                      ? "bg-amber-400"
                      : liveStatus === "ok"
                        ? "bg-emerald-400"
                        : "bg-rose-400"
                  }`}
                />
                {SLOT_LABELS[data.slot][lang]} · {t.updated}{" "}
                {formatMyt(data.updated_at_myt)} MYT
                {liveStatus && liveStatus !== "ok" && (
                  <span className={liveStatus === "refreshing" ? "text-amber-300" : "text-rose-300"}>
                    · {LIVE_STATUS[liveStatus][lang]}
                  </span>
                )}
                <span aria-hidden className="ml-0.5">⟳</span>
              </button>
            )}
          </span>
        </button>
      </div>

      <div className="pointer-events-auto flex items-center rounded-2xl border border-white/10 bg-white/5 p-1 shadow-lg shadow-black/40 backdrop-blur-md">
        {langs.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => onLangChange(key)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              lang === key
                ? "bg-sky-500/90 text-white shadow"
                : "text-slate-300 hover:bg-white/10"
            }`}
            aria-pressed={lang === key}
          >
            {label}
          </button>
        ))}
      </div>
    </header>
  );
}
