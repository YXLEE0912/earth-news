import { LatestData, Lang, REGION_CODES, RegionCode } from "../types";

interface Props {
  data: LatestData;
  lang: Lang;
  activeRegion: RegionCode | null;
  onSelectRegion: (code: RegionCode) => void;
}

/** Short labels + flags for the quick-jump strip. */
const REGION_META: Record<RegionCode, { flag: string; short: Record<Lang, string> }> = {
  MY: { flag: "🇲🇾", short: { en: "Malaysia", ms: "Malaysia", zh: "大马" } },
  SG: { flag: "🇸🇬", short: { en: "Singapore", ms: "Singapura", zh: "新加坡" } },
  JP: { flag: "🇯🇵", short: { en: "Japan", ms: "Jepun", zh: "日本" } },
  GB: { flag: "🇬🇧", short: { en: "UK", ms: "UK", zh: "英国" } },
  US: { flag: "🇺🇸", short: { en: "US", ms: "AS", zh: "美国" } },
  AU: { flag: "🇦🇺", short: { en: "Australia", ms: "Australia", zh: "澳洲" } },
};

/** Always-visible horizontal strip of region chips so users can switch
    region without aiming at small pins on the rotating globe. */
export default function RegionStrip({ data, lang, activeRegion, onSelectRegion }: Props) {
  return (
    <nav className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-3">
      <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-white/5 p-1.5 shadow-lg shadow-black/40 backdrop-blur-md">
        {REGION_CODES.map((code) => {
          const meta = REGION_META[code];
          const active = code === activeRegion;
          const count = data.areas[code]?.top_10.length ?? 0;
          return (
            <button
              key={code}
              onClick={() => onSelectRegion(code)}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${
                active
                  ? "bg-sky-500/90 text-white shadow"
                  : "text-slate-300 hover:bg-white/10"
              }`}
              aria-pressed={active}
              title={meta.short[lang]}
            >
              <span aria-hidden>{meta.flag}</span>
              <span>{meta.short[lang]}</span>
              {count > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                    active ? "bg-white/25 text-white" : "bg-white/10 text-slate-400"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
