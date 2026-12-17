<h1 align="center">Rehoboam</h1>

<p align="center">
  <b>A single-host personal time, task, calendar, and habit system built around SQLite and Timewarrior.</b>
</p>

<p align="center">
  <img alt="Python 3.11+" src="https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-WAL%20v3-003B57?style=flat-square&logo=sqlite&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=11131d">
  <img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript-7-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Tailwind CSS 4" src="https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white">
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white">
  <img alt="QtWebEngine" src="https://img.shields.io/badge/Qt-WebEngine-41CD52?style=flat-square&logo=qt&logoColor=white">
  <img alt="KDE Plasma 6" src="https://img.shields.io/badge/Plasma-6-1D99F3?style=flat-square&logo=kde&logoColor=white">
  <img alt="Timewarrior" src="https://img.shields.io/badge/Timewarrior-Optional-e0af68?style=flat-square">
  <img alt="License: GPL-3.0-or-later" src="https://img.shields.io/badge/License-GPL--3.0--or--later-f7768e?style=flat-square">
</p>

<p align="center">
  <img alt="Rehoboam Showcase" src="cli/assets/showcase.gif" />
</p>

---

## Architecture

```text
                ┌────────────────────────────────────────────────────┐
                │  rehoboam.service (FastAPI · SQLite · 1 Hz export) │
                └──────────┬──────────────┬───────────────┬──────────┘
                           │ HTTP         │ HTTP          │ direct SQLite
                     Web UI / Window   Plasma Widget    Terminal UI
                    (127.0.0.1:8321)   (HAL-Octopus)   (rehoboam cli)
```

One Python process (`rehoboam_app.py`) owns database writes and the 1 Hz Timewarrior poller. Every GUI surface talks to it over localhost HTTP (`127.0.0.1:8321`), while the bash TUI calls SQLite directly when offline or headless. [Timewarrior](https://timewarrior.net/) is optional — boards, habits, and calendar blocks all work without it.

---

## Surfaces

### Web UI & Desktop Window
Open `http://127.0.0.1:8321` in a browser or launch `rehoboam-app --window`:

- **Calendar** — Day and week time blocking (`sat`–`fri` dual Gregorian + Jalali headers), arrow-key week navigation, drag create/move/resize, reusable week schemas, countdown rings, and an optional daily quote.
- **Overview** — Above-the-fold Kanban board (hover `▶`/`✓` tracking actions, multi-select, drag-to-move, collapsible/searchable `postponed` & `done` stacks), live tracking controls, `Today by group` donut + top tasks, rounded-bar daily chart, 18-week activity heatmap, and per-day timeline breakdown.
- **Habits** — Minimal habit tracker anchored by a 7-day `sat`–`fri` dual-calendar Rhythm Ribbon for one-click backfilling and arrow-key week navigation, tactile boolean/numeric check-in cards, interactive monthly grids, and streak stats.

### KDE Plasma Widget (`HAL-Octopus`)
Panel applet (`plasma/hal-octopus/`, `v1.5`) rendering open tasks around a live eye indicator wired to `/api/widget/*` over HTTP, with click/hover tracking controls and KCM settings.

### Terminal UI
Bash + `gum` commands reading SQLite directly:

```bash
rehoboam        # interactive menu (Board / TimeW)
kanban          # kanban board & postponed shelf
timew-ui        # time tracking & CLI reports
```

---

## Install & Run

**Requirements:** Python `3.11+`, Node `20+`, `curl`. Optional: `timew`, `gum`, `sqlite3`, KDE Plasma 6.

```bash
git clone <your-fork> rehoboam
cd rehoboam
./install.sh
```

`install.sh` backs up existing databases, builds `rehoboam/web` into `rehoboam/static/`, sets up `~/.local/share/rehoboam/.venv` (with QtWebEngine unless disabled), deploys the Plasma applet, and enables `rehoboam.service` + autostart entries.

| Useful `install.sh` flags | Effect |
|---|---|
| `--prefix DIR` | Install into a custom directory instead of `~/.local/share/rehoboam` |
| `--no-window` | Skip QtWebEngine desktop window dependencies (`--window` falls back to browser) |
| `--no-plasmoid` / `--no-autostart` | Skip Plasma widget install or systemd service / autostart setup |
| `--no-build` | Reuse an existing `rehoboam/static/` build |
| `--uninstall [--purge]` | Remove installed files (`--purge` also deletes config and databases) |

### Launching manually

```bash
rehoboam-app --window   # native desktop window (attaches to running service if up)
rehoboam-app --tray     # start minimized in system tray
rehoboam-app --serve    # headless HTTP API + web UI + 1 Hz exporter
```

---

## Configuration & Data

| Path | Contents |
|---|---|
| `~/.config/rehoboam/rehoboam.db` | Tasks, groups, `time_entries`, calendar document, postpone timestamps (schema `v4`) |
| `~/.config/rehoboam/habits.db` | Habits and daily completions |
| `~/.config/rehoboam/config` | `KEY=VALUE` settings (`POSTPONE_HOURS`, `LIFELINE_MINUTES`, `HIDDEN_GROUPS`, `REHOBOAM_QUOTE_URL`, `REHOBOAM_PORT`, `REHOBOAM_DB_PATH`) |

Respects `XDG_CONFIG_HOME` and `XDG_CACHE_HOME`. Interactive API docs are served at `http://127.0.0.1:8321/api/docs` when running (`/api/board`, `/api/live`, `/api/day`, `/api/history`, `/api/summary`, `/api/habits`, `/api/calendar`, `/api/widget/*`).

---

## Development

```bash
# Python setup (for tests / local runs)
uv venv .venv && uv pip install --python .venv/bin/python \
    "fastapi>=0.115" "uvicorn[standard]>=0.30" "pydantic>=2.0" "pytest>=8.0" "httpx>=0.27"

# Verification
.venv/bin/python -m pytest -q          # backend suite (23 tests)
npm --prefix rehoboam/web run build    # build React UI -> rehoboam/static/
npm --prefix rehoboam/web run lint     # run oxlint
npm --prefix rehoboam/web run dev      # Vite HMR (proxies /api -> :8321)
```

Use `./dev.sh` to run directly from the working tree against live edits (`./dev.sh --no-build`, `--window`, `--serve`, `--stop`), or isolate tests with a temporary DB:

```bash
REHOBOAM_DB_PATH=/tmp/scratch.db .venv/bin/python rehoboam_app.py --serve --no-exporter --port 9000
```

### Repository Layout

```text
rehoboam_app.py        Single entrypoint (window, tray, headless server)
rehoboam/              FastAPI server, SQLite layer, exporter thread, Qt window
rehoboam/web/          React 19 + TypeScript 7 + Vite 8 + Tailwind CSS 4 source
rehoboam/static/       Built SPA output (gitignored)
plasma/hal-octopus/    KDE Plasma 6 QML panel widget
cli/                   Terminal UI scripts (rehoboam, kanban, timew-ui) & assets
docs/                  Architecture, Web UI, and DB audit notes
tests/                 Backend pytest suite
```

Deep dives: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/WEB.md](docs/WEB.md) · [docs/DB_AUDIT.md](docs/DB_AUDIT.md)

---

## License

Licensed under the **GNU General Public License v3.0 or later** ([GPL-3.0-or-later](LICENSE)), compatible with the Qt/PyQt6 desktop shell and the `GPL-2.0-or-later` Plasma widget (`plasma/hal-octopus`).
