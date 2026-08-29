<h1 align="center">REHOBOAM DASHBOARD</h1>

<p align="center">
<b>A web cockpit for the octopus-armed task board — live tracking, a kanban board, and analytics over the same SQLite brain.</b>
</p>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-blue?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white">
  <img alt="Tailwind" src="https://img.shields.io/badge/Tailwind-4-38bdf8?style=flat-square&logo=tailwindcss&logoColor=black">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115%2B-009485?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="License" src="https://img.shields.io/badge/License-GPL--2.0--or--later-red?style=flat-square">
</p>

<!--
Screenshot placeholder — drop an image into assets/ and uncomment:
<p align="center"><img alt="dashboard" src="./assets/dashboard.webp"></p>
-->

The third face of the
[Rehoboam](https://github.com/CS-Astronaut/Rehoboam) suite. Where the TUI owns
the terminal and *HAL-Octopus* lives in the Plasma panel, this dashboard puts
the whole board in a browser: a live tracking cockpit, a full kanban board with
multi-select bulk operations, and an analytics page computed from every
interval ever imported. There is no second database and no sync step — both the
TUI and this dashboard talk to the same `rehoboam_db.py` and the same SQLite
file, so a task moved in the terminal is moved here on the next poll.

---

## Features

- 🟢 **Live tracking card** — active task, elapsed time (drift-corrected client
  side between 1 s polls), start/stop/switch, and a today-per-group breakdown.
- 📋 **Kanban board** — drag-and-drop between groups, inline per-group add,
  click-to-select, Ctrl/Cmd-click toggling, Shift-click ranges, and bulk
  complete / move / delete / postpone from an action bar.
- ⏳ **Postponed stack** — a virtual column fed by the dead-man switch and
  manual postpones, ordered newest-first by actual postpone time (immune to
  later task edits). Dropping a card back onto any group rescues it.
- 🛡️ **Safe bulk delete** — the API refuses (409) to delete a task that is
  currently tracking, so live intervals never lose their attribution.
- 🗓️ **Heatmap** — GitHub-style contribution grid of the last 7 local days
  (24 hour cells per day) plus a rolling 180-day history chart.
- 🕐 **Day timeline** — everything that happened on one local calendar day,
  including unmatched intervals and completed tasks.
- 📊 **Analytics page** — KPI strip (totals, daily average, active days,
  sessions, streak), hour-of-day and day-of-week profiles, punch card, task
  leaderboard, group balance vs. previous window, momentum, cumulative stack,
  and auto-generated narrative highlights (unmatched share, quiet days,
  neglected groups, spike days).

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Recharts |
| Backend | FastAPI + uvicorn, Python 3.10+ |
| Data | [Rehoboam](https://github.com/CS-Astronaut/Rehoboam) `rehoboam_db.py` + SQLite |
| Live state | Exporter snapshot (`~/.cache/rehoboam_widget.json`) with `timew export :day` fallback |
| Tracking | [TimeWarrior](https://timewarrior.net/) via the Rehoboam exporter |


## Architecture

```mermaid
flowchart LR
    DB[("SQLite\nrehoboam.db")]
    API["FastAPI\nserver/main.py :8321"]
    RDB["rehoboam_db.py"]
    EXP["rehoboam_exporter.py"]
    JSON["rehoboam_widget.json\natomic snapshot"]
    TW["TimeWarrior"]
    UI["React dashboard\nVite / :5173"]

    UI <-->|"/api · 1 s / 20 s / 60 s polls"| API
    API --> RDB
    RDB <--> DB
    EXP <--> DB
    TW --> EXP
    EXP -->|"atomic write"| JSON
    API -->|"read · fallback"| JSON
```

- The frontend polls `/api/live` every second, `/api/board` every 20 s, and
  `/api/history` every 60 s — all reads are cheap SQL over the shared DB.
- Every board mutation goes through the **same `rehoboam_db.py` helpers the
  TUI uses**, then pushes an instant widget snapshot refresh so *HAL-Octopus*
  stays in lockstep.
- The exporter keeps importing finished TimeWarrior intervals into
  `time_entries` (~30 s cadence); the dashboard renders whatever is imported.
- In dev, Vite proxies `/api` to `127.0.0.1:8321`; the frontend never needs
  CORS.

## Quick start

### Requirements

- [Rehoboam](https://github.com/CS-Astronaut/Rehoboam) installed (the dashboard
  imports `rehoboam_db.py` from it and reads its config)
- Node 20+ and npm
- Python 3.10+ with a virtualenv
- TimeWarrior for live tracking data (read-only reports work without it)

### Run

```bash
git clone git@github.com:CS-Astronaut/Rehoboam-Dashboard.git
cd Rehoboam-Dashboard

# backend
python3 -m venv .venv
.venv/bin/pip install -r server/requirements.txt

# frontend
npm install --prefix web

# both (FastAPI :8321 + Vite :5173), Ctrl-C to stop
./dev.sh
```

Open **http://localhost:5173**. The backend finds your Rehoboam checkout
automatically (`../rehoboam`, `./rehoboam`, or the installer layout); set
`REHOBOAM_SRC=/path/to/Rehoboam` if it lives somewhere else.

### Production build

```bash
npm run build        # tsc -b && vite build → web/dist/
.venv/bin/uvicorn main:app --port 8321 --app-dir server
```

Serve `web/dist/` with any static file server (or a reverse proxy) that
forwards `/api` to port 8321 — the frontend uses relative paths exclusively.

## API surface

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/live` | GET | Active task, elapsed seconds, today's per-group totals (1 s poll) |
| `/api/board` | GET | Groups + all tasks with tracked totals and postpone timestamps (20 s poll) |
| `/api/history?days=` | GET | Per-day totals for the history chart / heatmap (≤ 365) |
| `/api/day?date=` | GET | One local calendar day: tracked intervals, completed tasks |
| `/api/analytics?days=` | GET | KPIs, profiles, punch card, leaderboard, balance, highlights (≤ 365) |
| `/api/summary?from=&to=` | GET | Per-task totals for a date range |
| `/api/tasks` | POST | Create `{group_name, description}` |
| `/api/tasks/move` | POST | Batch move `{ids, group_name}` — dropping postponed tasks rescues them |
| `/api/tasks/done` · `/delete` · `/postpone` · `/unpostpone` | POST | Batch `{ids}` mutations |

Interactive docs at **`/api/docs`** (Swagger UI) when the backend is running.

## Repository layout

```
Rehoboam-Dashboard/
├── dev.sh                    # uvicorn + vite dev servers, one command
├── package.json              # root scripts (dev / build / api / web)
├── server/
│   ├── main.py               # FastAPI app: reads, mutations, analytics
│   └── requirements.txt
└── web/
    ├── vite.config.ts        # /api proxy → 127.0.0.1:8321
    └── src/
        ├── App.tsx           # tabs + polling cadences
        ├── api.ts            # typed fetch layer (relative paths only)
        ├── types.ts
        ├── components/
        │   ├── BoardView.tsx     # kanban: dnd, multi-select, postponed stack
        │   ├── TrackingCard.tsx  # live tracking cockpit
        │   ├── TodayPanel.tsx    # today per-group breakdown
        │   ├── Heatmap.tsx       # GitHub-style 7-day grid
        │   ├── HistoryChart.tsx  # 180-day totals
        │   ├── DayTimeline.tsx   # single-day detail
        │   └── analytics/        # KPI strip, punch card, leaderboard, …
        ├── pages/Analytics.tsx
        └── hooks/            # usePolling, useVisibleGroups
```

## Contributing

The backend deliberately has no ORM and no new storage: all board operations
reuse `rehoboam_db.py` from the main Rehoboam repo, so behavior stays identical
across TUI, widget, and dashboard. Keep it that way — dashboard-specific state
(like postpone timestamps) belongs in sidecar files, not in the shared schema.
Frontend: `npm run lint` (oxlint) and `npm run typecheck` should pass before
committing.

## License

GPL-2.0-or-later — same as the
[Rehoboam](https://github.com/CS-Astronaut/Rehoboam) suite it belongs to.
