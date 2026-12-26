# 🌏 Earth News Briefing

An interactive 3D Earth that shows live top news from **6 regions** — Malaysia 🇲🇾, Singapore 🇸🇬, Japan 🇯🇵, United Kingdom 🇬🇧, United States 🇺🇸, Australia 🇦🇺 — in **English, Bahasa Malaysia, and Simplified Chinese**, with a real-time sun terminator that matches actual local time.

![stack](https://img.shields.io/badge/React_18-TypeScript-3178c6) ![vite](https://img.shields.io/badge/Vite-5-646cff) ![tailwind](https://img.shields.io/badge/Tailwind-3-38bdf8) ![cost](https://img.shields.io/badge/infrastructure_cost-RM0-success)

## ✨ Features

| Feature | Details |
| --- | --- |
| 🌍 Sunlit 3D globe | Day-texture Earth (globe.gl / three.js) with a directional sun placed at the **real subsolar point** — morning sunlight over Kuala Lumpur at 8 AM MYT, night side at 8 PM. Refreshes every minute. |
| 📍 Region pins | Glowing pins with hover tooltips (`Malaysia · 10 stories`); clicking flies the camera to the country and opens the news drawer. |
| ⚡ Quick-jump chips | Always-visible strip of 6 flags + story counts — switch regions without aiming at small pins. |
| 🗂️ Category filters | `All / World / Tech / Economy / Safety` chips; the choice persists across reloads (`localStorage`). |
| 🌐 Trilingual UI | `EN \| BM \| 中文` switches 100% of the interface instantly: labels, headlines, summaries, relative timestamps ("2h ago" / "2j lalu" / "2小时前"), and live-status text. |
| 📱 Mobile-first drawer | Bottom sheet (`60vh`, drag handle) on phones; side panel on desktop. |
| 🔄 Live updates | The browser fetches fresh RSS **every 15 minutes** through public CORS proxies, dedupes globally across regions, and prunes stories older than 48 hours. Status badge shows `live / refreshing / some regions delayed / offline, showing cached` in the active language. |
| 🚫 Zero duplication | Strict per-region publisher feeds + global cross-region dedupe (URL + title-similarity) — the same wire story never appears in two regions. |
| 🤖 Zero runtime AI cost | No per-user LLM calls. Optional offline ILMU API script enriches the static snapshot. |

## 🚀 Quick start

```bash
npm install
npm run dev      # → http://localhost:5173
npm run build    # production build → dist/
npm run preview  # serve the production build locally
```

The seed `public/latest.json` ships with realistic sample stories for all 6 regions, so the globe, language switcher, and drawer work immediately — even before the first live fetch.

## 🏗️ Architecture

```
┌────────────────────────────┐        ┌──────────────────────────────┐
│  GitHub Actions (2× daily) │        │  Vercel / GitHub Pages       │
│  scripts/update_news.py    │──┬──→  │  static hosting (free tier)  │
│  RSS → dedupe → ILMU API   │  │      │  React + globe.gl            │
└────────────────────────────┘  │      └──────────────┬───────────────┘
                                │                     │ fetch
                        public/latest.json               ▼
                                │           ┌──────────────────────────┐
      publisher RSS feeds ──────┤           │ Visitor's browser        │
      (Star, CNA, NHK, BBC,     │           │ • renders static snapshot │
       AP, ABC, Guardian…)      └─────────→ │ • live RSS every 15 min   │
                                            │ • zero tokens spent       │
                                            └──────────────────────────┘
```

- **Static-first**: no database, no backend, no per-user AI. The only data file is `public/latest.json`.
- **Two update paths** (both free):
  1. **Offline batch** — GitHub Actions runs `scripts/update_news.py` twice daily (6 AM & 6 PM MYT); ILMU API classifies + translates; commits the refreshed JSON, which triggers a redeploy.
  2. **Client-side live** — the browser tops up each region to 10 stories from the same publisher feeds via CORS proxies, so even a stale snapshot self-heals within minutes of a visit.
- **Global dedupe** happens in both paths: URL + normalized-title-similarity (60-char key) across *all* regions, so a Reuters story that appears in the MY and SG feeds only shows once, in whichever region claimed it first.
- **Freshness guard**: anything older than 48 h is pruned each cycle, so dead links never accumulate.

## 🗂️ Project structure

```
├── public/
│   └── latest.json          # single static snapshot (seed + batch output)
├── scripts/
│   └── update_news.py       # offline ILMU API updater (optional)
├── src/
│   ├── App.tsx              # data loading, live-update wiring, layout
│   ├── types.ts             # shared types (Story, Area, LatestData…)
│   ├── i18n.ts              # EN/BM/ZH label maps + relative time + status text
│   ├── liveUpdate.ts        # client-side RSS refresh, dedupe, freshness guard
│   └── components/
│       ├── GlobeView.tsx    # globe.gl scene + real-time sun position
│       ├── TopBar.tsx       # title, slot badge, live status, language switch
│       ├── RegionStrip.tsx  # quick-jump chip strip (flag + count)
│       └── NewsDrawer.tsx   # bottom-sheet/side drawer, filters, cards
├── .github/workflows/
│   └── update_news.yml      # 2× daily cron (6AM/6PM MYT)
├── .env.example             # ILMU_API_KEY template
└── vite.config.ts
```

## 🔌 Optional: offline ILMU API updater

The site works without any AI. To publish LLM-translated, categorized stories instead of raw RSS headlines:

```bash
pip install -r requirements.txt
cp .env.example .env          # then paste your real key into .env
python scripts/update_news.py
```

| Env var | Default | Notes |
| --- | --- | --- |
| `ILMU_API_KEY` | — | **Required** for the AI step. Without it the script still runs and writes untranslated headlines flagged `needs_translation`. |
| `ILMU_BASE_URL` | `https://api.ilmu.ai/v1` | Any OpenAI-compatible endpoint. |
| `ILMU_MODEL` | `ilmu-mini-v3.3` | Model name. |

The script: fetches region-specific feeds → drops >48 h items → dedupes across all regions *before* the AI call (so the model never sees the same wire story twice) → asks ILMU for category (`world/tech/economy/safety`) + 2-sentence summaries in natural EN/BM/ZH (Malaysian terminology like *potongan kadar*, *pencerobohan data*, *penipuan* is baked into the prompt) → validates the document → overwrites `public/latest.json`. Invalid AI output or an invented URL is rejected; failures fall back to raw headlines — the job never breaks.

## 🤖 GitHub Actions schedule

`.github/workflows/update_news.yml` runs at **6:00 AM and 6:00 PM MYT** (cron `0 22 * * *` and `0 10 * * *` UTC), plus manual `workflow_dispatch`. If `public/latest.json` changed, the bot commits and pushes, which redeploys the site. `concurrency` prevents overlapping runs.

## 🔐 Connecting to GitHub (step by step)

### 1. Initialize and commit

```bash
cd earth-news-briefing
git init
git add .
git commit -m "feat: 3D Earth news briefing — globe, trilingual UI, live updates"
```

`.env` and `node_modules/` are already excluded by `.gitignore`.

### 2. Create the repo and push

- **Option A — GitHub CLI** (easiest): `gh auth login` once, then
  ```bash
  gh repo create earth-news-briefing --public --source=. --push
  ```
- **Option B — Web**: create an empty repo at github.com/new (no README/license — we already have one), then:
  ```bash
  git branch -M main
  git remote add origin https://github.com/<your-username>/earth-news-briefing.git
  git push -u origin main
  ```

### 3. Add the ILMU API secret

Repo page → **Settings → Secrets and variables → Actions → New repository secret** → name `ILMU_API_KEY`, value = your key. (No `ILMU_BASE_URL`/`ILMU_MODEL` needed unless you changed them.)

### 4. Enable the scheduled workflow

Actions are enabled by default. Verify under **Actions → Update news briefing** — click **Run workflow** once to test it end-to-end. Scheduled crons may start up to ~15 min late on GitHub's free tier; that's normal.

### 5. Deploy to Vercel

1. Push this repo to GitHub.
2. In Vercel, **Add New → Project** and import the repo — Vite settings are auto-detected (`npm run build`, output `dist/`). No env vars required.
3. Deploy. Every future commit from the Actions bot redeploys automatically.

(Prefer GitHub Pages? `npm run build` and publish `dist/` via the Pages workflow — same zero-cost result. Add `base: '/<repo-name>/'` to `vite.config.ts` for project pages.)

## 🧠 Design notes

- **Why two update paths?** The batch job gives high-quality translated content, but Actions crons drift and can fail silently. The client-side refresh guarantees visitors see reasonably fresh headlines regardless — and costs nothing.
- **Why publisher feeds, not Google News?** Google News redirect links expire after days; publisher permalinks don't. Regional editions also return heavily overlapping wire stories, which is why global dedupe runs before anything is stored or sent to the AI.
- **Cost**: RM0/month — Vercel free tier, GitHub Actions free minutes, no runtime API calls. The only optional spend is the ILMU API (2 short calls/day, well inside free allowances).

## 🛠️ Stack

React 18 · TypeScript · Vite 5 · Tailwind CSS 3 · globe.gl (three.js) · feedparser · requests · GitHub Actions

## 📄 License

MIT — do what you like, attribution appreciated.
