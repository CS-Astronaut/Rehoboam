#!/usr/bin/env bash
# dev.sh — reset the server and re-run the app so edits show up immediately.
#
# Runs the repo code directly against a live reload loop:
#
#   ./dev.sh                 rebuild the web UI, restart the server, relaunch
#                            the app window, then health-check
#   ./dev.sh --no-build      skip the vite build (backend-only change)
#   ./dev.sh --window        run in the foreground with a visible window
#   ./dev.sh --serve         run in the foreground, headless
#   ./dev.sh --no-app        don't touch the app window
#   ./dev.sh --stop          stop dev mode and hand the port back to systemd
#
# It never restarts plasmashell. The plasmoid's files are updated on disk and
# reload when you choose (toggle the widget in the panel, or log out). So QML
# edits need a manual panel reload — everything else, including all the data
# the widget shows, updates without one.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

PORT="${REHOBOAM_PORT:-8321}"
PID_FILE="/tmp/rehoboam-dev.pid"
LOG_FILE="/tmp/rehoboam-dev.log"
PLASMOID_ID="org.rehoboam.hal-octopus"
PLASMOID_SRC="$ROOT/plasma/hal-octopus"
PY="$ROOT/.venv/bin/python"

DO_BUILD=1
DO_APP=1
DO_WIDGET=1
MODE="background" # background | window | serve

while [ $# -gt 0 ]; do
    case "$1" in
        --no-build) DO_BUILD=0; shift ;;
        --no-app) DO_APP=0; shift ;;
        --no-widget) DO_WIDGET=0; shift ;;
        --window) MODE="window"; shift ;;
        --serve) MODE="serve"; shift ;;
        --stop) MODE="stop"; shift ;;
        --port) PORT="$2"; shift 2 ;;
        -h | --help) sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "unknown option: $1" >&2; exit 2 ;;
    esac
done

say() { printf '  %s\n' "$*"; }
die() { printf '  [ERROR] %s\n' "$*" >&2; exit 1; }

# True when the pid is one of ours: a rehoboam process started from this tree
# or from the install prefix. Never kill anything we cannot identify.
is_ours() {
    local pid="$1" cmd
    [ -r "/proc/$pid/cmdline" ] || return 1
    cmd="$(tr '\0' ' ' < "/proc/$pid/cmdline")"
    case "$cmd" in
        *rehoboam_app.py* | *rehoboam_api* | *"$ROOT"*) return 0 ;;
    esac
    return 1
}

port_holders() {
    ss -tlnp 2>/dev/null | awk -v p=":$PORT" '$4 ~ p {print $NF}' |
        grep -oP 'pid=\K[0-9]+' | sort -u
}

stop_dev_server() {
    if [ -f "$PID_FILE" ]; then
        local pid
        pid="$(cat "$PID_FILE" 2>/dev/null || true)"
        if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
            kill "$pid" 2>/dev/null || true
            for _ in $(seq 20); do
                kill -0 "$pid" 2>/dev/null || break
                sleep 0.1
            done
            kill -9 "$pid" 2>/dev/null || true
            say "stopped previous dev server (pid $pid)"
        fi
        rm -f "$PID_FILE"
    fi
}

free_port() {
    local pid
    for pid in $(port_holders); do
        if is_ours "$pid"; then
            kill "$pid" 2>/dev/null || true
            say "freed port $PORT (pid $pid)"
        else
            echo "  [WARN] port $PORT is held by pid $pid, which is not a Rehoboam process:" >&2
            tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null >&2 || true
            echo >&2
            die "stop it yourself, or run with --port N"
        fi
    done
    sleep 0.3
}

stop_systemd() {
    if command -v systemctl >/dev/null 2>&1 &&
        systemctl --user is-active rehoboam.service >/dev/null 2>&1; then
        systemctl --user stop rehoboam.service >/dev/null 2>&1 || true
        say "paused rehoboam.service (dev mode owns the port now)"
    fi
}

restore_systemd() {
    if command -v systemctl >/dev/null 2>&1 &&
        systemctl --user is-enabled rehoboam.service >/dev/null 2>&1; then
        systemctl --user start rehoboam.service >/dev/null 2>&1 || true
        say "rehoboam.service is running again"
    fi
}

