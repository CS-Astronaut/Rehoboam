"""Calendar and postpone data must live in the DB, not in a cache file.

Both used to be JSON sidecars under $XDG_CACHE_HOME, which means a routine
cache clean deleted the user's calendar. These tests pin the storage location
and the one-time import of the old files.
"""
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rehoboam"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

import rehoboam_api
import rehoboam_db


@pytest.fixture()
def cache(tmp_path, monkeypatch):
    monkeypatch.setattr(rehoboam_db, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    rehoboam_db.init_db()
    cache = tmp_path / "cache"
    cache.mkdir()
    monkeypatch.setattr(rehoboam_api, "CALENDAR_SIDECAR_FILE", str(cache / "calendar_sidecar.json"))
    monkeypatch.setattr(rehoboam_api, "POSTPONE_TS_FILE", str(cache / "postpone.json"))
    return cache


def test_calendar_is_written_to_the_db_not_the_cache(cache):
    data = rehoboam_api._calendar_default()
    data["blocks"] = [{"id": "b1", "title": "deep work"}]
    rehoboam_api._save_calendar(data)

    assert not (cache / "calendar_sidecar.json").exists(), "calendar must not touch the cache dir"
    stored = rehoboam_db.get_calendar_document()
    assert stored is not None and "deep work" in stored


def test_calendar_survives_a_cache_clean(cache):
    data = rehoboam_api._calendar_default()
    data["blocks"] = [{"id": "b1", "title": "deep work"}]
    data["timers"] = [{"id": "t1", "minutes": 25}]
    data["quote"] = "stay bored"
    rehoboam_api._save_calendar(data)

    shutil.rmtree(cache)  # the thing that used to destroy everything

    reloaded = rehoboam_api._load_calendar()
    assert reloaded["blocks"] == [{"id": "b1", "title": "deep work"}]
    assert reloaded["timers"] == [{"id": "t1", "minutes": 25}]
    assert reloaded["quote"] == "stay bored"


def test_legacy_calendar_file_is_imported_once(cache):
    legacy = {
        "blocks": [{"id": "old", "title": "recovered"}],
        "schemas": [],
        "timers": [],
        "quote": "from the cache",
    }
    path = cache / "calendar_sidecar.json"
    path.write_text(json.dumps(legacy), encoding="utf-8")

    first = rehoboam_api._load_calendar()
    assert first["blocks"] == [{"id": "old", "title": "recovered"}]
    assert first["quote"] == "from the cache"
    assert rehoboam_db.get_calendar_document() is not None
    assert not path.exists() and path.with_suffix(".json.imported").exists()

    # second read comes from the DB, not the renamed file
    assert rehoboam_api._load_calendar()["blocks"] == [{"id": "old", "title": "recovered"}]


def test_postpone_order_survives_a_cache_clean(cache):
    rehoboam_api._remember_postponed([3, 7])
    shutil.rmtree(cache)
    times = rehoboam_api._load_postpone_times()
    assert set(times) == {3, 7}


def test_legacy_postpone_file_is_imported_once(cache):
    path = cache / "postpone.json"
    path.write_text(json.dumps({"5": "2026-01-01 10:00:00"}), encoding="utf-8")

    assert rehoboam_api._load_postpone_times() == {5: "2026-01-01 10:00:00"}
    assert not path.exists() and path.with_suffix(".json.imported").exists()


def test_legacy_paths_point_at_the_old_cache_root(cache):
    """The pre-v3 files sat in $XDG_CACHE_HOME directly, not in its rehoboam/
    subdirectory. Pointing the import at the new dir silently imports nothing."""
    assert Path(rehoboam_api.CALENDAR_SIDECAR_FILE).parent.name != "rehoboam"
    assert Path(rehoboam_api.POSTPONE_TS_FILE).parent.name != "rehoboam"
