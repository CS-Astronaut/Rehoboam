<h1 align="center">Rehoboam Architecture</h1>

<p align="center">
  <b>Single-service architecture backing the Qt/Web dashboard, KDE Plasma 6 widget, and bash TUI.</b>
</p>

<p align="center">
  <img alt="Python 3.11+" src="https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="SQLite WAL v3" src="https://img.shields.io/badge/SQLite-WAL%20v3-003B57?style=flat-square&logo=sqlite&logoColor=white">
  <img alt="Plasma 6" src="https://img.shields.io/badge/Plasma-6-1D99F3?style=flat-square&logo=kde&logoColor=white">
  <img alt="Bash 5+" src="https://img.shields.io/badge/Bash-5%2B-4EAA25?style=flat-square&logo=gnubash&logoColor=white">
</p>

<p align="center">
  <img alt="Rehoboam" src="../cli/assets/REHOBOAM.webp" />
</p>

---

## System Topology

```mermaid
flowchart LR
    TW["Timewarrior (optional)"] -->|"1 Hz poll / import"| EXP["rehoboam_exporter.py"]
    EXP <--> DB[("rehoboam.db\n(SQLite v3)")]
    EXP -->|"in-memory snapshot"| SNAP["LAST_SNAPSHOT"]
    API["FastAPI (rehoboam_api.py)\n127.0.0.1:8321"] --> SNAP
    API <--> DB
    API <--> HDB[("habits.db")]
    API -->|"serves static SPA + JSON"| WEB["Web UI / QtWebEngine Window"]
    API -->|"HTTP /api/widget/*"| WID["HAL-Octopus Widget\n(QML / Plasma 6)"]
    TUI["Terminal UI\nrehoboam · kanban · timew-ui"] <--> DB
```

1. **Single ownership:** `rehoboam_app.py` binds `127.0.0.1:8321`, starts `uvicorn` with `rehoboam_api.app`, and launches `rehoboam_exporter.run_loop` on a background thread (unless `--no-exporter` is passed).
2. **In-process live snapshot:** `rehoboam_exporter` holds a file lock (`rehoboam_widget.lock` under `XDG_CACHE_HOME`) and writes the live widget/tracking payload into `LAST_SNAPSHOT` once per second — eliminating stale JSON handoff files.
3. **Timewarrior fallback:** When `LAST_SNAPSHOT` is absent or older than `SNAPSHOT_MAX_AGE * 2` (`10s`, e.g. under `--no-exporter`), `/api/live` falls back cleanly to running `timew export :day`.
4. **Offline TUI:** The bash + `gum` TUI (`cli/*.sh`) calls `rehoboam_db.py` / `rehoboam_config.py` directly so board and report commands still function when the daemon is stopped.

---

## Core Modules

| Component | File | Responsibility |
|---|---|---|
| Launcher & port guard | `rehoboam_app.py` | Mode dispatch (`--serve`, `--window`, `--tray`, `--no-exporter`), attaches `--window` to an existing daemon on port `8321` |
| Desktop shell | `rehoboam/rehoboam_window.py` | `QWebEngineView` window + `QSystemTrayIcon`, Wayland app id (`rehoboam`), minimize-to-tray behavior, browser fallback when Qt is unavailable |
| HTTP API | `rehoboam/rehoboam_api.py` | REST endpoints for board, live tracking, calendar, habits, day/history reports, widget state/actions, and serves `rehoboam/static/` |
| Storage engine | `rehoboam/rehoboam_db.py` | WAL SQLite connections, `user_version` migrations (`v1`→`v4`), task/group CRUD, dead-man baseline math, Timewarrior interval import |
| 1 Hz exporter | `rehoboam/rehoboam_exporter.py` | Single-instance `flock`, live elapsed calculations, dead-man switch evaluation, periodic interval sync every `30` ticks (`IMPORT_EVERY_TICKS`) |
| Config & CLI bridge | `rehoboam/rehoboam_config.py` | Atomic `KEY=VALUE` rewrites for `~/.config/rehoboam/config` and CLI verbs |

