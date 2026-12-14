"""The widget's HTTP verbs must behave exactly like the CLI they replaced."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rehoboam"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient

import rehoboam_api
import rehoboam_db
import rehoboam_exporter


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Isolated DB and no snapshot writes — the API talks to a throwaway board."""
    monkeypatch.setattr(rehoboam_db, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    rehoboam_db.init_db()
    monkeypatch.setattr(rehoboam_exporter, "publish_snapshot", lambda: None)
    # No live exporter state and no stale snapshot file from the real daemon:
    # /api/widget/state then builds its payload from the throwaway DB.
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", None)
    monkeypatch.setattr(rehoboam_api, "SNAPSHOT_FILE", str(tmp_path / "none.json"))
    monkeypatch.setattr(rehoboam_exporter, "read_timew_export", lambda: [])
    return TestClient(rehoboam_api.app)


def _descriptions(client):
    board = client.get("/api/widget/list").json()
    return [d for group in board["tasks"].values() for d in group]


def test_add_and_list(client):
    assert client.post("/api/widget/tasks?group=Work&title=smoke").json() == {"ok": True}
    assert _descriptions(client) == ["smoke"]


def test_query_values_are_decoded_exactly_once(client):
    """FastAPI decodes percent-encoding; the handler must not unquote again."""
    client.post("/api/widget/tasks?group=Work&title=100%25%20done")
    assert _descriptions(client) == ["100% done"]


def test_rename_and_move(client):
    client.post("/api/widget/tasks?group=Work&title=one")
    task_id = rehoboam_db.get_open_tasks()[0]["id"]
    client.post(f"/api/widget/tasks/{task_id}/title?title=two")
    client.post(f"/api/widget/tasks/{task_id}/group?group=other")
    board = client.get("/api/widget/list").json()
    assert board["tasks"]["other"] == ["two"]


def test_postpone_hides_the_task(client):
    client.post("/api/widget/tasks?group=Work&title=one")
    task_id = rehoboam_db.get_open_tasks()[0]["id"]
    client.post(f"/api/widget/tasks/{task_id}/postpone")
    assert _descriptions(client) == []
    client.post(f"/api/widget/tasks/{task_id}/unpostpone")
    assert _descriptions(client) == ["one"]


def test_done_and_delete_remove_the_task(client):
    client.post("/api/widget/tasks?group=Work&title=one")
    task_id = rehoboam_db.get_open_tasks()[0]["id"]
    client.post(f"/api/widget/tasks/{task_id}/done")
    assert _descriptions(client) == []
    client.post("/api/widget/tasks?group=Work&title=two")
    task_id = rehoboam_db.get_open_tasks()[0]["id"]
    client.delete(f"/api/widget/tasks/{task_id}")
    assert _descriptions(client) == []


def test_state_payload_has_the_shape_the_plasmoid_renders(client):
    client.post("/api/widget/tasks?group=Work&title=one")
    state = client.get("/api/widget/state").json()
    assert set(state) >= {"timestamp", "tracking", "tasks", "postpone_hours", "postponed_count"}
    task = state["tasks"][0]
    assert set(task) >= {"id", "description", "group", "is_active", "run_time", "is_postponed"}
