"""Tests for the consolidated app surface: exporter thread, live state, entry point."""
import os
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rehoboam"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import rehoboam_api  # noqa: E402
import rehoboam_db  # noqa: E402
import rehoboam_exporter  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]


def test_run_loop_refuses_when_lock_is_held(tmp_path, monkeypatch):
    """A second exporter must error out, not double-write the DB."""
    lock = tmp_path / "widget.lock"
    monkeypatch.setattr(rehoboam_exporter, "LOCK_FILE", str(lock))

    held = open(lock, "w")
    try:
        import fcntl

        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert rehoboam_exporter.run_loop() == 1
    finally:
        held.close()


def test_read_snapshot_prefers_in_process_state(monkeypatch, tmp_path):
    """The API reads the exporter thread's value, not the file."""
    payload = {"timestamp": "2026-01-01T00:00:00", "tracking": True, "tasks": []}
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", payload)
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT_AT", time.monotonic())
    assert rehoboam_api._read_snapshot() == payload


def test_read_snapshot_rejects_stale_in_process_state(monkeypatch):
    """A wedged exporter thread must not serve stale state as live."""
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", {"tracking": True})
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT_AT", time.monotonic() - 60)
    assert rehoboam_api._read_snapshot() is None


def test_run_loop_exits_on_stop_event(monkeypatch, tmp_path):
    """Shutdown is immediate via Event, not bounded by the 1 s poll."""
    lock = tmp_path / "widget.lock"
    monkeypatch.setattr(rehoboam_exporter, "LOCK_FILE", str(lock))
    # no timew here: make every tick take the cheap failing path
    monkeypatch.setattr(rehoboam_exporter, "read_timew_export", lambda: [])

    stop = threading.Event()
    done = []
    t = threading.Thread(target=lambda: done.append(rehoboam_exporter.run_loop(stop)))
    t.start()
    time.sleep(0.5)
    stop.set()
    t.join(timeout=5)
    assert not t.is_alive()
    assert done == [0]


def test_board_works_without_timew(monkeypatch):
    """timew is optional: no timew, no crash, just no live intervals."""
    monkeypatch.setattr(rehoboam_db, "TIMEW_AVAILABLE", False)
    assert rehoboam_exporter.read_timew_export() == []


def test_quote_is_opt_in(monkeypatch):
    """No third-party request unless the operator sets REHOBOAM_QUOTE_URL."""
    monkeypatch.setattr(rehoboam_api, "QUOTE_URL", "")
    assert rehoboam_api._fetch_quote_of_the_day() is None


def test_paths_respect_xdg(tmp_path):
    """A second instance / a test run can be redirected via XDG_*, not $HOME."""
    import subprocess

    env = {
        **os.environ,
        "XDG_CONFIG_HOME": str(tmp_path / "cfg"),
        "XDG_CACHE_HOME": str(tmp_path / "cache"),
    }
    env.pop("REHOBOAM_DB_PATH", None)
    out = subprocess.run(
        [sys.executable, "-c",
         "import sys; sys.path.insert(0, 'rehoboam');"
         "import rehoboam_db as d; print(d.CONFIG_DIR); print(d.CACHE_DIR)"],
        env=env, capture_output=True, text=True, cwd=str(ROOT),
    )
    lines = out.stdout.strip().splitlines()
    assert lines[0] == str(tmp_path / "cfg" / "rehoboam")
    assert lines[1] == str(tmp_path / "cache" / "rehoboam")
