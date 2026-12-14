# Rehoboam

Personal time and task management. One app, three faces:

- **Desktop app** — the full UI in its own window (pywebview), or in a browser at
  `http://127.0.0.1:8321`
- **Plasma widget** — HAL-Octopus in your panel, live tracking at a glance
- **TUI** — `rehoboam` in any terminal

One process serves all of them. That process owns TimeWarrior, the SQLite
database and every write, so the widget, the web UI and the TUI can never
disagree about your data.

## Install

    ./install.sh

Requirements: Python 3.11+, Node 20+ and npm (to build the web UI), curl.
Optional: `timew` (live tracking), `gum` (TUI menus), KDE Plasma 6 (widget).

    ./install.sh --prefix DIR      install elsewhere
    ./install.sh --no-plasmoid     skip the widget
    ./install.sh --no-build        reuse an existing web build
    ./install.sh --uninstall       remove it (--purge also deletes your data)

The installer backs up your existing database first and compares row counts
afterwards — see **Your data** below.

## Run

    rehoboam-app --window     desktop window
    rehoboam-app --tray       same, but starts hidden in the system tray
    rehoboam-app --serve      headless service (this is what systemd runs)
    rehoboam                  terminal UI
    http://127.0.0.1:8321     the app in a browser

`--window` and `--tray` attach to an already-running service instead of starting
a second one, so the desktop launcher works whether or not systemd got there
first. Closing the window hides it; Quit lives in the tray menu. The installer
adds a login autostart entry that runs `--tray`, so the icon is in your panel
from login without a window stealing focus.

## What runs at startup

Exactly two things, and the installer owns both:

    rehoboam.service            systemd --user, enabled
                                runs rehoboam-app --serve: API + exporter + web UI
    ~/.config/autostart/rehoboam-tray.desktop
                                runs rehoboam-app --tray: tray icon only, no window

The Plasma widget is a client, not a process — it polls the service at 1 Hz.

The old design needed three units (`rehoboam-front` for the dev server,
`rehoboam-exporter` for the daemon) plus a shell-scripted widget helper. The
installer now disables and deletes both legacy units, because a leftover
`rehoboam-front` comes back at login and fights this service for port 8321.

Verify at any time:

    systemctl --user list-unit-files --state=enabled | grep rehoboam
    systemctl --user status rehoboam

## Your data

Everything lives in SQLite, in your config directory:

    ~/.config/rehoboam/rehoboam.db     tasks, groups, tracked time, calendar,
                                       overdue-ordering, the daily quote
    ~/.config/rehoboam/habits.db       habits and completions
    ~/.config/rehoboam/config          settings (shell KEY=VALUE)

Backups are written to `~/.local/share/rehoboam-backups/<timestamp>/` on every
install, and are **not** removed by `--uninstall --purge`.

Nothing that matters is stored under `~/.cache`. That used to be true — the
calendar and the postpone order were JSON sidecars in the cache directory, so
any `rm -rf ~/.cache` silently deleted them. They moved into `rehoboam.db`
(schema v3) and existing sidecar files are imported automatically, once, on
first start, then renamed to `*.imported`.

## Layout

    rehoboam_app.py        entry point: uvicorn + exporter thread + window
    rehoboam/              python package (flat modules, colocated)
      rehoboam_db.py       schema, migrations, all timewarrior reads
      rehoboam_api.py      HTTP API + static mount for the web UI
      rehoboam_exporter.py 1 Hz live-state loop
      rehoboam_config.py   settings/board verbs + a CLI for debugging
      web/                 React + Vite source (builds into rehoboam/static)
    plasma/hal-octopus/    the Plasma widget (talks to the API over curl)
    cli/                   bash TUI
    install.sh             installer, uninstaller, backup and migration checks
    tests/                 pytest

## Development

    .venv/bin/python -m pytest -q          # tests
    npm --prefix rehoboam/web run build    # rebuild the web UI
    qmllint plasma/hal-octopus/contents/ui/*.qml

Docs: `docs/ARCHITECTURE.md` (design), `docs/WEB.md` (frontend),
`docs/DB_AUDIT.md` (database notes). Some of these still describe the
pre-consolidation layout — treat the code as authoritative.