---

## Databases

### `rehoboam.db` (`PRAGMA user_version = 4`)

- **`groups`**: `(id, name UNIQUE COLLATE NOCASE, position, is_board_hidden)`
- **`tasks`**: `(id, group_id FK→groups ON DELETE CASCADE, description, is_done, is_postponed, position, created_at, updated_at)`
- **`time_entries`**: `(id, task_id FK→tasks ON DELETE SET NULL, start UNIQUE, end, duration_seconds)` — strict UTC timestamps deduplicated by `start` to avoid midnight split double-counts.
- **`calendar_document`**: `(id CHECK(id=1), payload JSON, updated_at)` — blocks, saved schemas, countdown timers, and daily quote cache.
- **`task_postpone_ts`**: `(task_id PK, postponed_at)` — preserves original postpone stack timestamps across subsequent edits.

### `habits.db`

Managed directly in `rehoboam_api.py` (`XDG_CONFIG_HOME/rehoboam/habits.db`):

- **`habits`**: `(id PK, name, type ['boolean'|'quantity'], unit, target, color, created_at, plant_species)`
- **`habit_completions`**: `(habit_id, date, value, PRIMARY KEY(habit_id, date))` — values `<= 0` or `null` delete the completion row.

---

## Dead-Man Switch & Timewarrior Attribution

- **Activity baseline:** `get_task_activity()` picks the latest UTC timestamp among a task's `created_at`, `updated_at`, and latest finished `time_entries.end`.
- **Auto-postpone:** When `POSTPONE_HOURS > 0` and idle elapsed time exceeds the threshold (excluding the currently tracked task), the exporter sets `is_postponed = 1` without changing `group_id` and records the timestamp in `task_postpone_ts`. Moving, editing, unpostponing, or tracking a task refreshes `updated_at`.
- **Attribution:** `timew start <group>` + `timew annotate @1 <description>` tags intervals with the group and annotates the task title. On import, exact annotation matches win first, followed by fuzzy matching scoped to intervals whose `timew` tag matches the task's group. Unmatched intervals remain visible with `task_id = NULL`.

---

## KDE Plasma Widget (`HAL-Octopus`)

Location: `plasma/hal-octopus/` (`v1.5`, GPL-2.0-or-later).

- Polls `GET /api/widget/state` (timer configurable `>= 1s`) and fetches `/api/widget/list` on demand for task pickers and config pages (`configGeneral.qml`, `configKanban.qml`, `configTimew.qml`).
- Mutations dispatch HTTP `POST` / `DELETE` requests to `/api/widget/tasks/*`, `/api/widget/timew/*`, and `/api/widget/config` via Plasma's executable data source (`curl`).
- Eye state: idle when no session is active; locks pupil onto active task node and lights lifeline/progress indicators while tracking; marks `OFFLINE` after consecutive failed polls.

---

## Operational Notes

- **Security boundary:** The API binds `127.0.0.1` only (`host="127.0.0.1"`) with no CORS or authentication. Exposing it off localhost requires adding auth.
- **`--no-exporter` snapshot lag:** Calling `/api/widget/timew/stop` or `/api/widget/tasks/{id}/done` updates `LAST_SNAPSHOT` synchronously (valid for `10s`), whereas `/api/widget/timew/start` and `/switch` rely on the 1 Hz exporter refresh or snapshot TTL expiry under `--no-exporter`.
- **Installer & Dev loop:** `install.sh` deploys under `~/.local/share/rehoboam`, symlinks `kanban` and `timew-ui`, writes `rehoboam-app`, registers `rehoboam.service`, and configures desktop/autostart entries while backing up DBs via `sqlite3 .backup` to `~/.local/share/rehoboam-backups/`. `dev.sh` iterates cleanly against the working tree (`--no-build`, `--window`, `--serve`, `--stop`).
