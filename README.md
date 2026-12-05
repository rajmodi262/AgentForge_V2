<div align="center">

# 👻 Phantom Hunter

### Every data centre announced is a promise. This tells you which ones are real.

**An agentic intelligence engine that reads the news on 398 data-centre projects across India, Malaysia, Singapore and Indonesia, verifies every claim against its source, maps who actually has power, and then tests its own predictions against what happened, including the ones it got wrong.**

![Python](https://img.shields.io/badge/Python-3.10+-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-agents-1C3C3C?style=for-the-badge)
![React](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Three.js](https://img.shields.io/badge/Three.js-globe-000000?style=for-the-badge&logo=three.js&logoColor=white)
![Ollama](https://img.shields.io/badge/Local_LLM-qwen2.5:7b-white?style=for-the-badge)
[![CI](https://github.com/rajmodi262/phantom-hunter/actions/workflows/ci.yml/badge.svg)](https://github.com/rajmodi262/phantom-hunter/actions/workflows/ci.yml)
![Power BI](https://img.shields.io/badge/Power_BI-F2C811?style=for-the-badge&logo=powerbi&logoColor=black)

<br/>

![Time machine: the pipeline replayed from 2019 to today](docs/screenshots/time-machine.gif)

*The Time machine. Projects appear when first reported and climb the evidence ladder only when verified evidence is published. Most never leave the bottom rung.*

</div>

---

**[▶ Open the read-only demo](https://rajmodi262.github.io/phantom-hunter/)** (fixed data snapshot, no sign-in; hunts and questions need the full app)

## ⏱️ In 30 seconds

- **The problem.** Data-centre announcements in South-East Asia and India add up to far more capacity than will ever be built. Sales and investment teams waste months on projects that are only press releases.
- **What it does.** Reads the public news on every project, keeps only claims it can prove from the article, and scores how far each project really is: announced, site, approval, **power**, construction, live.
- **What it found.** 57 GW announced, about 21 GW likely. Only 12% of announced capacity has secured power.
- **The honest result.** Once construction starts the score is well calibrated. **Before construction it cannot yet tell real projects from talk**: public news does not carry that signal. Filings do, and that is the next data source.

---

## ⚡ The numbers

| | |
|---|---|
| 📰 **Articles read** | **2,678** news articles from Bing News, Google News, GDELT and Firecrawl (783 in full text) |
| 🏗️ **Projects resolved** | **398** projects (India 246 · Malaysia 103 · Indonesia 41 · Singapore 8), de-duplicated from 1,585 verified mentions |
| ⚡ **Announced → likely** | **57.1 GW announced → 21.2 GW reality-weighted (37%)**. About 36 GW is phantom risk |
| 🔌 **Secured power** | Only **12%** of announced capacity is operating or has a verified grid agreement |
| ✅ **Fact-checker** | **98.5%** of 5,301 planted errors caught, **0** false rejections in 2,392 untouched fields |
| 🎯 **Recall** | **89%** of 36 pipeline sites from four published lists found |
| 📉 **Backtest** | 419 cases replayed at four cutoffs. Calibrated once construction starts; **no predictive skill before it.** [Why that's the most useful result →](#-the-honest-part) |

**Why these numbers dropped on 3 December 2026.** They used to read 451 projects and 78.2 GW. A check of the data found duplicates counted twice, company-wide totals credited to one site, and quotes about a different project in the same article. New rules remove those, and everything above was regenerated from the same articles. A second pass on 4 December merged six more duplicates ("2nd" and "KUL2" written for the same building, and sites in Korea, Japan or Thailand filed under a South-East Asian name): 410 became 398. The screenshots below still show the older numbers and layout.

---

## 🖥️ The control room

<table>
<tr>
<td width="50%"><img src="docs/screenshots/01-overview.png" alt="Overview"/><br/><b>Overview.</b> Announced vs real, the 3D Reality Globe and who to call this month.</td>
<td width="50%"><img src="docs/screenshots/03-power.png" alt="Power"/><br/><b>Power.</b> Secured vs unsecured capacity, the six grid positions as a filter, supplier signals.</td>
</tr>
<tr>
<td><img src="docs/screenshots/05-prediction-replay.png" alt="Prediction replay"/><br/><b>Prediction replay.</b> Stand at a past cutoff, see what the score said using only the news published by then, then reveal what happened.</td>
<td><img src="docs/screenshots/06-what-if.png" alt="What-if"/><br/><b>What-if.</b> Sixteen sliders over every prior and adjustment re-score every project in the browser, with the scorer's own formula.</td>
</tr>
<tr>
<td><img src="docs/screenshots/07-calibration-lab.png" alt="Calibration lab"/><br/><b>Calibration lab.</b> Reliability diagram, the score against three simpler rules, and every claim compared with the base rate.</td>
<td><img src="docs/screenshots/08-workbench.png" alt="Workbench"/><br/><b>Workbench.</b> Paste anyone's project list: each row is matched and scored. Look-alike pairs go to a human merge queue.</td>
</tr>
<tr>
<td><img src="docs/screenshots/10-power-dossier.png" alt="Project dossier"/><br/><b>Project dossier.</b> Evidence ladder, the Investigator agent, and a power diagram: supplier → connection → campus, every fact with its quote.</td>
<td><img src="docs/screenshots/02-globe-grid.png" alt="Globe by grid position"/><br/><b>Globe by grid position.</b> Energized, agreement signed, power deal, under construction, no evidence.</td>
</tr>
</table>

<div align="center">
<img src="docs/screenshots/11-command-bar.png" width="80%" alt="Command bar"/><br/>
<b>Ctrl + K</b>: jump to any project or view, or ask the tracker a question and get a cited answer. A <b>▶ Tour</b> button walks a first-time reviewer through every view in 90 seconds.
</div>

---

## 🧠 How it works

```mermaid
flowchart LR
    A[🛰️ Scouts<br/>Bing · Google News · GDELT · Firecrawl<br/>robots.txt respected] --> B[🧾 Extractor<br/>local LLM, whole article,<br/>section by section]
    B --> C[✅ Verifier<br/>no LLM: every quote must exist,<br/>every number parse, every stage fit]
    C --> D[⛏️ Evidence + Power miners<br/>deterministic rules on sentences<br/>about the project]
    D --> E[🧩 Resolver<br/>same project, different names<br/>+ human merge decisions]
    E --> F[🧮 Scorer<br/>transparent log-odds,<br/>weakest assumption]
    F --> G[📊 Control room · Excel · Power BI · SQL]
    F --> H[🔁 Coverage agent<br/>writes the next round's searches]
    H --> A
    F --> I[🔎 Investigator<br/>chases one project's<br/>weakest assumption]
    I --> A
```

**The LLM proposes, the verifier decides.** A 7B model on a laptop extracts projects, capacities and stage events. Every claim is then checked by code: does the quote exist in the article, does it describe that stage, is it about *this* project and not another one in the same article? Unsupported claims are dropped.

**The score is a glass box.** `logit(p) = logit(prior[evidence layer]) + Σ named adjustments`. Every term is shown in the UI. The priors were stated assumptions anchored to public figures (Bernstein, Capgemini, Sightline) and were then re-fitted on back-tested outcomes, with shrinkage.

**Power is a first-class field.** A data centre is a power project with servers attached. Each project carries a dossier: grid position, supplier, kV and MVA, substation, on-site generation, renewable procurement, cooling, contractor and financier, each fact with the sentence it came from.

**Agents that decide.** The hunt is a LangGraph loop: plan → scout → extract → resolve → coverage. The coverage agent reads the gaps and writes the next round's queries. The Investigator takes one project, picks the search that would settle its weakest assumption, widens it after a miss, re-scores and stops on its own, streaming every step live.

---

## 🌊 Firehose: scanning the whole news stream

The other scouts ask a search engine. [`firehose.py`](backend/app/phantom/firehose.py) reads **every record** in GDELT's English news index and filters it, so it can catch stories no query asked for. Thirty days (3 Nov to 2 Dec 2026) on one laptop:

| Step | Records |
|---|---|
| Scanned (2,880 files, 12.1 GB zipped, 37.6 GB raw, 0 failures) | **2,844,937** |
| Name a data centre in the title or URL | 11,332 |
| After removing duplicates | 6,916 |
| Also mention India, Malaysia, Singapore or Indonesia | **688** |

It took **16 minutes** (980 seconds over two runs; the second resumed from the first) with 8 parallel downloads. Files are processed in memory and never saved, failures are retried, and a stopped run resumes.

**How good are the 688?** Mostly not project news. In a random sample of 50, **4 name a specific project** in the four countries (two are the same story), 23 are about the regional market and 23 are noise ([labels](audit/firehose_sample.csv): one AI pass over headlines, not checked by a person). These are candidate links: they are **not** in the tracked projects, and the published numbers do not use them. Stories that mention a data centre only in the body, or that are not in English, are missed.

```bash
cd backend && python -m app.phantom.firehose --start 2026-11-03 --days 30
```

---

**Reading the links (3 Dec, on a copy of the database):** `--ingest` fetched 683 pages (610 in full); 328 were relevant and gave 209 mentions from 106 articles. Projects went from 451 to 494, with 48 new ids. The new rows are **not clean** (a Michigan site placed in Delhi, a wafer factory, several duplicates), so they were not added. (The 451 is the count before the 3 December rules; it is 398 now.)

## 🤖 Ask, autopilot and debate checks

| What | Measured | Caveat |
|---|---|---|
| **Ask the Tracker** ([ask_eval.py](backend/app/phantom/ask_eval.py)) | Held-out questions: 4/20 before, **16/20** after, first look. Fresh questions: **17/20**, first look | Both scores were measured **before** the 3 December rewrite of Ask, which has no fresh score yet. One author wrote questions and code |
| **Autopilot** ([autopilot.py](backend/app/phantom/autopilot.py)) | One live session on a database copy: investigated one project, then hunted India (382 new articles) | One session shows it runs, not that it chooses well. The new evidence was not checked by a person |
| **Debates** ([debate_eval.py](backend/app/phantom/debate_eval.py)) | 12 debates, 48 points: 4 dropped by the source check, 0 for an invented figure | Checks sources and figures, not whether the argument is wise |

## 🎯 The honest part

Most trackers publish a confidence score. Very few test it. This one does, and publishes the result.

History is replayed at four cutoffs (mid-2022 to mid-2025). At each one, every project is scored using **only the news published by then**, then compared with what verified evidence shows afterwards.

| What was tested | Result |
|---|---|
| Projects already under construction when scored | ✅ **Well calibrated**: high scores come true. The score sizes the real pipeline. |
| Projects not yet under construction (the fair test: 207 cases, out of sample) | ❌ **AUC 0.56, interval 0.40–0.70: not distinguishable from a coin flip.** Brier 0.153: better than a flat 35% (0.178), slightly worse than the hindsight base rate (0.150). |
| "Phantom risk" calls before construction | 83% right, but 82% of all such projects never progressed. **No better than chance.** |
| Re-fitting the priors on outcomes | Did not help out of sample (fitted 0.153 vs stated 0.145; the stated priors rank at AUC 0.62, interval 0.50–0.74, still touching a coin flip). |

**What it means.** The news published before ground is broken does not carry the signal that separates real projects from talk. No amount of model tuning fixes that. The signal lives in **filings**: supply agreements, environmental clearances and land records. That is the next data source, and the backtest harness is ready to measure whether it works.

An earlier version reported "Brier 0.097, twice as good as the base rate". That number came from too few cases and an easy subset. As the backtest grew (233 → 333 → 426 cases) the pre-construction ranking moved 0.59 → 0.47 → 0.57, the 3 December data rules moved it to 0.49 (424 cases) and the 4 December duplicate merges to 0.56 (419 cases), every time with an interval that includes a coin flip. The noise is the finding. Full detail is in [`PHANTOM_EVAL.md`](PHANTOM_EVAL.md) §6.

---

## 📊 Analytics pack: Excel · Google Sheets · Power BI · SQL

<div align="center"><img src="analytics/powerbi/powerbi_report.png" width="85%" alt="Power BI report"/></div>

| | |
|---|---|
| 📗 [`analytics/PhantomHunter.xlsx`](analytics/PhantomHunter.xlsx) | KPIs as live formulas, filterable tables (projects, evidence, power facts, developers, who to call), SUMIFS analysis and native charts. Opens in Google Sheets too. |
| 🟨 [`analytics/powerbi/`](analytics/powerbi) | PBIP report: theme, DAX measures and the build script |
| 🗄️ [`analytics/sql/`](analytics/sql) · [`SQL_RESULTS.md`](analytics/SQL_RESULTS.md) | 11 readable queries run against the live database: window functions, partitioned shares, funnels |
| 📈 [`analytics/ANALYSIS.md`](analytics/ANALYSIS.md) | Findings, power forensics, developer track records and 6 charts, regenerated from the data |

<p align="center">
<img src="analytics/charts/06_grid_position.png" width="48%"/> <img src="analytics/charts/01_capacity_by_stage.png" width="48%"/>
</p>

---

## 🧪 Evaluation, not assertion

| Test | What it proves | Result |
|---|---|---|
| **Planted errors** | Real mentions corrupted field by field, re-verified | 98.5% caught, 0 false rejections |
| **Evidence audit** | Random verified quotes graded: right stage, right project? | 62.5% → **77.5%** on a fresh sample *(first-pass AI labels; measured before the 3 December rules and not repeated since; human relabelling pending)* |
| **Recall** | 42 sites from Wikipedia, Black Ridge, Mordor, DCK | **89%** of pipeline sites found |
| **Coverage-agent ablation** | What the agentic loop adds over fixed queries | +29 projects from 32 self-written queries |
| **Calibration backtest** | Does the score mean what it says? | See [The honest part](#-the-honest-part) |
| **Unit tests** | Verifier, resolver, power rules, scouts and robots.txt, merge queue, import, backtest maths, API client | **191 backend + 20 front-end** (no LLM, no network), run on every push |

Every number on this page is regenerated by a script: `python -m app.phantom.evaluate`, `python -m app.phantom.analysis`, `python -m app.phantom.backtest`.

---

## 🚀 Quick start

### See it in 2 minutes: no API key, no GPU

```bash
git clone https://github.com/rajmodi262/phantom-hunter.git
cd phantom-hunter/backend
python -m venv venv && venv\Scripts\activate          # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000                       # first start loads the real dataset automatically
```

```bash
cd phantom-hunter/frontend && npm install && npm run dev  # open http://localhost:5180/phantom and register
```

On first start the backend fills an empty database from `backend/seed/phantom_seed.json.gz`: 398 projects, 2,678 article records (metadata only, no article bodies), 1,585 verified mentions and 1,112 evidence quotes. Turn it off with `PHANTOM_AUTO_SEED=false`.

**Port 5180 busy?** Set `PORT=5190` before `npm run dev`, and `FRONTEND_URL=http://localhost:5190` before starting the backend so it accepts the new address.

### Collect fresh data

Install [Ollama](https://ollama.com), run `ollama pull qwen2.5:7b`, and put this in `backend/.env`:

```env
AI_PROVIDER=ollama
OLLAMA_MODEL=qwen2.5:7b
PHANTOM_EXTRACT_MODEL=qwen2.5:7b
```

Without these lines the app uses the first cloud key it finds (Groq, OpenRouter, Gemini, then Claude), or Ollama with the smaller `qwen2.5:3b`. Restart the backend, then press **Hunt** on the overview, or use **Investigate** on any project. An optional free [Firecrawl](https://firecrawl.dev) key (`FIRECRAWL_API_KEY` in `backend/.env`) lets the scouts read pages a plain fetch can't, still respecting robots.txt, with a hard credit cap per run. Phantom Hunter refuses to extract in mock mode, so demo output never becomes evidence.

| Service | URL |
|---|---|
| 🌐 App | http://localhost:5180/phantom |
| ⚡ API | http://localhost:8000 |
| 📚 API docs | http://localhost:8000/docs |

### Deploy (one container: Railway, Render or any Docker host)

The `Dockerfile` at the repo root builds the pages and serves them from the backend at one address, so the httpOnly sign-in cookie works. `railway.json` sets Railway's build and health check.

1. Create a project from this GitHub repo (Railway: New Project → Deploy from GitHub repo).
2. Set `JWT_SECRET_KEY` (any long random string; the container refuses to start without it) and an AI key: `GROQ_API_KEY` (free at [console.groq.com](https://console.groq.com)) and optionally `OPENROUTER_API_KEY` as a second provider. Without an AI key the site still starts and every page works, but Ask, hunts and the Investigator answer "no AI provider" instead of making answers up.
3. Generate a public domain. The data is SQLite at `/app/data/phantom.db`, filled from the seed when the database is empty. Mount a volume at `/app/data` so accounts and feedback survive a redeploy (the live site does); a new seed then only reaches it after that file is deleted. Or set `DATABASE_URL` to a hosted Postgres.

Hunts and the Investigator use free news sources and Groq; Firecrawl is off. On Groq's free tier an Investigator step takes about a minute (rate-limit retries). Measured locally under a 1 GB limit: about 110 MB of RAM in use after browsing every page.

---

## 🛠 Tech stack

| Layer | Tools |
|---|---|
| **Agents** | LangGraph state machines, Pydantic structured output, one setting picks the AI provider: Groq (used by the live site), OpenRouter, Gemini, Claude, or a local LLM via Ollama |
| **Data** | httpx scouts, trafilatura, Firecrawl, rapidfuzz entity resolution, an offline gazetteer |
| **Backend** | FastAPI, SQLAlchemy, SQLite / PostgreSQL, WebSockets, JWT auth, rate limiting |
| **Frontend** | React 19, TypeScript, Three.js / react-three-fiber, Vite, Vitest |
| **Analytics** | openpyxl, matplotlib, SQL, Power BI (PBIP + DAX) |
| **Quality** | pytest with a coverage gate, Vitest, CodeQL, Dependabot, GitHub Actions CI |

---

## 📂 Where things are

```
backend/app/phantom/
  sources.py     scouts: feeds, polite fetching, Firecrawl fallback
  firehose.py    streaming scan of the full GDELT news index
  extract.py     LLM extraction + deterministic evidence miner
  verify.py      the fact-checker: no LLM
  power.py       power forensics: grid position, supplier, cooling, ecosystem
  resolve.py     entity resolution + the subject check
  merge.py       human merge-review queue
  score.py       log-odds reality score, weakest assumption, who to call
  backtest.py    four-cutoff calibration backtest, re-fitting, cross-validation
  investigate.py the Investigator agent
  importer.py    score any CSV project list
  track.py       developer track records
  pipeline.py    the LangGraph hunt
frontend/src/pages/Phantom*.tsx   the control room
analytics/                        Excel, Power BI, SQL, charts
PHANTOM_HUNTER.md                 design write-up and interview Q&A
PHANTOM_EVAL.md                   every evaluation, regenerated from data
```

---

## 🤖 Where it came from

This started as **AgentForge**, a seven-agent engine that turned a startup idea into a business plan. Its own evaluation measured the seven agents against one strong prompt and found a tie. That result pushed the project towards real data, where agents can check facts a single prompt cannot. The old engine lives on in its own repository; this one is Phantom Hunter only.

---

## ⚠️ Limitations

- **The score is a measuring tool, not a forecaster.** It cannot yet predict which pre-construction projects will be built (see [The honest part](#-the-honest-part)).
- **Public news only.** It names a power supplier for just 14 of 398 projects. A filings scout is built (`targeted.py filings`) and waits on search credits.
- **Singapore and Indonesia are thin.** One free-feed hunt each: 8 and 44 projects. Singapore's figure is genuinely small (new capacity was frozen for years) and only counts projects the text itself places there, not every "Singapore-based" developer.
- **57% of projects rest on a single source.** Announced capacity is an upper bound; a few duplicates survive by design for human review.
- **The evidence audit is AI-labelled** until two people regrade it. The blind grading kit is in [`audit/human/`](audit/human).

## 🔭 Next steps

1. **Filings.** Run the filings scout (`python -m app.phantom.targeted filings`, about 300 Firecrawl credits), extract, and re-run the backtest. This is the one change that could give the pre-construction score real skill, and the harness will say honestly whether it did.
2. **Human regrade.** Two people grade `audit/human/` blind (about an hour each), then `python -m app.phantom.human_audit score` replaces the AI-labelled audit numbers.
3. **Thin regions.** More hunt rounds for Singapore and Indonesia.

---

## 📄 License

MIT. See [LICENSE](LICENSE).

<div align="center">

**Built by [Raj Modi](https://github.com/rajmodi262)**

*If this changed how you read a data-centre announcement, leave a ⭐*

</div>
