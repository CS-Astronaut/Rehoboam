#!/usr/bin/env bash
# install.sh — install Rehoboam as one app: service (API + exporter), web UI,
# Plasma widget, TUI commands, desktop launcher.
#
# Usage:
#   ./install.sh                     install with defaults
#   ./install.sh --prefix DIR        custom install prefix (~/.local/share/rehoboam)
#   ./install.sh --no-plasmoid       skip the Plasma widget
#   ./install.sh --no-autostart      don't enable the systemd user unit
#   ./install.sh --no-build          reuse an existing rehoboam/static build
#   ./install.sh --no-restart        don't restart plasmashell afterwards
#   ./install.sh --no-window         skip the ~250 MB Qt backend for --window
#   ./install.sh --uninstall         remove installed artifacts
#   ./install.sh --uninstall --purge also delete the config, DB and caches
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PREFIX="${PREFIX:-$HOME/.local/share/rehoboam}"
PLASMOID_ID="org.rehoboam.hal-octopus"
PLASMOID_DIR="$HOME/.local/share/plasma/plasmoids/$PLASMOID_ID"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/rehoboam"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/rehoboam"
BIN_DIR="$HOME/.local/bin"
UNIT_NAME="rehoboam.service"
UNIT_PATH="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$UNIT_NAME"
DESKTOP_PATH="$HOME/.local/share/applications/rehoboam.desktop"
AUTOSTART_PATH="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/rehoboam-tray.desktop"
PORT="${REHOBOAM_PORT:-8321}"

DO_UNINSTALL=0
PURGE=0
DO_PLASMOID=1
DO_AUTOSTART=1
DO_BUILD=1
DO_RESTART=1
DO_WINDOW=1

usage() {
    awk 'NR==2{f=1} f{if ($0 !~ /^#/) exit; sub(/^# ?/, ""); print}' "${BASH_SOURCE[0]}"
}

while [ $# -gt 0 ]; do
    case "$1" in
        --prefix) PREFIX="$2"; shift 2 ;;
        --prefix=*) PREFIX="${1#*=}"; shift ;;
        --uninstall) DO_UNINSTALL=1; shift ;;
        --purge) PURGE=1; shift ;;
        --no-plasmoid) DO_PLASMOID=0; shift ;;
        --no-autostart) DO_AUTOSTART=0; shift ;;
        --no-build) DO_BUILD=0; shift ;;
        --no-restart) DO_RESTART=0; shift ;;
        --no-window) DO_WINDOW=0; shift ;;
        --help|-h) usage; exit 0 ;;
        *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
done

if [ "$PURGE" -eq 1 ] && [ "$DO_UNINSTALL" -eq 0 ]; then
    echo "note: --purge has no effect without --uninstall" >&2
fi

PREFIX="$(readlink -f "$PREFIX" 2>/dev/null || echo "$PREFIX")"
VENV="$PREFIX/.venv"

