import { useCallback, useEffect, useRef, useState } from "react";
import GlobeView from "./components/GlobeView";
import TopBar from "./components/TopBar";
import NewsDrawer from "./components/NewsDrawer";
import RegionStrip from "./components/RegionStrip";
import { LatestData, Lang, RegionCode } from "./types";
import { UI } from "./i18n";
import { startLiveUpdates, LiveStatus } from "./liveUpdate";

export default function App() {
  const [data, setData] = useState<LatestData | null>(null);
  const [lang, setLang] = useState<Lang>("en");
  const [activeRegion, setActiveRegion] = useState<RegionCode | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("ok");
  const dataRef = useRef<LatestData | null>(null);
  dataRef.current = data;

  const load = useCallback(() => {
    setLoadError(false);
    fetch(`latest.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: LatestData) => setData(json))
      .catch(() => setLoadError(true));
  }, []);

  useEffect(load, [load]);

  // Live updates: refresh RSS for all regions on load and every 15 minutes.
  // The badge in TopBar is clickable to force a manual refresh.
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    const { stop, refreshNow } = startLiveUpdates(
      () => dataRef.current,
      setData,
      setLiveStatus
    );
    refreshRef.current = refreshNow;
    return stop;
  }, []);
  const handleManualRefresh = useCallback(() => {
    refreshRef.current?.();
  }, []);

  const t = UI[lang];

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#03040a]">
      {data && (
        <GlobeView
          data={data}
          lang={lang}
          activeRegion={activeRegion}
          onSelectRegion={setActiveRegion}
        />
      )}

      <TopBar
        data={data}
        lang={lang}
        onLangChange={setLang}
        onHome={() => setActiveRegion(null)}
        liveStatus={liveStatus}
        onRefresh={handleManualRefresh}
      />

      {data && (
        <RegionStrip
          data={data}
          lang={lang}
          activeRegion={activeRegion}
          onSelectRegion={setActiveRegion}
        />
      )}

      {data && (
        <NewsDrawer
          data={data}
          lang={lang}
          region={activeRegion}
          onClose={() => setActiveRegion(null)}
        />
      )}

      {!data && !loadError && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-3 text-slate-300">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-500 border-t-transparent" />
            <span className="text-sm tracking-wide">{t.loading}</span>
          </div>
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="max-w-sm rounded-2xl border border-white/10 bg-white/5 p-6 text-center backdrop-blur">
            <p className="font-semibold text-slate-100">{t.errorTitle}</p>
            <p className="mt-2 text-sm text-slate-400">{t.errorBody}</p>
            <button
              onClick={load}
              className="mt-4 rounded-lg bg-sky-500/80 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-500"
            >
              {t.retry}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
