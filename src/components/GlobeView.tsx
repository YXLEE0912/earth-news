import { useEffect, useRef } from "react";
import Globe from "globe.gl";
import type { GlobeInstance } from "globe.gl";
import { LatestData, Lang, RegionCode } from "../types";

interface Props {
  data: LatestData;
  lang: Lang;
  activeRegion: RegionCode | null;
  onSelectRegion: (code: RegionCode) => void;
}

const PIN_ALTITUDE = 0.012;

/** Subsolar point: where the sun is directly overhead right now. */
function subsolarPoint(now: Date): { lat: number; lng: number } {
  const rad = Math.PI / 180;
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const dayOfYear = (now.getTime() - start) / 86400000;
  // Declination: ~ -23.44° at Dec solstice, +23.44° at Jun solstice.
  const decl = -23.44 * Math.cos(rad * ((360 / 365.24) * (dayOfYear + 10)));
  // Longitude where local solar time is noon.
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  const lng = (12 - utcHours) * 15;
  return { lat: decl, lng: ((lng + 540) % 360) - 180 };
}

interface PinPoint {
  code: string;
  lat: number;
  lng: number;
  label: { en: string; ms: string; zh: string };
  count: number;
}

function toPoints(data: LatestData): PinPoint[] {
  return Object.values(data.areas).map((a) => ({
    code: a.code,
    lat: a.lat,
    lng: a.lng,
    label: a.label,
    count: a.top_10.length,
  }));
}

function pinColor(activeRegion: RegionCode | null) {
  return (p: object) => ((p as PinPoint).code === activeRegion ? "#f59e0b" : "#38bdf8");
}

function pinTooltip(lang: Lang) {
  return (p: object) => {
    const d = p as PinPoint;
    const name = d.label[lang] || d.label.en;
    const unit = lang === "zh" ? "条新闻" : d.count === 1 ? "story" : "stories";
    return `<div style="padding:8px 12px;border-radius:10px;background:rgba(8,12,24,.85);border:1px solid rgba(255,255,255,.15);color:#e2e8f0;font:500 13px ui-sans-serif,system-ui;backdrop-filter:blur(4px);white-space:nowrap">${name} · ${d.count} ${unit}</div>`;
  };
}

export default function GlobeView({ data, lang, activeRegion, onSelectRegion }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeInstance | null>(null);
  // Latest props for use inside globe.gl event closures.
  const propsRef = useRef({ data, lang, activeRegion, onSelectRegion });
  propsRef.current = { data, lang, activeRegion, onSelectRegion };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const globe = new Globe(container, { animateIn: true })
      .width(container.clientWidth)
      .height(container.clientHeight)
      .backgroundColor("rgba(3,4,10,0)")
      .globeImageUrl("//unpkg.com/three-globe/example/img/earth-blue-marble.jpg")
      .bumpImageUrl("//unpkg.com/three-globe/example/img/earth-topology.png")
      .atmosphereColor("#7dd3fc")
      .atmosphereAltitude(0.18)
      .pointsData(toPoints(propsRef.current.data))
      .pointLat((d: object) => (d as PinPoint).lat)
      .pointLng((d: object) => (d as PinPoint).lng)
      .pointAltitude(PIN_ALTITUDE)
      .pointRadius(0.9)
      .pointColor(pinColor(propsRef.current.activeRegion))
      .pointLabel(pinTooltip(propsRef.current.lang))
      .pointsMerge(false)
      .onPointClick((d: object) => {
        const point = d as PinPoint;
        const { onSelectRegion: select, activeRegion: current } = propsRef.current;
        select(point.code as RegionCode);
        if (current !== point.code) {
          globe.pointOfView({ lat: point.lat, lng: point.lng, altitude: 1.6 }, 1100);
        }
      })
      .onGlobeClick(() => {
        propsRef.current.onSelectRegion(null as unknown as RegionCode);
      });

    // Real sun: move the existing directional light to the current subsolar
    // point, so the day/night terminator matches actual local time.
    const scene = (globe as unknown as { scene: () => import("three").Scene }).scene();
    let sun: { position: { set: (x: number, y: number, z: number) => void }; intensity: number } | undefined;
    scene?.traverse((obj) => {
      if (!sun && (obj as import("three").DirectionalLight).isDirectionalLight) {
        sun = obj as unknown as { position: { set: (x: number, y: number, z: number) => void }; intensity: number };
      }
    });
    const setSunPosition = () => {
      const { lat, lng } = subsolarPoint(new Date());
      const rad = Math.PI / 180;
      // Place the light far out along the sun direction.
      const r = 300;
      sun?.position.set(
        r * Math.cos(lat * rad) * Math.cos(lng * rad),
        r * Math.sin(lat * rad),
        r * Math.cos(lat * rad) * Math.sin(lng * rad)
      );
    };
    let sunTimer: number | undefined;
    if (sun) {
      sun.intensity = 2.2;
      setSunPosition();
      // Refresh the sun position every minute.
      sunTimer = window.setInterval(setSunPosition, 60_000);
    }

    globeRef.current = globe;
    globe.pointOfView({ lat: 18, lng: 100, altitude: 2.6 }, 0);

    const onResize = () => {
      if (!containerRef.current) return;
      globe.width(containerRef.current.clientWidth);
      globe.height(containerRef.current.clientHeight);
    };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      if (sunTimer) window.clearInterval(sunTimer);
      globe._destructor();
      containerRef.current?.replaceChildren();
    };
    // Build once; prop updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-apply pin color / tooltip language when the active region or lang changes.
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    globe.pointsData(toPoints(propsRef.current.data));
    globe.pointColor(pinColor(activeRegion));
    globe.pointLabel(pinTooltip(lang));
  }, [activeRegion, lang, data]);

  return <div ref={containerRef} className="absolute inset-0" />;
}
