#!/usr/bin/env python3
"""rehoboam_app.py — the single entry point.

One process: FastAPI on the main thread, the exporter tick loop on a worker
thread. The exporter is the only caller of `timew` in the running system, and
the only writer of the SQLite DB besides the API's own request handlers.

    rehoboam-app --serve          headless: API + exporter (systemd uses this)
    rehoboam-app --window         native window; attaches to a running service
    rehoboam-app --tray           same, but starts hidden in the system tray
    rehoboam-app --no-exporter    API only (tests)
"""
import argparse
import os
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "rehoboam"))

import rehoboam_api  # noqa: E402
import rehoboam_exporter  # noqa: E402

DEFAULT_PORT = int(os.environ.get("REHOBOAM_PORT", "8321"))


def port_free(port: int, host: str = "127.0.0.1") -> bool:
    with socket.socket() as s:
        return s.connect_ex((host, port)) != 0


def is_rehoboam(port: int) -> bool:
    """True when something on this port answers like Rehoboam's API."""
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/board", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def open_window(url: str, start_hidden: bool = False) -> int:
    """Open the app in a native window, or fall back to the user's browser.

    The Qt shell sets the Wayland app_id (so KDE shows the real icon) and owns
    the tray icon. When Qt is unusable the app must not die with a traceback:
    opening the browser is better than nothing, since the service is running.
    """
    try:
        import rehoboam_window

        return rehoboam_window.run(url, start_hidden=start_hidden)
    except Exception as exc:
        print(f"could not open a native window: {exc}", file=sys.stderr)
        print(f"opening {url} in your browser instead", file=sys.stderr)
        webbrowser.open(url)
        print("press Ctrl+C to stop the service", file=sys.stderr)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            pass
    return 0


def run_api(port: int, stop: threading.Event) -> int:
    import uvicorn

    try:
        uvicorn.run(rehoboam_api.app, host="127.0.0.1", port=port, log_level="info")
    finally:
        stop.set()
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(prog="rehoboam-app")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--serve", action="store_true", help="headless API + exporter")
    mode.add_argument("--window", action="store_true", help="native window (default)")
    mode.add_argument("--tray", action="store_true", help="start hidden in the system tray")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--no-exporter", action="store_true", help="skip the timew poller")
    args = ap.parse_args()

    url = f"http://127.0.0.1:{args.port}"
    busy = not port_free(args.port)

    if busy and not is_rehoboam(args.port):
        print(f"port {args.port} is taken by something that is not Rehoboam.", file=sys.stderr)
        return 1

    if busy:
        if args.serve:
            # A second server on the same DB is a mistake, not a fallback.
            print(f"Rehoboam is already running on {url}", file=sys.stderr)
            return 1
        # Window mode attaches: the systemd service owns the process and the
        # exporter, so only the webview is started here.
        return open_window(url, start_hidden=args.tray)

    stop = threading.Event()
    if not args.no_exporter:
        threading.Thread(
            target=rehoboam_exporter.run_loop,
            args=(stop,),
            name="exporter",
            daemon=True,
        ).start()

    if args.serve:
        return run_api(args.port, stop)

    try:
        import webview  # noqa: F401
    except ImportError:
        print(
            "pywebview not installed; running headless instead.\n"
            "Install it with: pip install 'rehoboam[window]'",
            file=sys.stderr,
        )
        return run_api(args.port, stop)

    # uvicorn on a worker thread: pywebview must own the main thread on Linux.
    import uvicorn

    server = uvicorn.Server(
        uvicorn.Config(rehoboam_api.app, host="127.0.0.1", port=args.port, log_level="warning")
    )
    threading.Thread(target=server.run, name="uvicorn", daemon=True).start()
    try:
        return open_window(url, start_hidden=args.tray)
    finally:
        stop.set()
        server.should_exit = True


if __name__ == "__main__":
    sys.exit(main())
