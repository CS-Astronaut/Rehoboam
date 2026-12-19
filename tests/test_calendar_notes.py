"""Calendar Day Notes must persist in SQLite v5 and stay strictly calendar-only."""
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
def notes_env(tmp_path, monkeypatch):
    db_path = tmp_path / "rehoboam.db"
    habits_db = tmp_path / "habits.db"
    monkeypatch.setattr(rehoboam_db, "DB_PATH", str(db_path))
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    monkeypatch.setattr(rehoboam_api, "HABITS_DB_PATH", str(habits_db))
    rehoboam_db.init_db()
    rehoboam_api._init_habits_db()
    monkeypatch.setattr(rehoboam_exporter, "publish_snapshot", lambda: None)
    monkeypatch.setattr(rehoboam_exporter, "LAST_SNAPSHOT", None)
    monkeypatch.setattr(rehoboam_exporter, "read_timew_export", lambda: [])
    return db_path


def test_fresh_db_creates_v5_calendar_day_notes_table(notes_env):
    with sqlite3.connect(notes_env) as conn:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        cols = {
            r[1]
            for r in conn.execute("PRAGMA table_info(calendar_day_notes)").fetchall()
        }
        indexes = {
            r[1]
            for r in conn.execute(
                "PRAGMA index_list(calendar_day_notes)"
            ).fetchall()
        }
    assert version == 5
    assert cols == {"id", "date", "text", "color", "created_at"}
    assert "idx_calendar_day_notes_date" in indexes