build_web() {
    [ "$DO_BUILD" -eq 1 ] || { say "skipped the web build"; return 0; }
    local log
    if ! log="$(npm --prefix "$ROOT/rehoboam/web" run build 2>&1)"; then
        printf '%s\n' "$log" >&2
        die "web build failed"
    fi
    say "web UI rebuilt -> rehoboam/static"
}

update_widget_files() {
    [ "$DO_WIDGET" -eq 1 ] || return 0
    command -v kpackagetool6 >/dev/null 2>&1 || return 0
    [ -d "$PLASMOID_SRC" ] || return 0
    # Copy the QML to the installed plasmoid. This does NOT reload Plasma.
    if kpackagetool6 -t Plasma/Applet -u "$PLASMOID_SRC" >/dev/null 2>&1; then
        say "plasmoid files updated (reload the widget yourself to load QML edits)"
    else
        say "[WARN] could not update the plasmoid — run the installer once"
    fi
}

app_pids() {
    pgrep -f "rehoboam_app\.py (--window|--tray)" 2>/dev/null | grep -v "^$$\$" || true
}

close_app() {
    local pid
    for pid in $(app_pids); do
        kill "$pid" 2>/dev/null || true
        say "closed the old app window (pid $pid)"
    done
    sleep 0.3
}

restart_app() {
    [ "$DO_APP" -eq 1 ] || return 0
    close_app
    # Reopen in tray mode: the window is a webview of this same service, so it
    # must be replaced to pick up new JS/CSS. The tray icon reappears with it.
    setsid nohup "$PY" "$ROOT/rehoboam_app.py" --tray >>"$LOG_FILE" 2>&1 < /dev/null &
    say "app relaunched in the tray — click the icon to open it"
}

start_server() {
    case "$MODE" in
        serve)
            say "serving in the foreground on http://127.0.0.1:$PORT (Ctrl+C to stop)"
            exec "$PY" "$ROOT/rehoboam_app.py" --serve --port "$PORT"
            ;;
        window)
            # A stale tray app would keep pointing at the server we just killed.
            close_app
            say "opening a window on http://127.0.0.1:$PORT"
            exec "$PY" "$ROOT/rehoboam_app.py" --window --port "$PORT"
            ;;
        *)
            : >"$LOG_FILE"
            setsid nohup "$PY" "$ROOT/rehoboam_app.py" --serve --port "$PORT" \
                >>"$LOG_FILE" 2>&1 < /dev/null &
            echo $! >"$PID_FILE"
            say "server started (pid $(cat "$PID_FILE")), log: $LOG_FILE"
            ;;
    esac
}

health_check() {
    local tries=40
    while [ "$tries" -gt 0 ]; do
        if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/api/board" >/dev/null 2>&1; then
            say "API answering on http://127.0.0.1:$PORT"
            if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/" 2>/dev/null | grep -q "<div id=\"root\">"; then
                say "web UI served from rehoboam/static"
            else
                say "[WARN] the web build looks missing — run without --no-build"
            fi
            return 0
        fi
        tries=$((tries - 1))
        sleep 0.5
    done
    echo "  [ERROR] the server did not come up — last lines of $LOG_FILE:" >&2
    tail -20 "$LOG_FILE" >&2 2>/dev/null || true
    return 1
}

main() {
    if [ "$MODE" = "stop" ]; then
        echo "Stopping dev mode"
        stop_dev_server
        restore_systemd
        exit 0
    fi

    [ -x "$PY" ] || die "no virtualenv at $ROOT/.venv — create it:
    uv venv .venv && uv pip install --python .venv/bin/python \\
        'fastapi>=0.115' 'uvicorn[standard]>=0.30' pydantic pytest httpx 'pyqt6' 'pyqt6-webengine' qtpy"

    echo "Resetting dev server"
    stop_systemd
    stop_dev_server
    free_port
    build_web
    update_widget_files
    start_server
    if [ "$MODE" = "background" ]; then
        restart_app
        health_check
        echo
        echo "Changes to the web UI and the window are live."
        echo "  re-run ./dev.sh after editing python or QML"
        echo "  hand the port back to systemd with: ./dev.sh --stop"
    fi
}

main
