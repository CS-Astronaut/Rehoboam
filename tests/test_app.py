"""Tests for the consolidated app surface: exporter thread, live state, entry point."""
import os
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rehoboam"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import rehoboam_api  # noqa: E402
import rehoboam_exporter  # noqa: E402


def test_run_loop_refuses_when_lock_is_held(tmp_path, monkeypatch):
    """A second exporter must error out, not double-write the DB."""
    lock = tmp_path / "widget.lock"
    monkeypatch.setattr(rehoboam_exporter, "LOCK_FILE", str(lock))
    monkeypatch.setattr(rehoboam_exporter, "CACHE_FILE", str(tmp_path / "snap.json"))
    monkeypatch.setattr(rehoboam_exporter, "TMP_FILE", str(tmp_path / "snap.tmp"))

    held = open(lock, "w")
    try:
        import fcntl

        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert rehoboam_exporter.run_loop() == 1
    finally:
        held.close()


def test_read_snapshot_prefers_in_process_state(monkeypatch, tmp_path):
    """The API reads the exporter thread's value, not the file."""
    monkeypatch.setattr(rehoboam_api, "SNAPSHOT_FILE", str(tmp_path / "missing.json"))
    payload = {"timestamp": "2026-01-01T00:00:00", "tracking": True, "tasks": []}
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", payload)
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT_AT", time.monotonic())
    assert rehoboam_api._read_snapshot() == payload


def test_read_snapshot_rejects_stale_in_process_state(monkeypatch):
    """A wedged exporter thread must not serve stale state as live."""
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", {"tracking": True})
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT_AT", time.monotonic() - 60)
    monkeypatch.setattr(rehoboam_api, "SNAPSHOT_FILE", "/nonexistent/x.json")
    assert rehoboam_api._read_snapshot() is None


def test_run_loop_exits_on_stop_event(monkeypatch, tmp_path):
    """Shutdown is immediate via Event, not bounded by the 1 s poll."""
    lock = tmp_path / "widget.lock"
    monkeypatch.setattr(rehoboam_exporter, "LOCK_FILE", str(lock))
    monkeypatch.setattr(rehoboam_exporter, "CACHE_FILE", str(tmp_path / "snap.json"))
    monkeypatch.setattr(rehoboam_exporter, "TMP_FILE", str(tmp_path / "snap.tmp"))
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