# Refuse prefixes whose deletion would be catastrophic (rm -rf target).
prefix_is_safe() {
    local p="$1"
    [ -n "$p" ] || return 1
    [ "$p" = "/" ] && return 1
    [ "$p" = "$HOME" ] && return 1
    [ "$p" = "$SCRIPT_DIR" ] && return 1
    case "$SCRIPT_DIR" in "$p"|"$p"/*) return 1 ;; esac   # never delete our own tree
    local depth
    depth="$(awk -F'/' '{print NF - 1}' <<< "$p")"
    [ "$depth" -ge 3 ] || return 1                        # no /usr-style shallow targets
    return 0
}

say() { printf '  %s\n' "$*"; }

# ---------------------------------------------------------------------------
# data safety — runs before anything else touches the filesystem
# ---------------------------------------------------------------------------

BACKUP_ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/rehoboam-backups"

# Copy a live SQLite DB safely: .backup when the sqlite3 CLI is present (works
# under a concurrent writer), otherwise the db plus its WAL sidecars.
backup_sqlite() {
    local src="$1" dest="$2"
    [ -f "$src" ] || return 0
    if command -v sqlite3 >/dev/null 2>&1 &&
        sqlite3 "$src" ".backup '$dest'" >/dev/null 2>&1; then
        say "backed up $(basename "$src")"
    else
        cp -a "$src" "$dest"
        [ -f "$src-wal" ] && cp -a "$src-wal" "$dest-wal"
        [ -f "$src-shm" ] && cp -a "$src-shm" "$dest-shm"
        say "copied $(basename "$src") (sqlite3 not available — copied with WAL)"
    fi
}

backup_data() {
    local stamp dir
    stamp="$(date +%Y%m%d-%H%M%S)"
    dir="$BACKUP_ROOT/$stamp"
    mkdir -p "$dir"
    BACKUP_DIR="$dir"

    backup_sqlite "$CONFIG_DIR/rehoboam.db" "$dir/rehoboam.db"
    backup_sqlite "$CONFIG_DIR/habits.db" "$dir/habits.db"
    # pre-v3 JSON sidecars: imported automatically by the app on first start
    for f in calendar_sidecar.json rehoboam_postponed.json; do
        [ -f "${XDG_CACHE_HOME:-$HOME/.cache}/$f" ] &&
            cp -a "${XDG_CACHE_HOME:-$HOME/.cache}/$f" "$dir/$f" &&
            say "backed up $f"
    done

    if [ -f "$dir/rehoboam.db" ]; then
        say "your data: $dir"
    else
        rmdir "$dir" 2>/dev/null || true
        BACKUP_DIR=""
        say "no existing data found — fresh install"
    fi
}

# Prove the migration did not lose rows: compare task/time counts between the
# backup and the live DB after the service has started.
verify_data() {
    [ -n "${BACKUP_DIR:-}" ] && [ -f "$BACKUP_DIR/rehoboam.db" ] || return 0
    command -v sqlite3 >/dev/null 2>&1 || { say "[INFO] sqlite3 missing — skipping row-count check"; return 0; }
    local db="$CONFIG_DIR/rehoboam.db" before after
    [ -f "$db" ] || return 0
    before="$(sqlite3 "$BACKUP_DIR/rehoboam.db" \
        "SELECT (SELECT COUNT(*) FROM tasks)||'/'||(SELECT COUNT(*) FROM time_entries);" 2>/dev/null || echo "")"
    after="$(sqlite3 "$db" \
        "SELECT (SELECT COUNT(*) FROM tasks)||'/'||(SELECT COUNT(*) FROM time_entries);" 2>/dev/null || echo "")"
    if [ -n "$before" ] && [ "$before" = "$after" ]; then
        say "[OK] data intact: tasks/entries = $after"
    else
        echo "  [WARN] row counts differ (before=$before after=$after)" >&2
        echo "         your backup is at $BACKUP_DIR — restore with:" >&2
        echo "         cp '$BACKUP_DIR/rehoboam.db' '$db'" >&2
    fi
}

check_deps() {
    local missing=0 cmd
    for cmd in python3 curl; do
        if ! command -v "$cmd" >/dev/null 2>&1; then
            echo "  [MISSING] $cmd is required"
            missing=1
        fi
    done
    if [ "$DO_BUILD" -eq 1 ]; then
        for cmd in node npm; do
            if ! command -v "$cmd" >/dev/null 2>&1; then
                echo "  [MISSING] $cmd is required to build the web UI"
                missing=1
            fi
        done
    fi
    command -v timew >/dev/null 2>&1 ||
        echo "  [WARN] timew not found — the board works, live tracking is disabled"
    command -v gum >/dev/null 2>&1 ||
        echo "  [WARN] gum not found — the TUI menus need it (charmbracelet/gum)"
    command -v kpackagetool6 >/dev/null 2>&1 ||
        echo "  [INFO] kpackagetool6 not found — the plasmoid is copied directly"
    [ "$missing" -eq 0 ] || return 1
    return 0
}

build_web() {
    echo "[2/6] Building the web UI"
    if [ "$DO_BUILD" -eq 0 ]; then
        say "skipped (--no-build)"
    else
        npm --prefix "$SCRIPT_DIR/rehoboam/web" install --no-audit --no-fund >/dev/null
        npm --prefix "$SCRIPT_DIR/rehoboam/web" run build >/dev/null
        say "built rehoboam/static"
    fi
    [ -f "$SCRIPT_DIR/rehoboam/static/index.html" ] || {
        echo "  [ERROR] no web build at rehoboam/static/index.html" >&2
        echo "          run: npm --prefix rehoboam/web run build" >&2
        exit 1
    }
}

copy_project() {
    echo "[3/6] Copying project to $PREFIX"
    if ! prefix_is_safe "$PREFIX"; then
        echo "  [ERROR] refusing unsafe install prefix: $PREFIX" >&2
        echo "          must be at least 3 path levels deep, not \$HOME, not '/', and" >&2
        echo "          must not contain this script's own tree" >&2
        exit 1
    fi
    # Preserve the virtualenv across upgrades: recreating it re-downloads
    # ~250 MB of Qt wheels for nothing.
    local venv_keep=""
    if [ -d "$PREFIX/.venv" ]; then
        venv_keep="$(mktemp -d)"
        mv "$PREFIX/.venv" "$venv_keep/.venv"
        say "keeping the existing virtualenv"
    fi

    rm -rf "$PREFIX"
    mkdir -p "$PREFIX"
    tar -C "$SCRIPT_DIR" -cf - \
        --exclude=.git --exclude=__pycache__ --exclude=.venv \
        --exclude=node_modules --exclude=.hermes --exclude=install.sh \
        . | tar -C "$PREFIX" -xf -
    if [ -n "$venv_keep" ]; then
        mv "$venv_keep/.venv" "$PREFIX/.venv"
        rmdir "$venv_keep" 2>/dev/null || true
    fi
    chmod +x "$PREFIX"/cli/*.sh "$PREFIX"/*.py 2>/dev/null || true
    say "installed tree at $PREFIX"
}
install_python_deps() {
    echo "[4/6] Creating the app virtualenv"
    python3 -m venv "$VENV" >/dev/null 2>&1 || {
        echo "  [ERROR] python3 -m venv failed — install python3-venv" >&2
        exit 1
    }
    local py="$VENV/bin/python"
    "$py" -m pip install --quiet --upgrade pip >/dev/null 2>&1 || true

    # One requirement per invocation. Resolving all three at once made pip
    # backtrack through every pydantic 2.x release and give up with a
    # ResolutionImpossible that named pip's dead ends instead of the real cause.
    local req
    for req in "fastapi>=0.115" "uvicorn[standard]>=0.30" "pydantic>=2.0"; do
        if ! "$py" -m pip install --quiet "$req"; then
            echo "  [ERROR] could not install $req" >&2
            exit 1
        fi
    done
    # pywebview gives --window a real native window instead of a browser tab.
    # It needs a GUI backend: the Qt wheels are self-contained, so no system
    # dev packages are involved (the GTK path needs PyGObject + headers).
    if [ "$DO_WINDOW" -eq 1 ]; then
        if ! "$py" -m pip install --quiet "pywebview>=5.0" "pyqt6" "pyqt6-webengine" "qtpy"; then
            say "[WARN] window backend unavailable — --window will open a browser instead"
        fi
    fi
    say "python deps ready ($("$py" -V 2>&1))"
}

install_plasmoid() {
    [ "$DO_PLASMOID" -eq 1 ] || { echo "[5/6] Skipping the Plasma widget"; return 0; }
    echo "[5/6] Installing the Plasma widget"
    local src="$PREFIX/plasma/hal-octopus"
    [ -d "$src" ] || { echo "  [WARN] $src missing — skipping"; return 0; }
    if command -v qmllint >/dev/null 2>&1; then
        qmllint "$src/contents/ui/main.qml" "$src/contents/ui/configGeneral.qml" ||
            echo "  [WARN] qmllint flagged issues in the installed QML — continuing"
    fi
    if command -v kpackagetool6 >/dev/null 2>&1; then
        kpackagetool6 -t Plasma/Applet -u "$src" >/dev/null 2>&1 ||
            kpackagetool6 -t Plasma/Applet -i "$src" >/dev/null 2>&1 ||
            echo "  [WARN] kpackagetool6 failed — copying directly"
    fi
    if [ ! -d "$PLASMOID_DIR" ]; then
        mkdir -p "$(dirname "$PLASMOID_DIR")"
        cp -a "$src" "$PLASMOID_DIR"
    fi
    if [ -f "$src/icon.png" ]; then
        mkdir -p "$HOME/.local/share/icons/hicolor/256x256/apps"
        cp "$src/icon.png" "$HOME/.local/share/icons/hicolor/256x256/apps/$PLASMOID_ID.png"
        command -v kbuildsycoca6 >/dev/null 2>&1 && kbuildsycoca6 >/dev/null 2>&1 || true
    fi
    say "widget installed to $PLASMOID_DIR"
}

write_unit() {
    mkdir -p "$(dirname "$UNIT_PATH")"
    cat > "$UNIT_PATH" <<EOF
[Unit]
Description=Rehoboam (API + exporter + web UI)
After=time-sync.target

[Service]
Type=simple
WorkingDirectory=$PREFIX
ExecStart=$VENV/bin/python $PREFIX/rehoboam_app.py --serve --port $PORT
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
EOF
}

# The old design ran three things: a dev server for the frontend, a separate
# exporter daemon, and the plasmoid. All three are now one process. Leaving the
# old units enabled means the dev server comes back at login and fights this
# service for port 8321, so evict them.
remove_legacy_units() {
    local unit_dir removed=0 name
    unit_dir="$(dirname "$UNIT_PATH")"
    for name in rehoboam-front.service rehoboam-exporter.service; do
        if [ -f "$unit_dir/$name" ]; then
            systemctl --user disable --now "$name" >/dev/null 2>&1 || true
            rm -f "$unit_dir/$name" "$unit_dir/default.target.wants/$name"
            removed=1
        fi
    done
    # autostart entry written by the old installer when systemd was unavailable
    local legacy_desk="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/rehoboam-exporter.desktop"
    if [ -f "$legacy_desk" ]; then
        rm -f "$legacy_desk"
        removed=1
    fi
    if [ "$removed" -eq 1 ]; then
        systemctl --user daemon-reload >/dev/null 2>&1 || true
        say "removed superseded units (rehoboam-front, rehoboam-exporter)"
    fi
}

install_launcher() {
    echo "[6/6] Wiring the service, launcher and commands"
    mkdir -p "$BIN_DIR"

    make_link() {
        local name="$1" target="$2"
        if [ -e "$BIN_DIR/$name" ] && [ ! -L "$BIN_DIR/$name" ]; then
            say "[WARN] $BIN_DIR/$name exists and is not ours — skipping"
            return 0
        fi
        ln -sfn "$target" "$BIN_DIR/$name"
    }
    make_link rehoboam "$PREFIX/cli/rehoboam.sh"
    make_link kanban "$PREFIX/cli/kanban.sh"
    make_link timew-ui "$PREFIX/cli/timew.sh"
    make_link rehoboam-config "$PREFIX/rehoboam/rehoboam_config.py"

    cat > "$BIN_DIR/rehoboam-app" <<EOF
#!/usr/bin/env bash
# generated by install.sh — edit the installer, not this file
exec "$VENV/bin/python" "$PREFIX/rehoboam_app.py" "\$@"
EOF
    chmod +x "$BIN_DIR/rehoboam-app"

    mkdir -p "$(dirname "$DESKTOP_PATH")"
    cat > "$DESKTOP_PATH" <<EOF
[Desktop Entry]
Type=Application
Name=Rehoboam
Comment=Personal time and task management
Exec=$BIN_DIR/rehoboam-app --window
Icon=$PLASMOID_ID
Terminal=false
Categories=Utility;Office;
Keywords=time;tasks;timewarrior;kanban;
StartupWMClass=rehoboam
EOF

    # Login autostart: the window stays hidden in the tray. The API itself is
    # the systemd service, so this process only attaches and shows the icon.
    if [ "$DO_AUTOSTART" -eq 1 ]; then
        mkdir -p "$(dirname "$AUTOSTART_PATH")"
        cat > "$AUTOSTART_PATH" <<EOF
[Desktop Entry]
Type=Application
Name=Rehoboam
Comment=Rehoboam in the system tray
Exec=$BIN_DIR/rehoboam-app --tray
Icon=$PLASMOID_ID
Terminal=false
X-KDE-autostart-after=panel
X-GNOME-Autostart-enabled=true
EOF
    fi

    remove_legacy_units
    write_unit
    if [ "$DO_AUTOSTART" -eq 1 ] && command -v systemctl >/dev/null 2>&1; then
        systemctl --user daemon-reload >/dev/null 2>&1 || true
        systemctl --user enable "$UNIT_NAME" >/dev/null 2>&1 || true
        systemctl --user restart "$UNIT_NAME" >/dev/null 2>&1 ||
            say "[WARN] could not start $UNIT_NAME — run: systemctl --user start $UNIT_NAME"
    else
        say "[INFO] service not enabled (--no-autostart or no systemd)"
    fi

    case ":$PATH:" in
        *":$BIN_DIR:"*) ;;
        *) say "[WARN] $BIN_DIR is not on your PATH — add: export PATH=\"\$HOME/.local/bin:\$PATH\"" ;;
    esac
}

verify_service() {
    if [ "$DO_AUTOSTART" -eq 0 ]; then
        # Nothing was started, so anything answering on the port belongs to a
        # different install or an old dev server — checking it would be a lie.
        say "[INFO] autostart disabled — start it with: rehoboam-app --serve"
        return 0
    fi
    local tries=20
    while [ "$tries" -gt 0 ]; do
        if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/api/board" >/dev/null 2>&1; then
            say "[OK] service answering on http://127.0.0.1:$PORT"
            return 0
        fi
        tries=$((tries - 1))
        sleep 1
    done
    echo "  [WARN] service not answering on port $PORT" >&2
    echo "         check: systemctl --user status $UNIT_NAME" >&2
    echo "         or:    $VENV/bin/python $PREFIX/rehoboam_app.py --serve" >&2
    return 0
}

restart_plasmashell() {
    [ "$DO_PLASMOID" -eq 1 ] && [ "$DO_RESTART" -eq 1 ] || return 0
    pgrep -x plasmashell >/dev/null 2>&1 || { say "[INFO] plasmashell not running — skipping restart"; return 0; }

    rm -rf "$HOME/.cache/plasma" "$HOME/.cache/qmlcache" "$HOME/.cache/plasma_theme_"* 2>/dev/null || true

    # Prefer the user unit: it owns the session environment, so the shell comes
    # back even from a shell that has no WAYLAND_DISPLAY/DISPLAY of its own.
    if command -v systemctl >/dev/null 2>&1 &&
        systemctl --user cat plasma-plasmashell >/dev/null 2>&1; then
        say "[INFO] restarting plasmashell via systemd"
        systemctl --user restart plasma-plasmashell >/dev/null 2>&1 || true
        sleep 4
    else
        say "[INFO] restarting plasmashell"
        pkill -x plasmashell || true
        sleep 1
        nohup plasmashell --replace >/dev/null 2>&1 < /dev/null &
        sleep 4
    fi

    pgrep -x plasmashell >/dev/null 2>&1 ||
        echo "  [WARN] plasmashell is not running — start it: systemctl --user start plasma-plasmashell" >&2
}

# ---------------------------------------------------------------------------
# uninstall
# ---------------------------------------------------------------------------

uninstall() {
    echo "Uninstalling REHOBOAM..."
    # Locate the real install prefix from the unit file or the generated
    # launcher, so --uninstall works even when --prefix differed.
    local installed=""
    [ -f "$UNIT_PATH" ] &&
        installed="$(sed -n 's|^ExecStart=.* \(.*\)/rehoboam_app\.py.*$|\1|p' "$UNIT_PATH" | head -1)"
    if [ -z "$installed" ] && [ -f "$BIN_DIR/rehoboam-app" ]; then
        installed="$(sed -n 's|^exec .* \(.*\)/rehoboam_app\.py.*$|\1|p' "$BIN_DIR/rehoboam-app" | head -1)"
    fi
    if [ -n "$installed" ] && [ "$installed" != "$PREFIX" ]; then
        echo "  [INFO] detected installed prefix: $installed"
    fi
    installed="${installed:-$PREFIX}"
    if ! prefix_is_safe "$installed"; then
        echo "  [ERROR] refusing to delete unsafe prefix: $installed — remove it manually if you are sure" >&2
        installed=""
    fi

    if command -v systemctl >/dev/null 2>&1; then
        systemctl --user disable --now "$UNIT_NAME" >/dev/null 2>&1 || true
    fi
    rm -f "$UNIT_PATH"
    command -v systemctl >/dev/null 2>&1 && systemctl --user daemon-reload >/dev/null 2>&1 || true
    rm -f "$DESKTOP_PATH" "$AUTOSTART_PATH"

    if command -v kpackagetool6 >/dev/null 2>&1; then
        kpackagetool6 -t Plasma/Applet -r "$PLASMOID_ID" >/dev/null 2>&1 || true
    fi
    rm -rf "$PLASMOID_DIR"
    rm -f "$HOME/.local/share/icons/hicolor/256x256/apps/$PLASMOID_ID.png"

    local name
    for name in rehoboam kanban timew-ui rehoboam-config; do
        [ -L "$BIN_DIR/$name" ] && rm -f "$BIN_DIR/$name"
    done
    if [ -f "$BIN_DIR/rehoboam-app" ] && grep -q "generated by install.sh" "$BIN_DIR/rehoboam-app" 2>/dev/null; then
        rm -f "$BIN_DIR/rehoboam-app"
    fi

    if [ -n "$installed" ]; then
        rm -rf "$installed"
        say "removed $installed"
    fi

    if [ "$PURGE" -eq 1 ]; then
        rm -rf "$CONFIG_DIR" "$CACHE_DIR"
        echo "Data purged (config, DB, caches)."
        [ -d "$BACKUP_ROOT" ] && echo "Backups kept at $BACKUP_ROOT — delete them yourself if you mean to."
    else
        echo "Kept $CONFIG_DIR and timew data. Use --purge to remove them too."
    fi
    restart_plasmashell
    echo "Done."
}

main() {
    if [ "$DO_UNINSTALL" -eq 1 ]; then
        uninstall
        exit 0
    fi
    echo "[1/6] Checking dependencies"
    check_deps || { echo "Install aborted — install missing packages first." >&2; exit 1; }
    echo "[0/6] Backing up existing data"
    backup_data
    build_web
    copy_project
    install_python_deps
    install_plasmoid
    install_launcher
    verify_service
    verify_data
    restart_plasmashell
    echo
    echo "What starts at login:"
    if [ "$DO_AUTOSTART" -eq 1 ] && command -v systemctl >/dev/null 2>&1; then
        echo "  rehoboam.service          $(systemctl --user is-enabled "$UNIT_NAME" 2>/dev/null) (API + exporter + web UI)"
        echo "  rehoboam-tray.desktop     $([ -f "$AUTOSTART_PATH" ] && echo present || echo missing) (tray icon, no window)"
    else
        echo "  nothing — autostart was skipped"
    fi
    [ "$DO_PLASMOID" -eq 1 ] && echo "  plasmoid                  installed in your panel"
    echo
    echo "Done."
    echo "  Open the app:   rehoboam-app --window   (or the Rehoboam desktop entry)"
    echo "  In a browser:   http://127.0.0.1:$PORT"
    echo "  Terminal UI:    rehoboam"
    echo "  Uninstall:      $0 --uninstall [--purge]"
}

main
