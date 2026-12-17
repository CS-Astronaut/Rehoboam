"""Board Kanban group visibility must persist in SQLite across app restarts."""
import sqlite3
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
def board_env(tmp_path, monkeypatch):
    db_path = tmp_path / "rehoboam.db"
    monkeypatch.setattr(rehoboam_db, "DB_PATH", str(db_path))
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    rehoboam_db.init_db()
    monkeypatch.setattr(rehoboam_exporter, "publish_snapshot", lambda: None)
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", None)
    monkeypatch.setattr(rehoboam_exporter, "read_timew_export", lambda: [])
    return db_path


def test_fresh_db_migrates_to_v4_with_visible_groups(board_env):
    with sqlite3.connect(board_env) as conn:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        cols = {r[1] for r in conn.execute("PRAGMA table_info(groups)").fetchall()}
    assert version == 4
    assert "is_board_hidden" in cols

    client = TestClient(rehoboam_api.app)
    groups = client.get("/api/board").json()["groups"]
    assert [g["name"] for g in groups] == ["todo", "other"]
    assert all(g["is_hidden"] is False for g in groups)


def test_v3_db_migrates_without_losing_groups_or_tasks(tmp_path, monkeypatch):
    db_path = tmp_path / "legacy_v3.db"
    with sqlite3.connect(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE COLLATE NOCASE NOT NULL,
                position INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                description TEXT NOT NULL,
                is_done INTEGER NOT NULL DEFAULT 0,
                is_postponed INTEGER NOT NULL DEFAULT 0,
                position INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
            );
            CREATE TABLE time_entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER,
                start TIMESTAMP NOT NULL UNIQUE,
                end TIMESTAMP NOT NULL,
                duration_seconds INTEGER NOT NULL,
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
            );
            CREATE TABLE calendar_document (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                payload TEXT NOT NULL,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE task_postpone_ts (
                task_id INTEGER PRIMARY KEY,
                postponed_at TIMESTAMP NOT NULL
            );
            INSERT INTO groups (id, name, position) VALUES (7, 'research', 0);
            INSERT INTO tasks (id, group_id, description) VALUES (1, 7, 'keep me');
            PRAGMA user_version = 3;
            """
        )

    monkeypatch.setattr(rehoboam_db, "DB_PATH", str(db_path))
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    rehoboam_db.init_db()

    with sqlite3.connect(db_path) as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 4

    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", None)
    monkeypatch.setattr(rehoboam_exporter, "read_timew_export", lambda: [])
    board = TestClient(rehoboam_api.app).get("/api/board").json()
    assert board["groups"] == [
        {"id": 7, "name": "research", "position": 0, "is_hidden": False}
    ]
    assert [t["description"] for t in board["tasks"]] == ["keep me"]


def test_group_visibility_persists_across_app_restart(board_env, monkeypatch):
    client = TestClient(rehoboam_api.app)
    groups = client.get("/api/board").json()["groups"]
    todo_id = next(g["id"] for g in groups if g["name"] == "todo")
    other_id = next(g["id"] for g in groups if g["name"] == "other")

    res = client.patch(f"/api/groups/{todo_id}/visibility", json={"is_hidden": True})
    assert res.status_code == 200
    assert res.json() == {"ok": True, "group_id": todo_id, "is_hidden": True}

    # Simulate restarting the app against the same DB
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    rehoboam_db.init_db()
    restarted_client = TestClient(rehoboam_api.app)
    reloaded = restarted_client.get("/api/board").json()["groups"]
    by_id = {g["id"]: g for g in reloaded}
    assert by_id[todo_id]["is_hidden"] is True
    assert by_id[other_id]["is_hidden"] is False

    # Newly created groups still default to visible even when others are hidden
    created = restarted_client.post(
        "/api/tasks", json={"group_name": "deepwork", "description": "focus"}
    )
    assert created.status_code == 200
    after_create = {g["name"]: g for g in restarted_client.get("/api/board").json()["groups"]}
    assert after_create["deepwork"]["is_hidden"] is False
    assert after_create["todo"]["is_hidden"] is True

    # Toggling back on persists too
    res_on = restarted_client.patch(
        f"/api/groups/{todo_id}/visibility", json={"is_hidden": False}
    )
    assert res_on.status_code == 200
    final_groups = {
        g["id"]: g for g in TestClient(rehoboam_api.app).get("/api/board").json()["groups"]
    }
    assert final_groups[todo_id]["is_hidden"] is False


def test_rename_preserves_visibility_and_widget_stays_independent(board_env):
    client = TestClient(rehoboam_api.app)
    client.post("/api/tasks", json={"group_name": "work", "description": "ship fix"})
    groups = client.get("/api/board").json()["groups"]
    work_id = next(g["id"] for g in groups if g["name"] == "work")

    assert client.patch(
        f"/api/groups/{work_id}/visibility", json={"is_hidden": True}
    ).status_code == 200

    # Widget /api/widget/state and /list are governed by HIDDEN_GROUPS config,
    # not board column visibility.
    widget_state = client.get("/api/widget/state").json()
    assert [t["description"] for t in widget_state["tasks"]] == ["ship fix"]

    rehoboam_db.rename_group(work_id, "projects")
    renamed = {
        g["id"]: g for g in client.get("/api/board").json()["groups"]
    }
    assert renamed[work_id]["name"] == "projects"
    assert renamed[work_id]["is_hidden"] is True


def test_unknown_group_visibility_returns_404(board_env):
    client = TestClient(rehoboam_api.app)
    res = client.patch("/api/groups/99999/visibility", json={"is_hidden": True})
    assert res.status_code == 404