def test_v4_db_migrates_to_v5_preserving_existing_data(tmp_path, monkeypatch):
    db_path = tmp_path / "legacy_v4.db"
    habits_db = tmp_path / "habits.db"
    with sqlite3.connect(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE COLLATE NOCASE NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                is_board_hidden INTEGER NOT NULL DEFAULT 0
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
            INSERT INTO groups (id, name, position) VALUES (1, 'work', 0);
            INSERT INTO tasks (id, group_id, description) VALUES (1, 1, 'existing task');
            INSERT INTO calendar_document (id, payload) VALUES (1, '{"blocks":[{"id":"b1"}]}');
            PRAGMA user_version = 4;
            """
        )

    monkeypatch.setattr(rehoboam_db, "DB_PATH", str(db_path))
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    monkeypatch.setattr(rehoboam_api, "HABITS_DB_PATH", str(habits_db))
    rehoboam_db.init_db()
    rehoboam_api._init_habits_db()

    with sqlite3.connect(db_path) as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 5
        assert [
            r[0] for r in conn.execute("SELECT description FROM tasks").fetchall()
        ] == ["existing task"]
    assert rehoboam_db.get_calendar_document() == '{"blocks":[{"id":"b1"}]}'


def test_calendar_day_notes_crud_and_range_filtering(notes_env, monkeypatch):
    client = TestClient(rehoboam_api.app)

    # Create notes across days (including multi-note same date and Persian text)
    r1 = client.post(
        "/api/calendar/notes",
        json={"date": "2026-12-17", "text": "  Dentist appointment  "},
    )
    assert r1.status_code == 200
    n1 = r1.json()["note"]
    assert n1["date"] == "2026-12-17"
    assert n1["text"] == "Dentist appointment"
    assert n1["color"] == "blue"
    assert n1["id"] and n1["created_at"]

    r2 = client.post(
        "/api/calendar/notes",
        json={
            "date": "2026-12-17",
            "text": "جلسه با تیم طراحی",
            "color": "emerald",
        },
    )
    assert r2.status_code == 200
    n2 = r2.json()["note"]
    assert n2["color"] == "emerald"

    r3 = client.post(
        "/api/calendar/notes",
        json={"date": "2026-12-25", "text": "Outside week", "color": "amber"},
    )
    assert r3.status_code == 200
    n3 = r3.json()["note"]

    # Range filtering via /api/calendar and /api/calendar/notes
    cal = client.get("/api/calendar?from=2026-12-12&to=2026-12-18")
    assert cal.status_code == 200
    body = cal.json()
    assert [n["id"] for n in body["day_notes"]] == [n1["id"], n2["id"]]
    assert {"blocks", "day_notes", "schemas", "timers", "quote"} <= set(body)

    listed = client.get("/api/calendar/notes?from=2026-12-12&to=2026-12-18").json()
    assert [n["id"] for n in listed["notes"]] == [n1["id"], n2["id"]]

    all_notes = client.get("/api/calendar/notes").json()
    assert [n["id"] for n in all_notes["notes"]] == [n1["id"], n2["id"], n3["id"]]

    # Update via PATCH and PUT
    upd_patch = client.patch(
        f"/api/calendar/notes/{n1['id']}",
        json={"text": "Dentist at 4 PM", "color": "rose"},
    )
    assert upd_patch.status_code == 200
    assert upd_patch.json()["note"]["text"] == "Dentist at 4 PM"
    assert upd_patch.json()["note"]["color"] == "rose"
    assert upd_patch.json()["note"]["date"] == "2026-12-17"

    upd_put = client.put(
        f"/api/calendar/notes/{n2['id']}",
        json={"color": "purple"},
    )
    assert upd_put.status_code == 200
    assert upd_put.json()["note"]["color"] == "purple"
    assert upd_put.json()["note"]["text"] == "جلسه با تیم طراحی"

    # Persistence across simulated restart
    monkeypatch.setattr(rehoboam_db, "_INITIALIZED", False)
    rehoboam_db.init_db()
    reloaded = TestClient(rehoboam_api.app).get(
        "/api/calendar/notes?from=2026-12-17&to=2026-12-17"
    ).json()["notes"]
    assert [(n["text"], n["color"]) for n in reloaded] == [
        ("Dentist at 4 PM", "rose"),
        ("جلسه با تیم طراحی", "purple"),
    ]

    # Delete
    deleted = client.delete(f"/api/calendar/notes/{n1['id']}")
    assert deleted.status_code == 200
    assert deleted.json() == {"ok": True, "deleted": n1["id"]}
    remaining = client.get("/api/calendar/notes?from=2026-12-17&to=2026-12-17").json()["notes"]
    assert [n["id"] for n in remaining] == [n2["id"]]


def test_calendar_day_notes_validation_and_404(notes_env):
    client = TestClient(rehoboam_api.app)

    assert (
        client.post(
            "/api/calendar/notes", json={"date": "2026-12-17", "text": "   "}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/calendar/notes", json={"date": "not-a-date", "text": "hi"}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/calendar/notes",
            json={"date": "2026-12-17", "text": "hi", "color": "neon"},
        ).status_code
        == 422
    )

    assert (
        client.patch("/api/calendar/notes/missing", json={"text": "x"}).status_code
        == 404
    )
    assert client.delete("/api/calendar/notes/missing").status_code == 404

    created = client.post(
        "/api/calendar/notes", json={"date": "2026-12-17", "text": "ok"}
    ).json()["note"]
    assert (
        client.patch(
            f"/api/calendar/notes/{created['id']}", json={"text": "  "}
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/api/calendar/notes/{created['id']}", json={"color": "invalid"}
        ).status_code
        == 422
    )


def test_calendar_day_notes_strictly_isolated_from_tasks_and_widget(notes_env):
    client = TestClient(rehoboam_api.app)

    board_before = client.get("/api/board").json()
    widget_state_before = client.get("/api/widget/state").json()
    widget_list_before = client.get("/api/widget/list").json()
    habits_before = client.get("/api/habits").json()

    created = client.post(
        "/api/calendar/notes",
        json={
            "date": "2026-12-17",
            "text": "STRICTLY_CALENDAR_ONLY_NOTE یادداشت",
            "color": "amber",
        },
    )
    assert created.status_code == 200
    note_id = created.json()["note"]["id"]
    client.patch(
        f"/api/calendar/notes/{note_id}",
        json={"text": "STRICTLY_CALENDAR_ONLY_EDITED", "color": "purple"},
    )

    board_after = client.get("/api/board").json()
    widget_state_after = client.get("/api/widget/state").json()
    widget_list_after = client.get("/api/widget/list").json()
    live_after = client.get("/api/live").json()
    habits_after = client.get("/api/habits").json()

    assert board_after == board_before
    assert widget_list_after == widget_list_before
    assert habits_after == habits_before
    assert widget_state_after["tasks"] == widget_state_before["tasks"]
    assert live_after["tasks"] == []
    for payload in (board_after, widget_state_after, widget_list_after, live_after):
        assert "STRICTLY_CALENDAR_ONLY" not in str(payload)

    assert client.delete(f"/api/calendar/notes/{note_id}").status_code == 200
