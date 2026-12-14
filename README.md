# Rehoboam

A personal time and task system. One database, one service, four ways to use it:
a desktop window, a web UI, a KDE Plasma panel widget, and a terminal UI.

Built around [Timewarrior](https://timewarrior.net/), so your tracked time stays
in a format other tools can read. Timewarrior is optional — without it everything
except live tracking still works.

![Rehoboam](cli/assets/showcase.gif)

---

## The short version

Most personal trackers end up as a database with three half-synced frontends.
Rehoboam is the opposite: **one process owns the data**. It is the only thing
that talks to Timewarrior, the only thing that writes the database, and
everything else — the window, the browser, the panel widget, the TUI — is a
client of it. That is why they can never disagree about what you are working on.

    ┌──────────────────────────────────────────────────────┐
    │  rehoboam.service        (systemd --user, always up) │
    │                                                      │
    │  FastAPI  ──  SQLite  ──  exporter (1 Hz)  ── timew  │
    └───────┬──────────────┬───────────────┬───────────────┘
            │ HTTP         │ HTTP          │ HTTP
       web UI / window   Plasma widget    TUI (direct DB)

---

## Install

Requirements: **Python 3.11+**, **Node 20+ / npm** (to build the web UI),
`curl`.

Optional but recommended: `timew` for live tracking, `gum` for the TUI menus,
KDE Plasma 6 for the panel widget, `sqlite3` (used for safe database backups).

```bash
git clone <your-fork> rehoboam
cd rehoboam
./install.sh
```

The installer backs up any existing database, builds the web UI into
`rehoboam/static/`, copies the tree to `~/.local/share/rehoboam`, creates a
virtualenv there, installs the Plasma widget, writes and starts
`rehoboam.service`, adds the desktop and login-autostart entries, then verifies
the service answers and that your row counts survived.

Flags:

    --prefix DIR        install somewhere else
    --no-plasmoid       skip the Plasma widget
    --no-autostart      don't enable the systemd unit or tray autostart
    --no-build          reuse an existing rehoboam/static build
    --no-window         skip the ~250 MB Qt wheels for --window
    --no-restart        don't restart plasmashell afterwards
    --uninstall         remove it
    --purge             with --uninstall: also delete your data

---

## Run

    rehoboam-app --window     native window (also created by the desktop entry)
    rehoboam-app --tray       same, but starts hidden in the system tray
    rehoboam-app --serve      headless API (this is what systemd runs)
    rehoboam                  terminal UI
    kanban                    board, directly
    timew-ui                  tracking, directly
    http://127.0.0.1:8321     the web UI

`--window` and `--tray` attach to a running service instead of starting a second
one, so the launcher works whether or not systemd got there first. Closing the
window hides it — Quit lives in the tray menu.

### What starts at login

    rehoboam.service                          API + exporter + web UI
    ~/.config/autostart/rehoboam-tray.desktop tray icon, no window

That is the whole list. Check it any time:

```bash
systemctl --user list-unit-files --state=enabled | grep rehoboam
systemctl --user status rehoboam
```

---

## The four surfaces

### Web UI / desktop window

Three tabs, persisted across restarts:

- **Calendar** — time blocks on a day or week, reusable schemas (repeatable day
  templates), countdown timers, an optional daily quote.
- **Overview** — the board: groups, open tasks, today's tracked time, a day
  timeline, a 30-day heatmap and a history chart.
- **Habits** — boolean and numeric habits with streaks, a 7-day sparkline, and a
  pixel-art garden that grows with your completions.

### Plasma widget (HAL-Octopus)

Lives in your panel. The eye shows one node per open task, sized by importance,
with a pupil that follows the task you are tracking. Hover a node to start,
switch, edit or finish it; right-click for the full menu.

Configured in *Configure → Service URL* (default `http://127.0.0.1:8321`),
polling interval, hover delay, accent colour, dead-man postpone hours, hidden
groups, and Timewarrior's `maxtracking`.

### Terminal UI

```bash
rehoboam        # menu: Board / TimeW
kanban          # board directly
timew-ui        # tracking directly
```

The TUI talks to the database directly rather than over HTTP, so it works even
if the service is stopped. It includes the **Postponed Shelf** — the only
interface that currently shows shelved tasks (see *Limits*).

---

## How it works

| Piece | File | Responsibility |
|---|---|---|
| Entry point | `rehoboam_app.py` | modes, port arbitration, uvicorn + exporter thread + window |
| Data layer | `rehoboam/rehoboam_db.py` | schema, migrations, every Timewarrior read |
| HTTP API | `rehoboam/rehoboam_api.py` | REST, widget endpoints, serves the SPA |
| Live loop | `rehoboam/rehoboam_exporter.py` | 1 Hz state, dead-man switch, interval import |
| Settings | `rehoboam/rehoboam_config.py` | config/board verbs, plus a debugging CLI |
| Window | `rehoboam/rehoboam_window.py` | Qt window, system tray, Wayland app id |
| Web UI | `rehoboam/web/` | React 19 + Vite 8 + Tailwind 4 |
| Widget | `plasma/hal-octopus/` | QML; talks to the API with `curl` |
| TUI | `cli/` | bash + gum |

Three things worth knowing:

**Live state never touches a file.** The exporter publishes into
`rehoboam_exporter.LAST_SNAPSHOT` in its own process and `/api/widget/state`
reads it directly. Earlier versions wrote a 1 Hz JSON snapshot to `~/.cache` for
another process to poll — exactly the kind of hand-off that goes stale, and it
caused a widget that silently showed minutes-old data.

**The exporter holds an flock.** Two exporters can never run at once, even if
someone starts a second process by hand.

**Timewarrior is optional.** Without `timew` the board, calendar, habits and TUI
all work; only live tracking is unavailable, and the exporter reports that
instead of crashing.

---

## Your data

    ~/.config/rehoboam/rehoboam.db    tasks, groups, tracked time, calendar,
                                      postpone order, the daily quote
    ~/.config/rehoboam/habits.db      habits and completions
    ~/.config/rehoboam/config         settings, shell KEY=VALUE

All paths respect `XDG_CONFIG_HOME` / `XDG_CACHE_HOME`, so a second instance or a
test run can be redirected without touching `$HOME`.

**Backups.** Every install writes a timestamped copy of `rehoboam.db` and
`habits.db` to `~/.local/share/rehoboam-backups/<timestamp>/`, using
`sqlite3 .backup` so a live writer cannot corrupt the copy. Those backups are
**not** removed by `--uninstall --purge`.

**Nothing that matters lives in the cache directory.** The calendar and the
postpone order used to be JSON sidecars under `~/.cache`, which meant any
`rm -rf ~/.cache` silently deleted them. They moved into `rehoboam.db` (schema
v3); existing sidecar files are imported once on first start and renamed
`*.imported`.

**Schema migrations** are versioned with `PRAGMA user_version` and run
automatically. v3 is additive, so an older build can still open a migrated
database.

---

## Configuration

Settings are `KEY=VALUE` lines in `~/.config/rehoboam/config`:

| Key | Meaning |
|---|---|
| `POSTPONE_HOURS` | idle hours before the dead-man switch shelves a task (0 = off) |
| `LIFELINE_MINUTES` | countdown granularity on the widget nodules |
| `HIDDEN_GROUPS` | comma-separated groups the widget ignores |
| `REHOBOAM_QUOTE_URL` | opt-in daily quote source; **empty by default**, no outbound request |
| `REHOBOAM_PORT` | service port (default 8321) |
| `REHOBOAM_DB_PATH` | database location (default `$XDG_CONFIG_HOME/rehoboam/rehoboam.db`) |

The widget's own settings live in the Plasma configuration dialog.

---

## HTTP API

Everything the UI and the widget do is available over HTTP on `127.0.0.1:8321`.
Interactive docs: `http://127.0.0.1:8321/api/docs`.

    GET    /api/board              groups + open tasks
    GET    /api/live               current tracking state
    GET    /api/day?date=YYYY-MM-DD
    GET    /api/history?days=N
    GET    /api/summary?from=&to=
    GET    /api/habits             + POST, DELETE, completions
    GET    /api/calendar           blocks, schemas, timers, quote
    GET    /api/widget/state       what the plasmoid renders
    GET    /api/widget/list        groups + tasks for the plasmoid popup
    POST   /api/widget/tasks       + /{id}/done|postpone|unpostpone|group|title
    POST   /api/widget/timew/{start,switch,stop,config}
    POST   /api/widget/config

The service binds `127.0.0.1` only. There is no LAN exposure and no CORS.

---

## Development

```bash
uv venv .venv && uv pip install --python .venv/bin/python \
    "fastapi>=0.115" "uvicorn[standard]>=0.30" pydantic pytest httpx

.venv/bin/python -m pytest -q          # 23 tests
npm --prefix rehoboam/web run build    # rebuild the web UI
npm --prefix rehoboam/web run dev      # HMR (expects the API on 8321)
qmllint plasma/hal-octopus/contents/ui/*.qml
```

### The dev loop

```bash
./dev.sh              # rebuild the web UI, restart the server, relaunch the app
./dev.sh --no-build   # backend-only change: skip the vite build
./dev.sh --stop       # stop dev mode, hand the port back to systemd
```

`dev.sh` runs the repo code directly instead of the installed copy: it pauses
`rehoboam.service`, frees port 8321, rebuilds `rehoboam/static`, copies the QML
to the installed plasmoid, starts the server from the working tree and
relaunches the app window. Then it health-checks the API and the served SPA.

It never restarts plasmashell. The plasmoid's files are updated on disk, so QML
edits appear when you toggle the widget in the panel; everything else — all the
data the widget displays — updates with no reload at all, because the widget is
just an HTTP client of whichever server owns 8321.

Point the app at a scratch database to experiment safely:

```bash
REHOBOAM_DB_PATH=/tmp/scratch.db .venv/bin/python rehoboam_app.py \
    --serve --no-exporter --port 9000
```

Tests never touch your real data: each points `REHOBOAM_DB_PATH` at a temp file
and disables snapshot writes.

Layout:

    rehoboam_app.py          entry point
    rehoboam/                python modules (flat, colocated)
      web/                   React + Vite source
      static/                build output (gitignored)
    plasma/hal-octopus/      the Plasma widget
    cli/                     bash TUI + assets
    docs/                    ARCHITECTURE, WEB, DB_AUDIT
    tests/                   pytest
    install.sh               installer / uninstaller / backup + migration checks

---

## Troubleshooting

**Port 8321 already in use.** Something else holds it. The service refuses to
start a second server rather than sharing the database:

```bash
ss -tlnp | grep 8321
systemctl --user status rehoboam
```

If an old development server is the culprit, stop it. The installer deletes the
legacy `rehoboam-front` and `rehoboam-exporter` units precisely so it cannot come
back at login and steal the port.

**Widget says OFFLINE.** It reports two failed polls in a row. Check the service,
then the widget's *Service URL*:

```bash
curl -fsS http://127.0.0.1:8321/api/widget/state | head -c 200
```

**Window shows a generic Wayland icon.** The window identifies itself as app id
`rehoboam`; KDE resolves the icon from `rehoboam.desktop`. Re-run the installer
so the desktop entry and the hicolor icon are in place.

**No window at all.** The Qt backend may be missing:

```bash
~/.local/share/rehoboam/.venv/bin/python -c "import qtpy; print(qtpy.API_NAME)"
```

`rehoboam-app --window` falls back to your browser rather than failing.

---

## Limits

Known and deliberate, roughly in priority order:

- **Shelved tasks are TUI-only.** `/api/board` carries open tasks; the tasks the
  dead-man switch postponed are reachable from the Postponed Shelf in the
  terminal, but not from the web UI or the widget.
- **The exporter polls at 1 Hz**, one `timew` subprocess per tick while tracking.
  The honest fix is to let the client interpolate elapsed time from a start
  timestamp and poll only on state change.
- **Single user, localhost only.** No authentication because there is no remote
  surface. Adding `--host` would require adding auth in the same commit.
- **The widget requires the service.** By design: it is a client, so when the
  service is down it shows offline instead of reading a stale file.

---

## License

Not chosen yet. Pick one before publishing — MIT or GPL-3.0 both fit a project
that links against Timewarrior.
