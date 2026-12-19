"""
server/main.py — REST API for the REHOBOAM progress dashboard.

Reuses ../rehoboam/rehoboam_db.py for all board/time operations (single source
of truth). Reads dominate, but the board exposes a small mutation surface
(add / move / complete / delete / postpone — batch variants included) built on
the same rehoboam_db helpers the TUI uses. The exporter daemon still syncs
finished TimeWarrior intervals into time_entries every ~30 s.

Live tracking state comes from the exporter's atomic snapshot
(~/.cache/rehoboam_widget.json); if it is missing or stale, the API falls back
to `timew export :day` directly. The active interval's start time is resolved
through a small TTL cache so at most one timew subprocess runs per 10 s.

Run:  .venv/bin/uvicorn main:app --port 8321   (from server/)
"""

import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# All Rehoboam python modules are colocated in this directory. Inserting it
# here means the API works however it is launched (rehoboam_app, pytest, a
# bare `python3 -c "import rehoboam_api"`), with no find-the-source probing.
sys.path.insert(0, str(Path(__file__).resolve().parent))

import rehoboam_config
import rehoboam_db  # resolves REHOBOAM_DB_PATH from $XDG_CONFIG_HOME/rehoboam/config
import rehoboam_exporter  # no cycle: exporter imports rehoboam_db only

SNAPSHOT_MAX_AGE = 5  # seconds before the live payload is considered stale
# Legacy import paths only. Both stores now live in the SQLite DB (calendar
# document row, task_postpone_ts table): they used to sit directly in the cache
# directory root, where a cache clean silently deleted real data. Read once,
# then renamed to *.imported.
#
# These must NOT use rehoboam_db.CACHE_DIR — that is the new
# $XDG_CACHE_HOME/rehoboam subdirectory. The old files were one level up.
LEGACY_CACHE_DIR = os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache")
POSTPONE_TS_FILE = os.environ.get(
    "REHOBOAM_POSTPONE_FILE",
    os.path.join(LEGACY_CACHE_DIR, "rehoboam_postponed.json"),
)
CALENDAR_SIDECAR_FILE = os.environ.get(
    "REHOBOAM_CALENDAR_FILE",
    os.path.join(LEGACY_CACHE_DIR, "calendar_sidecar.json"),
)
# Opt-in external request. Empty by default: a personal time tracker should not
# phone a third party unless the user asks it to. Set REHOBOAM_QUOTE_URL to
# enable it (e.g. https://zenquotes.io/api/today).
QUOTE_URL = os.environ.get("REHOBOAM_QUOTE_URL", "")
QUOTE_REFRESH_SECONDS = int(
    os.environ.get("REHOBOAM_QUOTE_REFRESH_SECONDS", "3600")
)
QUOTE_RETRY_SECONDS = int(
    os.environ.get("REHOBOAM_QUOTE_RETRY_SECONDS", "300")
)
_calendar_lock = threading.RLock()
_quote_refreshing = False
_quote_last_attempt = 0.0
STARTED_AT_TTL = 10  # seconds to cache the timew export used for started_at

app = FastAPI(title="rehoboam-front API", docs_url="/api/docs")

HABITS_DB_PATH = os.path.join(rehoboam_db.CONFIG_DIR, "habits.db")

def _init_habits_db():
    os.makedirs(os.path.dirname(HABITS_DB_PATH), exist_ok=True)
    with sqlite3.connect(HABITS_DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS habits (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT NOT NULL,
                unit TEXT,
                target REAL,
                color TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS habit_completions (
                habit_id TEXT NOT NULL,
                date TEXT NOT NULL,
                value REAL NOT NULL,
                PRIMARY KEY (habit_id, date)
            )
        """)
        # Migrations — safe to run on every start
        try:
            conn.execute("ALTER TABLE habits ADD COLUMN plant_species TEXT")
        except Exception:
            pass  # column already exists
        conn.commit()

rehoboam_db.init_db()  # fresh install: the API must not depend on the TUI having run
_init_habits_db()

def _habits_db() -> sqlite3.Connection:
    conn = sqlite3.connect(HABITS_DB_PATH)
    conn.row_factory = sqlite3.Row
    # Same pragmas as the board DB: WAL + busy timeout on every connection,
    # otherwise a second writer turns into intermittent "database is locked".
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA busy_timeout = 3000;")
    return conn


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

_started_cache: dict[str, Any] = {"at": 0.0, "start": None}


def _timew_export_day() -> list[dict]:
    """Finished + running intervals for today from TimeWarrior."""
    res = subprocess.run(
        ["timew", "export", ":day"],
        capture_output=True,
        text=True,
        check=True,
    )
    data = json.loads(res.stdout) if res.stdout.strip() else []
    return data if isinstance(data, list) else []


def _active_start_time() -> Optional[str]:
    """Local 'YYYY-MM-DD HH:MM:SS' start of the running interval, TTL-cached."""
    now = time.monotonic()
    if now - _started_cache["at"] > STARTED_AT_TTL:
        start = None
        try:
            for entry in _timew_export_day():
                if not entry.get("end"):
                    start = rehoboam_db._parse_timew_ts(entry.get("start", ""))
                    break
        except Exception:
            pass
        _started_cache["at"] = now
        _started_cache["start"] = start
    return _started_cache["start"]


def _read_snapshot() -> Optional[dict]:
    """Live widget payload, or None when the exporter thread is absent or stale.

    The state lives in this process (rehoboam_exporter.LAST_SNAPSHOT) because
    the exporter runs as a thread here. There is no file to fall back to.
    """
    snap = rehoboam_exporter.LAST_SNAPSHOT
    if snap is None:
        return None
    if time.monotonic() - rehoboam_exporter.LAST_SNAPSHOT_AT > SNAPSHOT_MAX_AGE * 2:
        return None  # exporter thread died or wedged; do not serve stale state
    return snap


def _load_postpone_times() -> dict[int, str]:
    """Postpone-order timestamps, stored in the DB (never in the cache dir)."""
    times = rehoboam_db.get_postpone_times()
    if not times and os.path.exists(POSTPONE_TS_FILE):
        # one-time import of the pre-v3 JSON sidecar
        try:
            with open(POSTPONE_TS_FILE, encoding="utf-8") as f:
                raw = json.load(f)
            times = {int(k): str(v) for k, v in raw.items()} if isinstance(raw, dict) else {}
        except Exception:
            times = {}
        if times:
            rehoboam_db.put_postpone_times(times)
            os.replace(POSTPONE_TS_FILE, POSTPONE_TS_FILE + ".imported")
    return times


def _save_postpone_times(times: dict[int, str]) -> None:
    try:
        rehoboam_db.put_postpone_times(times)
    except Exception:
        pass  # ordering falls back to updated_at


def _remember_postponed(task_ids: list[int]) -> None:
    times = _load_postpone_times()
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    for task_id in task_ids:
        times[task_id] = now
    _save_postpone_times(times)


def _forget_postponed(task_ids: list[int]) -> None:
    times = _load_postpone_times()
    if not any(tid in times for tid in task_ids):
        return
    for tid in task_ids:
        times.pop(tid, None)
    _save_postpone_times(times)


def _fallback_live() -> dict:
    """Live payload built straight from timew when the exporter is down."""
    entries = _timew_export_day()
    tasks = [
        {
            "id": t["id"],
            "description": t["description"],
            "group": t["group_name"],
            "run_seconds": 0,
            "is_active": False,
        }
        for t in rehoboam_db.get_open_tasks()
    ]
    durations = rehoboam_db.get_durations_for_date(datetime.now().strftime("%Y-%m-%d"))
    by_id = {t["id"]: t for t in tasks}
    for tid, secs in durations.items():
        if tid in by_id:
            by_id[tid]["run_seconds"] = secs

    active_task_id = None
    started_at = None
    live_seconds = 0
    for entry in entries:
        if entry.get("end"):
            continue
        started_at = rehoboam_db._parse_timew_ts(entry.get("start", ""))
        with rehoboam_db.get_db_connection() as conn:
            active_task_id = rehoboam_db.match_task_id(conn, entry.get("annotation", ""))
        # _parse_timew_ts returns a naive UTC string (schema v2) — diff in UTC
        start_dt = _ts_utc(started_at)
        if start_dt is not None:
            live_seconds = max(
                int((datetime.now(timezone.utc) - start_dt).total_seconds()), 0
            )
        break
    if active_task_id is not None and active_task_id in by_id:
        by_id[active_task_id]["is_active"] = True
        by_id[active_task_id]["run_seconds"] += live_seconds
    return {
        "source": "timew",
        "tracking": active_task_id is not None,
        "active_task_id": active_task_id,
        "started_at": started_at,
        "elapsed_seconds": live_seconds,
        "tasks": tasks,
        "today_total_seconds": sum(durations.values()) or 0,
    }


def _live_from_snapshot(snap: dict) -> dict:
    """Live payload from a fresh exporter snapshot (+ started-at via cache)."""
    tasks = [
        {
            "id": t["id"],
            "description": t["description"],
            "group": t["group"],
            "run_seconds": int(t.get("run_seconds", 0)),
            "is_active": bool(t.get("is_active")),
        }
        for t in snap.get("tasks", [])
    ]
    active = next((t for t in tasks if t["is_active"]), None)
    elapsed = 0
    started_at = None
    if active is not None and snap.get("tracking"):
        started_at = _active_start_time()
        # started_at is a naive UTC string (schema v2) — diff in UTC, not local
        start_dt = _ts_utc(started_at)
        if start_dt is not None:
            elapsed = max(
                int((datetime.now(timezone.utc) - start_dt).total_seconds()), 0
            )
    return {
        "source": "snapshot",
        "tracking": bool(snap.get("tracking")),
        "active_task_id": snap.get("active_task_id"),
        "started_at": started_at,
        "elapsed_seconds": elapsed if active is not None else 0,
        "tasks": tasks,
        "today_total_seconds": sum(t["run_seconds"] for t in tasks),
    }


def _db() -> sqlite3.Connection:
    conn = sqlite3.connect(rehoboam_db.DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 3000;")
    return conn


def _ts_utc(text: Optional[str]) -> Optional[datetime]:
    """Naive UTC 'YYYY-MM-DD HH:MM:SS' (DB convention since schema v2) → aware."""
    if not text:
        return None
    try:
        return datetime.strptime(text, "%Y-%m-%d %H:%M:%S").replace(
            tzinfo=timezone.utc
        )
    except ValueError:
        return None


def _utc_bounds(begin_local: date, end_local: date) -> tuple[str, str]:
    """UTC string range [>= , <) covering local calendar days begin..end inclusive.

    time_entries.start stores naive UTC strings (schema v2); SQLite string
    comparison is therefore chronological, so windows must be expressed as
    UTC instants derived from the local day boundaries.
    """
    begin = datetime.combine(
        begin_local, datetime.min.time()
    ).astimezone().astimezone(timezone.utc)
    end_excl = datetime.combine(
        end_local + timedelta(days=1), datetime.min.time()
    ).astimezone().astimezone(timezone.utc)
    return (
        begin.strftime("%Y-%m-%d %H:%M:%S"),
        end_excl.strftime("%Y-%m-%d %H:%M:%S"),
    )


# ---------------------------------------------------------------------------
# endpoints
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# web app (mounted at the end of this module — see the bottom of the file)
# ---------------------------------------------------------------------------

STATIC_DIR = Path(__file__).resolve().parent / "static"

_NO_BUILD_HTML = """<!doctype html><html><body
 style="background:#1a1b26;color:#c0caf5;font-family:ui-monospace,monospace;padding:3rem">
<h1 style="color:#7aa2f7;letter-spacing:.35em">REHOBOAM</h1>
<p>The API is running, but the web build is missing.</p>
<p>Build it with:<br><code>npm --prefix rehoboam/web run build</code></p>
</body></html>"""


# ---------------------------------------------------------------------------
# mutations (the only writes the dashboard performs — same helpers as the TUI)
# ---------------------------------------------------------------------------


class GroupMove(BaseModel):
    group_name: str


class GroupVisibilityUpdate(BaseModel):
    is_hidden: bool


def _push_widget_snapshot() -> None:
    """Instant refresh after a mutation; publish_snapshot swallows its own errors."""
    rehoboam_exporter.publish_snapshot()


def _require_task(conn: sqlite3.Connection, task_id: int) -> None:
    if conn.execute(
        "SELECT 1 FROM tasks WHERE id = ?", (task_id,)
    ).fetchone() is None:
        raise HTTPException(status_code=404, detail=f"task {task_id} not found")


@app.post("/api/tasks/{task_id}/group")
def move_task(task_id: int, body: GroupMove) -> dict:
    name = body.group_name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="group_name must not be empty")
    with rehoboam_db.get_db_connection() as conn:
        _require_task(conn, task_id)
    rehoboam_db.move_task(task_id, name)
    _push_widget_snapshot()
    return {"ok": True, "task_id": task_id, "group": name}


@app.post("/api/tasks/{task_id}/done")
def complete_task(task_id: int) -> dict:
    with rehoboam_db.get_db_connection() as conn:
        _require_task(conn, task_id)
    rehoboam_db.mark_task_done(task_id)
    _push_widget_snapshot()
    return {"ok": True, "task_id": task_id}


@app.patch("/api/groups/{group_id}/visibility")
def update_group_visibility(group_id: int, body: GroupVisibilityUpdate) -> dict:
    if not rehoboam_db.set_group_board_hidden(group_id, body.is_hidden):
        raise HTTPException(status_code=404, detail=f"group {group_id} not found")
    return {"ok": True, "group_id": group_id, "is_hidden": body.is_hidden}


# ---------------------------------------------------------------------------
# batch + create mutations (board multi-select support)
# ---------------------------------------------------------------------------


class TaskCreate(BaseModel):
    group_name: str
    description: str


class TaskIds(BaseModel):
    ids: list[int]


class TaskMoveBatch(BaseModel):
    ids: list[int]
    group_name: str


def _require_tasks(conn: sqlite3.Connection, task_ids: list[int]) -> None:
    placeholders = ",".join("?" * len(task_ids))
    rows = conn.execute(
        f"SELECT id FROM tasks WHERE id IN ({placeholders})", task_ids
    ).fetchall()
    missing = set(task_ids) - {r["id"] for r in rows}
    if missing:
        raise HTTPException(
            status_code=404, detail=f"tasks not found: {sorted(missing)}"
        )


def _active_task_id() -> Optional[int]:
    """Id of the currently tracking task, best effort (None if unknown)."""
    snap = _read_snapshot()
    if snap is not None:
        active = snap.get("active_task_id")
        if isinstance(active, int):
            return active
    try:
        desc = rehoboam_db.get_timew_current_description()
        if not desc:
            return None
        with rehoboam_db.get_db_connection() as conn:
            return rehoboam_db.match_task_id(conn, desc)
    except Exception:
        return None


def _guard_not_tracked(task_ids: list[int]) -> None:
    """Refuse to delete a task that is currently being tracked: the live
    interval would lose its attribution (time_entries.task_id → NULL)."""
    active = _active_task_id()
    if active is not None and active in task_ids:
        raise HTTPException(
            status_code=409,
            detail=f"task {active} is currently being tracked — stop tracking first",
        )


def _check_batch_ids(task_ids: list[int]) -> None:
    if not task_ids:
        raise HTTPException(status_code=422, detail="ids must not be empty")
    with rehoboam_db.get_db_connection() as conn:
        _require_tasks(conn, task_ids)


@app.post("/api/tasks")
def create_task(body: TaskCreate) -> dict:
    name = body.group_name.strip()
    desc = body.description.strip()
    if not name:
        raise HTTPException(status_code=422, detail="group_name must not be empty")
    if not desc:
        raise HTTPException(status_code=422, detail="description must not be empty")
    task_id = rehoboam_db.add_task(name, desc)
    _push_widget_snapshot()
    return {"ok": True, "task_id": task_id, "group": name}


@app.post("/api/tasks/move")
def batch_move_tasks(body: TaskMoveBatch) -> dict:
    name = body.group_name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="group_name must not be empty")
    _check_batch_ids(body.ids)
    for task_id in body.ids:
        # move_task also clears is_postponed → dropping a postponed card on a
        # group column doubles as a rescue
        rehoboam_db.move_task(task_id, name)
    _forget_postponed(body.ids)
    _push_widget_snapshot()
    return {"ok": True, "moved": body.ids, "group": name}


@app.post("/api/tasks/done")
def batch_done_tasks(body: TaskIds) -> dict:
    _check_batch_ids(body.ids)
    for task_id in body.ids:
        rehoboam_db.mark_task_done(task_id)
    _forget_postponed(body.ids)
    _push_widget_snapshot()
    return {"ok": True, "done": body.ids}


@app.post("/api/tasks/delete")
def batch_delete_tasks(body: TaskIds) -> dict:
    _guard_not_tracked(body.ids)
    _check_batch_ids(body.ids)
    for task_id in body.ids:
        # time_entries.task_id is ON DELETE SET NULL: history survives as
        # unmatched, matching the TUI shelf's delete behavior
        rehoboam_db.delete_task(task_id)
    _forget_postponed(body.ids)
    _push_widget_snapshot()
    return {"ok": True, "deleted": body.ids}


@app.post("/api/tasks/postpone")
def batch_postpone_tasks(body: TaskIds) -> dict:
    _check_batch_ids(body.ids)
    for task_id in body.ids:
        # no active-task guard: the exporter auto-rescues a tracked task
        rehoboam_db.postpone_task(task_id)
    _remember_postponed(body.ids)
    _push_widget_snapshot()
    return {"ok": True, "postponed": body.ids}


@app.post("/api/tasks/unpostpone")
def batch_unpostpone_tasks(body: TaskIds) -> dict:
    _check_batch_ids(body.ids)
    for task_id in body.ids:
        rehoboam_db.unpostpone_task(task_id)
    _forget_postponed(body.ids)
    _push_widget_snapshot()
    return {"ok": True, "unpostponed": body.ids}


@app.get("/api/day")
def get_day(date: date = Query(...)) -> dict:
    """Everything that happened on one local calendar day.

    - tracked: per-task seconds from time_entries (naive UTC strings since
      schema v2 — local-day windows are derived via UTC bounds)
    - completed: tasks whose UTC updated_at falls on this day in local time
    """
    day_str = date.isoformat()

    durations = rehoboam_db.get_durations_for_date(day_str)
    with _db() as conn:
        task_rows = conn.execute(
            "SELECT t.id, t.description, g.name AS group_name "
            "FROM tasks t JOIN groups g ON g.id = t.group_id"
        ).fetchall()
        completed_rows = conn.execute(
            """
            SELECT t.id, t.description, t.group_id, t.updated_at,
                   COALESCE(SUM(e.duration_seconds), 0) AS total_seconds
            FROM tasks t
            LEFT JOIN time_entries e ON e.task_id = t.id
            WHERE t.is_done = 1
            GROUP BY t.id
            ORDER BY t.updated_at DESC
            """
        ).fetchall()
        unmatched = conn.execute(
            "SELECT COALESCE(SUM(duration_seconds), 0) AS total "
            "FROM time_entries WHERE task_id IS NULL "
            "AND start >= ? AND start < ?",
            _utc_bounds(date, date),
        ).fetchone()["total"]

    info_by_id = {r["id"]: r for r in task_rows}
    name_by_group = {
        r["id"]: r["name"]
        for r in conn.execute("SELECT id, name FROM groups").fetchall()
    }

    tracked = []
    for tid, secs in sorted(durations.items(), key=lambda kv: kv[1], reverse=True):
        info = info_by_id.get(tid)
        if info is None:
            continue
        tracked.append(
            {
                "task_id": tid,
                "description": info["description"],
                "group_name": info["group_name"],
                "seconds": int(secs),
            }
        )

    completed = []
    for r in completed_rows:
        try:
            local_dt = (
                datetime.strptime(r["updated_at"], "%Y-%m-%d %H:%M:%S")
                .replace(tzinfo=timezone.utc)
                .astimezone()
            )
        except ValueError:
            continue
        if local_dt.date() != date:
            continue
        completed.append(
            {
                "id": r["id"],
                "description": r["description"],
                "group_name": name_by_group.get(r["group_id"], "?"),
                "updated_at": r["updated_at"],
                "total_seconds": int(r["total_seconds"]),
            }
        )

    return {
        "date": day_str,
        "total_seconds": sum(durations.values()) + int(unmatched),
        "tracked": tracked,
        "completed": completed,
        "unmatched_seconds": int(unmatched),
    }


# ---------------------------------------------------------------------------
# day-level time-entry mutations (delete / edit tracked & unmatched)
# ---------------------------------------------------------------------------


class DayEntryPatch(BaseModel):
    seconds: int


def _utc_placeholder(d: date) -> tuple[str, str]:
    """Return a synthetic (start, end) pair at UTC noon of *d* for manually
    adjusted single entries.  Noon avoids midnight boundary edge-cases with
    the UTC-day window queries used by get_day / history."""
    noon = datetime.combine(d, datetime.min.time().replace(hour=12)).astimezone(
        timezone.utc
    )
    ts = noon.strftime("%Y-%m-%d %H:%M:%S")
    return ts, ts


@app.delete("/api/day/tracked/{task_id}")
def delete_day_tracked(task_id: int, date: date = Query(...)) -> dict:
    """Delete all time_entries for *task_id* on the given local calendar day."""
    lo, hi = _utc_bounds(date, date)
    with _db() as conn:
        if conn.execute("SELECT 1 FROM tasks WHERE id = ?", (task_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail=f"task {task_id} not found")
        deleted = conn.execute(
            "DELETE FROM time_entries WHERE task_id = ? AND start >= ? AND start < ?",
            (task_id, lo, hi),
        ).rowcount
        conn.commit()
    return {"ok": True, "task_id": task_id, "date": date.isoformat(), "deleted_rows": deleted}


@app.patch("/api/day/tracked/{task_id}")
def patch_day_tracked(task_id: int, body: DayEntryPatch, date: date = Query(...)) -> dict:
    """Replace all time_entries for *task_id* on a day with a single entry of *seconds*."""
    if body.seconds < 0:
        raise HTTPException(status_code=422, detail="seconds must be >= 0")
    lo, hi = _utc_bounds(date, date)
    start, end = _utc_placeholder(date)
    with _db() as conn:
        if conn.execute("SELECT 1 FROM tasks WHERE id = ?", (task_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail=f"task {task_id} not found")
        conn.execute(
            "DELETE FROM time_entries WHERE task_id = ? AND start >= ? AND start < ?",
            (task_id, lo, hi),
        )
        if body.seconds > 0:
            conn.execute(
                "INSERT OR REPLACE INTO time_entries "
                "(task_id, timew_id, start, end, duration_seconds) "
                "VALUES (?, NULL, ?, ?, ?)",
                (task_id, start, end, body.seconds),
            )
        conn.commit()
    return {"ok": True, "task_id": task_id, "date": date.isoformat(), "seconds": body.seconds}


@app.delete("/api/day/unmatched")
def delete_day_unmatched(date: date = Query(...)) -> dict:
    """Delete all unmatched (task_id IS NULL) time_entries on the given local calendar day."""
    lo, hi = _utc_bounds(date, date)
    with _db() as conn:
        deleted = conn.execute(
            "DELETE FROM time_entries WHERE task_id IS NULL AND start >= ? AND start < ?",
            (lo, hi),
        ).rowcount
        conn.commit()
    return {"ok": True, "date": date.isoformat(), "deleted_rows": deleted}


@app.patch("/api/day/unmatched")
def patch_day_unmatched(body: DayEntryPatch, date: date = Query(...)) -> dict:
    """Replace all unmatched time_entries on a day with a single entry of *seconds*."""
    if body.seconds < 0:
        raise HTTPException(status_code=422, detail="seconds must be >= 0")
    lo, hi = _utc_bounds(date, date)
    start, end = _utc_placeholder(date)
    with _db() as conn:
        conn.execute(
            "DELETE FROM time_entries WHERE task_id IS NULL AND start >= ? AND start < ?",
            (lo, hi),
        )
        if body.seconds > 0:
            conn.execute(
                "INSERT OR REPLACE INTO time_entries "
                "(task_id, timew_id, start, end, duration_seconds) "
                "VALUES (NULL, NULL, ?, ?, ?)",
                (start, end, body.seconds),
            )
        conn.commit()
    return {"ok": True, "date": date.isoformat(), "seconds": body.seconds}


@app.get("/api/live")
def get_live() -> dict:
    snap = _read_snapshot()
    return _live_from_snapshot(snap) if snap is not None else _fallback_live()


@app.get("/api/board")
def get_board() -> dict:
    today = datetime.now().strftime("%Y-%m-%d")
    day_durs = rehoboam_db.get_durations_for_date(today)
    postpone_ts = _load_postpone_times()
    with _db() as conn:
        groups = conn.execute(
            "SELECT id, name, position, is_board_hidden FROM groups ORDER BY position ASC, id ASC"
        ).fetchall()
        rows = conn.execute(
            """
            SELECT t.id, t.group_id, t.description, t.is_done, t.is_postponed,
                   t.position, t.created_at, t.updated_at,
                   COALESCE(SUM(e.duration_seconds), 0) AS total_seconds
            FROM tasks t
            LEFT JOIN time_entries e ON e.task_id = t.id
            GROUP BY t.id
            ORDER BY t.group_id, t.position ASC, t.id ASC
            """
        ).fetchall()
    return {
        "groups": [
            {
                "id": g["id"],
                "name": g["name"],
                "position": g["position"],
                "is_hidden": bool(g["is_board_hidden"]),
            }
            for g in groups
        ],
        "tasks": [
            {
                **dict(r),
                # actual postpone time (falls back to updated_at for tasks
                # postponed before the sidecar existed)
                "postponed_at": postpone_ts.get(r["id"], r["updated_at"]),
                "today_seconds": day_durs.get(r["id"], 0),
            }
            for r in rows
        ],
    }


@app.get("/api/history")
def get_history(days: int = Query(default=30, ge=1, le=365)) -> dict:
    today = datetime.now().date()
    begin = today - timedelta(days=days - 1)
    lo, hi = _utc_bounds(begin, today)
    with _db() as conn:
        rows = conn.execute(
            "SELECT date(start, 'localtime') AS d, SUM(duration_seconds) AS total "
            "FROM time_entries WHERE start >= ? AND start < ? GROUP BY d ORDER BY d",
            (lo, hi),
        ).fetchall()
    totals = {r["d"]: int(r["total"]) for r in rows}
    out = []
    cur = begin
    for _ in range(days):
        key = cur.strftime("%Y-%m-%d")
        out.append({"date": key, "total_seconds": totals.get(key, 0)})
        cur += timedelta(days=1)
    return {"days": days, "history": out}


@app.get("/api/summary")
def get_summary(
    frm: Optional[date] = Query(default=None, alias="from"),
    to: Optional[date] = Query(default=None, alias="to"),
) -> dict:
    end = to or datetime.now().date()
    begin = frm or (end - timedelta(days=6))
    lo, hi = _utc_bounds(begin, end)
    with _db() as conn:
        rows = conn.execute(
            """
            SELECT t.id, t.description, g.name AS group_name,
                   SUM(e.duration_seconds) AS total_seconds,
                   COUNT(e.id) AS intervals,
                   MIN(date(e.start, 'localtime')) AS first_entry,
                   MAX(date(e.start, 'localtime')) AS last_entry
            FROM time_entries e
            JOIN tasks t ON t.id = e.task_id
            JOIN groups g ON g.id = t.group_id
            WHERE e.start >= ? AND e.start < ?
            GROUP BY t.id
            ORDER BY total_seconds DESC
            """,
            (lo, hi),
        ).fetchall()
        unmatched = conn.execute(
            """
            SELECT COALESCE(SUM(duration_seconds), 0) AS total
            FROM time_entries
            WHERE task_id IS NULL AND start >= ? AND start < ?
            """,
            (lo, hi),
        ).fetchone()["total"]
    return {
        "from": begin.isoformat(),
        "to": end.isoformat(),
        "unmatched_seconds": int(unmatched),
        "tasks": [dict(r) for r in rows],
    }

# ---------------------------------------------------------------------------
# Habits API
# ---------------------------------------------------------------------------

class HabitCreate(BaseModel):
    id: str
    name: str
    type: str
    unit: Optional[str] = None
    target: Optional[float] = None
    color: str
    createdAt: str
    plantSpecies: Optional[str] = None

class HabitCompletionSet(BaseModel):
    value: Optional[float] = None

@app.get("/api/habits")
def get_habits():
    with _habits_db() as conn:
        rows = conn.execute("SELECT * FROM habits ORDER BY created_at ASC").fetchall()
        return [
            {
                "id": r["id"],
                "name": r["name"],
                "type": r["type"],
                "unit": r["unit"],
                "target": r["target"],
                "color": r["color"],
                "createdAt": r["created_at"],
                "plantSpecies": r["plant_species"],
            }
            for r in rows
        ]

@app.post("/api/habits")
def add_habit(req: HabitCreate):
    with _habits_db() as conn:
        conn.execute("""
            INSERT INTO habits (id, name, type, unit, target, color, created_at, plant_species)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (req.id, req.name, req.type, req.unit, req.target, req.color, req.createdAt, req.plantSpecies))
        conn.commit()
    return {"status": "ok"}

@app.delete("/api/habits/{habit_id}")
def delete_habit(habit_id: str):
    with _habits_db() as conn:
        conn.execute("DELETE FROM habits WHERE id = ?", (habit_id,))
        conn.execute("DELETE FROM habit_completions WHERE habit_id = ?", (habit_id,))
        conn.commit()
    return {"status": "ok"}

@app.get("/api/habits/{habit_id}/completions")
def get_habit_completions(habit_id: str):
    with _habits_db() as conn:
        rows = conn.execute(
            "SELECT date, value FROM habit_completions WHERE habit_id = ?",
            (habit_id,)
        ).fetchall()
        return {r["date"]: r["value"] for r in rows}

@app.post("/api/habits/{habit_id}/completions/{date}")
def set_habit_completion(habit_id: str, date: str, req: HabitCompletionSet):
    with _habits_db() as conn:
        if req.value is None or req.value == 0:
            conn.execute(
                "DELETE FROM habit_completions WHERE habit_id = ? AND date = ?",
                (habit_id, date)
            )
        else:
            conn.execute("""
                INSERT INTO habit_completions (habit_id, date, value)
                VALUES (?, ?, ?)
                ON CONFLICT(habit_id, date) DO UPDATE SET value=excluded.value
            """, (habit_id, date, req.value))
        conn.commit()
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Calendar API — atomic JSON sidecar, intentionally independent of TimeWarrior
# ---------------------------------------------------------------------------


class CalendarBlockCreate(BaseModel):
    date: str
    start_time: str
    end_date: Optional[str] = None
    end_time: str
    title: str = "(No title)"
    notes: str = ""
    group_name: str = "Calendar"
    push_to_kanban: bool = False


class CalendarBlockFromTaskCreate(BaseModel):
    task_id: int
    date: str
    start_time: str
    end_date: Optional[str] = None
    end_time: str


class CalendarBlockUpdate(BaseModel):
    date: Optional[str] = None
    start_time: Optional[str] = None
    end_date: Optional[str] = None
    end_time: Optional[str] = None
    title: Optional[str] = None
    notes: Optional[str] = None
    group_name: Optional[str] = None
    push_to_kanban: Optional[bool] = None


class CalendarSchemaSave(BaseModel):
    name: str
    week_start: str
    block_ids: list[str] = []


class CalendarSchemaApply(BaseModel):
    week_start: str


class CalendarTimerCreate(BaseModel):
    title: str
    target_at: str
    color: str = "#7aa2f7"


class CalendarTimerUpdate(BaseModel):
    title: Optional[str] = None
    target_at: Optional[str] = None
    color: Optional[str] = None


class CalendarDayNoteCreate(BaseModel):
    date: str
    text: str
    color: str = "blue"


class CalendarDayNoteUpdate(BaseModel):
    date: Optional[str] = None
    text: Optional[str] = None
    color: Optional[str] = None


def _calendar_default() -> dict[str, Any]:
    return {
        "blocks": [],
        "schemas": [],
        "timers": [],
        "quote": "",
        "quote_author": "",
        "quote_source": "",
        "quote_fetched_at": "",
    }


def _load_calendar() -> dict[str, Any]:
    stored = rehoboam_db.get_calendar_document()
    raw: Any = None
    if stored is not None:
        try:
            raw = json.loads(stored)
        except Exception:
            raw = None
    elif os.path.exists(CALENDAR_SIDECAR_FILE):
        # one-time import of the pre-v3 JSON sidecar, which lived in the cache
        # directory and was destroyed by a cache clean.
        try:
            with open(CALENDAR_SIDECAR_FILE, encoding="utf-8") as f:
                raw = json.load(f)
        except Exception:
            raw = None
        if isinstance(raw, dict):
            rehoboam_db.put_calendar_document(json.dumps(raw, ensure_ascii=False))
            try:
                os.replace(CALENDAR_SIDECAR_FILE, CALENDAR_SIDECAR_FILE + ".imported")
            except OSError:
                pass
    if not isinstance(raw, dict):
        return _calendar_default()
    data = _calendar_default()
    for key in (
        "blocks",
        "schemas",
        "timers",
        "quote",
        "quote_author",
        "quote_source",
        "quote_fetched_at",
    ):
        if key in raw:
            data[key] = raw[key]
    for key in ("blocks", "schemas", "timers"):
        if not isinstance(data[key], list):
            data[key] = []
    for key in ("quote", "quote_author", "quote_source", "quote_fetched_at"):
        if not isinstance(data[key], str):
            data[key] = ""
    return data


def _save_calendar(data: dict[str, Any]) -> None:
    """Persist the calendar document in the SQLite DB, not the cache dir."""
    rehoboam_db.put_calendar_document(json.dumps(data, ensure_ascii=False))


def _quote_is_stale(data: dict[str, Any]) -> bool:
    if not QUOTE_URL:
        return False
    if not data.get("quote"):
        return True
    fetched_at = data.get("quote_fetched_at")
    if not fetched_at:
        return True
    try:
        fetched = datetime.fromisoformat(str(fetched_at).replace("Z", "+00:00"))
        if fetched.tzinfo is None:
            fetched = fetched.replace(tzinfo=timezone.utc)
        age = (datetime.now(timezone.utc) - fetched).total_seconds()
    except (TypeError, ValueError):
        return True
    return age >= QUOTE_REFRESH_SECONDS


def _fetch_quote_of_the_day() -> Optional[dict[str, str]]:
    if not QUOTE_URL:
        return None
    request = urllib.request.Request(
        QUOTE_URL,
        headers={
            "Accept": "application/json",
            "User-Agent": "rehoboam-dashboard/1.0",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=6) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except Exception:
        return None

    if isinstance(payload, list):
        item = payload[0] if payload else None
    else:
        item = payload
    if not isinstance(item, dict):
        return None

    text = str(
        item.get("q") or item.get("quote") or item.get("content") or ""
    ).strip()
    author = str(item.get("a") or item.get("author") or "").strip()
    if not text:
        return None
    return {"quote": text, "quote_author": author}


def _refresh_quote_worker() -> None:
    global _quote_refreshing
    try:
        result = _fetch_quote_of_the_day()
        if result:
            with _calendar_lock:
                data = _load_calendar()
                data["quote"] = result["quote"]
                data["quote_author"] = result["quote_author"]
                data["quote_source"] = QUOTE_URL
                data["quote_fetched_at"] = _calendar_now_iso()
                _save_calendar(data)
    finally:
        with _calendar_lock:
            _quote_refreshing = False


def _maybe_refresh_quote() -> None:
    global _quote_refreshing, _quote_last_attempt
    with _calendar_lock:
        if _quote_refreshing:
            return
        data = _load_calendar()
        if not _quote_is_stale(data):
            return
        now = time.monotonic()
        if now - _quote_last_attempt < QUOTE_RETRY_SECONDS:
            return
        _quote_last_attempt = now
        _quote_refreshing = True
    threading.Thread(target=_refresh_quote_worker, daemon=True).start()


def _calendar_date(value: Any) -> Optional[date]:
    try:
        return date.fromisoformat(str(value))
    except Exception:
        return None


def _require_calendar_date(value: Any) -> date:
    parsed = _calendar_date(value)
    if parsed is None:
        raise HTTPException(status_code=422, detail=f"invalid date: {value!r}")
    return parsed


def _calendar_minutes(value: Any) -> int:
    try:
        raw = str(value).strip()
        hours_text, minutes_text = raw.split(":")
        hours = int(hours_text)
        minutes = int(minutes_text)
    except Exception:
        raise HTTPException(status_code=422, detail=f"invalid time: {value!r}")
    if (
        hours < 0
        or hours > 24
        or minutes < 0
        or minutes > 59
        or (hours == 24 and minutes != 0)
    ):
        raise HTTPException(status_code=422, detail=f"invalid time: {value!r}")
    return hours * 60 + minutes


def _calendar_format_minutes(total: int) -> str:
    if total >= 24 * 60:
        return "24:00"
    return f"{total // 60:02d}:{total % 60:02d}"


def _calendar_normalize_time(value: Any) -> str:
    return _calendar_format_minutes(_calendar_minutes(value))


def _calendar_block_end_date(block: dict[str, Any]) -> Optional[date]:
    parsed = _calendar_date(block.get("end_date"))
    if parsed is not None:
        return parsed
    return _calendar_date(block.get("date"))


def _calendar_absolute_minutes(day: date, time_value: Any) -> int:
    return day.toordinal() * 24 * 60 + _calendar_minutes(time_value)


def _validate_calendar_span(
    start_day: date, start_time: str, end_day: date, end_time: str
) -> None:
    if end_day < start_day:
        raise HTTPException(
            status_code=422,
            detail="end_date must not be before date",
        )
    start = _calendar_absolute_minutes(start_day, start_time)
    end = _calendar_absolute_minutes(end_day, end_time)
    if end - start < 15:
        raise HTTPException(
            status_code=422,
            detail="end must be at least 15 minutes after start",
        )


def _calendar_title(value: Any) -> str:
    text = str(value or "").strip()
    return text or "(No title)"


def _calendar_group(value: Any) -> str:
    text = str(value or "").strip()
    return text or "Calendar"


def _calendar_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


_DAY_NOTE_COLORS = set(rehoboam_db.CALENDAR_DAY_NOTE_COLORS)


def _day_note_text(value: Any) -> str:
    if value is None:
        raise HTTPException(status_code=422, detail="note text must not be empty")
    text = str(value).strip()
    if not text:
        raise HTTPException(status_code=422, detail="note text must not be empty")
    return text


def _day_note_color(value: Any) -> str:
    if value is None:
        raise HTTPException(status_code=422, detail="invalid note color: None")
    color = str(value).strip().lower()
    if color not in _DAY_NOTE_COLORS:
        raise HTTPException(status_code=422, detail=f"invalid note color: {value!r}")
    return color


def _validate_iso_datetime(value: Any) -> str:
    raw = str(value or "").strip()
    if not raw:
        raise HTTPException(status_code=422, detail="target_at must not be empty")
    try:
        datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=422, detail=f"invalid target_at: {raw!r}")
    return raw


def _new_calendar_block(
    *,
    block_date: date,
    start_time: str,
    end_time: str,
    title: str,
    notes: str,
    group_name: str,
    end_date: Optional[date] = None,
    board_task_id: Optional[int] = None,
) -> dict[str, Any]:
    now = _calendar_now_iso()
    return {
        "id": uuid.uuid4().hex,
        "date": block_date.isoformat(),
        "start_time": start_time,
        "end_date": (end_date or block_date).isoformat(),
        "end_time": end_time,
        "title": _calendar_title(title),
        "notes": str(notes or ""),
        "group_name": _calendar_group(group_name),
        "board_task_id": board_task_id,
        "created_at": now,
        "updated_at": now,
    }


def _push_calendar_block_to_kanban(block: dict[str, Any]) -> None:
    rehoboam_db.init_db()
    task_id = rehoboam_db.add_task(
        _calendar_group(block.get("group_name")),
        _calendar_title(block.get("title")),
    )
    block["board_task_id"] = int(task_id)
    _push_widget_snapshot()


def _sync_calendar_block_to_kanban(block: dict[str, Any]) -> None:
    try:
        task_id = int(block.get("board_task_id"))
    except (TypeError, ValueError):
        return
    with rehoboam_db.get_db_connection() as conn:
        row = conn.execute(
            "SELECT t.description, g.name AS group_name "
            "FROM tasks t JOIN groups g ON g.id = t.group_id "
            "WHERE t.id = ? AND t.is_done = 0",
            (task_id,),
        ).fetchone()
    if row is None:
        return
    if row["description"] != block.get("title"):
        rehoboam_db.edit_task_text(task_id, _calendar_title(block.get("title")))
    if row["group_name"] != _calendar_group(block.get("group_name")):
        rehoboam_db.move_task(task_id, _calendar_group(block.get("group_name")))
    _push_widget_snapshot()


def _prune_calendar_blocks(data: dict[str, Any]) -> bool:
    linked: set[int] = set()
    for block in data["blocks"]:
        if not isinstance(block, dict):
            continue
        value = block.get("board_task_id")
        if value is None:
            continue
        try:
            linked.add(int(value))
        except (TypeError, ValueError):
            continue
    if not linked:
        return False
    # Keep blocks for completed tasks too: they are the calendar history of
    # actions taken. Only drop blocks whose linked task was deleted.
    with _db() as conn:
        rows = conn.execute("SELECT id FROM tasks").fetchall()
    existing = {int(row["id"]) for row in rows}
    kept: list[dict[str, Any]] = []
    for block in data["blocks"]:
        if not isinstance(block, dict):
            continue
        value = block.get("board_task_id")
        if value is None:
            kept.append(block)
            continue
        try:
            if int(value) in existing:
                kept.append(block)
        except (TypeError, ValueError):
            kept.append(block)
    if len(kept) == len(data["blocks"]):
        return False
    data["blocks"] = kept
    return True


def _annotate_calendar_done(blocks: list[dict[str, Any]]) -> None:
    """Expose whether each block's linked task is done (transient, never saved)."""
    linked: set[int] = set()
    for block in blocks:
        if not isinstance(block, dict):
            continue
        value = block.get("board_task_id")
        if value is None:
            continue
        try:
            linked.add(int(value))
        except (TypeError, ValueError):
            continue
    done: dict[int, bool] = {}
    if linked:
        placeholders = ",".join("?" * len(linked))
        with _db() as conn:
            rows = conn.execute(
                f"SELECT id, is_done FROM tasks WHERE id IN ({placeholders})",
                sorted(linked),
            ).fetchall()
        done = {int(row["id"]): bool(row["is_done"]) for row in rows}
    for block in blocks:
        if not isinstance(block, dict):
            continue
        value = block.get("board_task_id")
        try:
            block["is_done"] = (
                done.get(int(value), False) if value is not None else False
            )
        except (TypeError, ValueError):
            block["is_done"] = False


def _calendar_blocks_in_range(
    blocks: list[dict[str, Any]], begin: date, end: date
) -> list[dict[str, Any]]:
    range_start = _calendar_absolute_minutes(begin, "00:00")
    range_end = _calendar_absolute_minutes(end + timedelta(days=1), "00:00")
    selected = []
    for block in blocks:
        if not isinstance(block, dict):
            continue
        block_day = _calendar_date(block.get("date"))
        block_end_day = _calendar_block_end_date(block)
        if block_day is None or block_end_day is None:
            continue
        try:
            block_start = _calendar_absolute_minutes(
                block_day, block.get("start_time")
            )
            block_end = _calendar_absolute_minutes(
                block_end_day, block.get("end_time")
            )
        except HTTPException:
            continue
        if block_start < range_end and block_end > range_start:
            selected.append(block)
    return sorted(
        selected,
        key=lambda b: (
            str(b.get("date", "")),
            _calendar_minutes(b.get("start_time")),
        ),
    )


def _find_calendar_block(
    data: dict[str, Any], block_id: str
) -> dict[str, Any]:
    for block in data["blocks"]:
        if isinstance(block, dict) and block.get("id") == block_id:
            return block
    raise HTTPException(status_code=404, detail=f"calendar block {block_id} not found")


def _find_calendar_block_by_task(
    data: dict[str, Any], task_id: int
) -> Optional[dict[str, Any]]:
    for block in data["blocks"]:
        if not isinstance(block, dict):
            continue
        try:
            if int(block.get("board_task_id")) == task_id:
                return block
        except (TypeError, ValueError):
            continue
    return None


@app.get("/api/calendar")
def get_calendar(
    frm: Optional[date] = Query(default=None, alias="from"),
    to: Optional[date] = Query(default=None, alias="to"),
) -> dict:
    end = to or datetime.now().date()
    begin = frm or (end - timedelta(days=6))
    _maybe_refresh_quote()
    with _calendar_lock:
        data = _load_calendar()
        if _prune_calendar_blocks(data):
            _save_calendar(data)
        blocks = _calendar_blocks_in_range(data["blocks"], begin, end)
        _annotate_calendar_done(blocks)
    day_notes = rehoboam_db.list_calendar_day_notes(
        begin.isoformat(), end.isoformat()
    )
    return {
        "blocks": blocks,
        "day_notes": day_notes,
        "schemas": data["schemas"],
        "timers": data["timers"],
        "quote": data["quote"],
        "quote_author": data["quote_author"],
        "quote_source": data["quote_source"],
        "quote_fetched_at": data["quote_fetched_at"],
    }


@app.get("/api/calendar/meta")
def get_calendar_meta() -> dict:
    _maybe_refresh_quote()
    with _calendar_lock:
        data = _load_calendar()
        return {
            "timers": data["timers"],
            "quote": {
                "text": data["quote"],
                "author": data["quote_author"],
                "source": data["quote_source"],
                "fetched_at": data["quote_fetched_at"] or None,
            },
        }


@app.post("/api/calendar/blocks")
def create_calendar_block(body: CalendarBlockCreate) -> dict:
    block_day = _require_calendar_date(body.date)
    end_day = (
        _require_calendar_date(body.end_date) if body.end_date else block_day
    )
    start_time = _calendar_normalize_time(body.start_time)
    end_time = _calendar_normalize_time(body.end_time)
    _validate_calendar_span(block_day, start_time, end_day, end_time)
    with _calendar_lock:
        data = _load_calendar()
        block = _new_calendar_block(
            block_date=block_day,
            start_time=start_time,
            end_date=end_day,
            end_time=end_time,
            title=body.title,
            notes=body.notes,
            group_name=body.group_name,
        )
        if body.push_to_kanban:
            _push_calendar_block_to_kanban(block)
        data["blocks"].append(block)
        _save_calendar(data)
    return {"block": block}


@app.post("/api/calendar/blocks/from-task")
def create_calendar_block_from_task(body: CalendarBlockFromTaskCreate) -> dict:
    block_day = _require_calendar_date(body.date)
    end_day = (
        _require_calendar_date(body.end_date) if body.end_date else block_day
    )
    start_time = _calendar_normalize_time(body.start_time)
    end_time = _calendar_normalize_time(body.end_time)
    _validate_calendar_span(block_day, start_time, end_day, end_time)
    with _calendar_lock:
        with _db() as conn:
            task = conn.execute(
                "SELECT t.description, t.is_done, g.name AS group_name "
                "FROM tasks t JOIN groups g ON g.id = t.group_id "
                "WHERE t.id = ?",
                (body.task_id,),
            ).fetchone()
        if task is None:
            raise HTTPException(
                status_code=404, detail=f"task {body.task_id} not found"
            )
        if task["is_done"]:
            raise HTTPException(
                status_code=409, detail=f"task {body.task_id} is already done"
            )
        data = _load_calendar()
        block = _find_calendar_block_by_task(data, body.task_id)
        created = block is None
        if block is None:
            block = _new_calendar_block(
                block_date=block_day,
                start_time=start_time,
                end_date=end_day,
                end_time=end_time,
                title=task["description"],
                notes="",
                group_name=task["group_name"],
                board_task_id=body.task_id,
            )
            data["blocks"].append(block)
        else:
            block["date"] = block_day.isoformat()
            block["start_time"] = start_time
            block["end_date"] = end_day.isoformat()
            block["end_time"] = end_time
            block["title"] = _calendar_title(task["description"])
            block["group_name"] = _calendar_group(task["group_name"])
            block["updated_at"] = _calendar_now_iso()
        _save_calendar(data)
    return {"block": block, "created": created}


@app.put("/api/calendar/blocks/{block_id}")
def update_calendar_block(block_id: str, body: CalendarBlockUpdate) -> dict:
    fields = body.model_dump(exclude_unset=True)
    with _calendar_lock:
        data = _load_calendar()
        block = _find_calendar_block(data, block_id)

        old_day = _calendar_date(block.get("date"))
        old_end_day = _calendar_block_end_date(block)
        if "date" in fields:
            new_day = _require_calendar_date(fields["date"])
            if (
                "end_date" not in fields
                and old_day is not None
                and old_end_day is not None
            ):
                block["end_date"] = (
                    old_end_day + (new_day - old_day)
                ).isoformat()
            block["date"] = new_day.isoformat()
        if "start_time" in fields:
            block["start_time"] = _calendar_normalize_time(fields["start_time"])
        if "end_date" in fields:
            raw_end_day = fields["end_date"]
            block["end_date"] = (
                _require_calendar_date(raw_end_day).isoformat()
                if raw_end_day
                else str(block.get("date"))
            )
        if "end_time" in fields:
            block["end_time"] = _calendar_normalize_time(fields["end_time"])
        block_day = _require_calendar_date(block.get("date"))
        block_end_day = _calendar_block_end_date(block)
        if block_end_day is None:
            block_end_day = block_day
        _validate_calendar_span(
            block_day,
            block["start_time"],
            block_end_day,
            block["end_time"],
        )

        if "title" in fields:
            block["title"] = _calendar_title(fields["title"])
        if "notes" in fields:
            block["notes"] = str(fields["notes"] or "")
        if "group_name" in fields:
            block["group_name"] = _calendar_group(fields["group_name"])

        if fields.get("push_to_kanban") and block.get("board_task_id") is None:
            _push_calendar_block_to_kanban(block)
        elif block.get("board_task_id") is not None and (
            "title" in fields or "group_name" in fields
        ):
            _sync_calendar_block_to_kanban(block)

        block["updated_at"] = _calendar_now_iso()
        _save_calendar(data)
        _annotate_calendar_done([block])
    return {"block": block}


@app.delete("/api/calendar/blocks/{block_id}")
def delete_calendar_block(block_id: str) -> dict:
    with _calendar_lock:
        data = _load_calendar()
        _find_calendar_block(data, block_id)
        data["blocks"] = [
            block
            for block in data["blocks"]
            if not (isinstance(block, dict) and block.get("id") == block_id)
        ]
        _save_calendar(data)
    return {"ok": True, "deleted": block_id}


@app.post("/api/calendar/schemas")
def create_calendar_schema(body: CalendarSchemaSave) -> dict:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="schema name must not be empty")
    week_start = _require_calendar_date(body.week_start)
    week_end = week_start + timedelta(days=6)
    selected_ids = set(body.block_ids)
    with _calendar_lock:
        data = _load_calendar()
        chosen: list[dict[str, Any]] = []
        for block in data["blocks"]:
            if not isinstance(block, dict) or block.get("id") not in selected_ids:
                continue
            block_day = _calendar_date(block.get("date"))
            if block_day is not None and week_start <= block_day <= week_end:
                chosen.append(block)
        chosen.sort(
            key=lambda b: (
                (_calendar_date(b.get("date")) - week_start).days,  # type: ignore[operator]
                _calendar_minutes(b.get("start_time")),
            )
        )
        items = [
            {
                "day_offset": (_calendar_date(block.get("date")) - week_start).days,
                "end_day_offset": (
                    (
                        _calendar_block_end_date(block)
                        or _calendar_date(block.get("date"))
                    )
                    - week_start
                ).days,
                "start_time": block.get("start_time"),
                "end_time": block.get("end_time"),
                "title": _calendar_title(block.get("title")),
                "notes": str(block.get("notes") or ""),
                "group_name": _calendar_group(block.get("group_name")),
            }
            for block in chosen
        ]
        if not items:
            raise HTTPException(
                status_code=422, detail="select at least one task in the active week"
            )
        schema = {
            "id": uuid.uuid4().hex,
            "name": name,
            "created_at": _calendar_now_iso(),
            "items": items,
        }
        data["schemas"].append(schema)
        _save_calendar(data)
    return {"schema": schema}


@app.delete("/api/calendar/schemas/{schema_id}")
def delete_calendar_schema(schema_id: str) -> dict:
    with _calendar_lock:
        data = _load_calendar()
        before = len(data["schemas"])
        data["schemas"] = [
            schema
            for schema in data["schemas"]
            if not (isinstance(schema, dict) and schema.get("id") == schema_id)
        ]
        if len(data["schemas"]) == before:
            raise HTTPException(
                status_code=404, detail=f"calendar schema {schema_id} not found"
            )
        _save_calendar(data)
    return {"ok": True, "deleted": schema_id}


@app.post("/api/calendar/schemas/{schema_id}/apply")
def apply_calendar_schema(schema_id: str, body: CalendarSchemaApply) -> dict:
    week_start = _require_calendar_date(body.week_start)
    week_end = week_start + timedelta(days=6)
    with _calendar_lock:
        data = _load_calendar()
        schema = next(
            (
                item
                for item in data["schemas"]
                if isinstance(item, dict) and item.get("id") == schema_id
            ),
            None,
        )
        if schema is None:
            raise HTTPException(
                status_code=404, detail=f"calendar schema {schema_id} not found"
            )
        for item in schema.get("items", []):
            if not isinstance(item, dict):
                continue
            try:
                offset = max(0, min(6, int(item.get("day_offset", 0))))
            except (TypeError, ValueError):
                offset = 0
            try:
                end_offset = max(offset, int(item.get("end_day_offset", offset)))
            except (TypeError, ValueError):
                end_offset = offset
            start_day = week_start + timedelta(days=offset)
            end_day = week_start + timedelta(days=end_offset)
            start_time = _calendar_normalize_time(item.get("start_time"))
            end_time = _calendar_normalize_time(item.get("end_time"))
            _validate_calendar_span(start_day, start_time, end_day, end_time)
            data["blocks"].append(
                _new_calendar_block(
                    block_date=start_day,
                    start_time=start_time,
                    end_date=end_day,
                    end_time=end_time,
                    title=item.get("title", "(No title)"),
                    notes=item.get("notes", ""),
                    group_name=item.get("group_name", "Calendar"),
                    board_task_id=None,
                )
            )
        _save_calendar(data)
        blocks = _calendar_blocks_in_range(data["blocks"], week_start, week_end)
    return {"blocks": blocks}


@app.post("/api/calendar/timers")
def create_calendar_timer(body: CalendarTimerCreate) -> dict:
    title = body.title.strip() or "Untitled"
    target_at = _validate_iso_datetime(body.target_at)
    timer = {
        "id": uuid.uuid4().hex,
        "title": title,
        "target_at": target_at,
        "created_at": _calendar_now_iso(),
        "color": body.color or "#7aa2f7",
    }
    with _calendar_lock:
        data = _load_calendar()
        data["timers"].append(timer)
        _save_calendar(data)
    return {"timer": timer}


@app.put("/api/calendar/timers/{timer_id}")
def update_calendar_timer(timer_id: str, body: CalendarTimerUpdate) -> dict:
    fields = body.model_dump(exclude_unset=True)
    with _calendar_lock:
        data = _load_calendar()
        timer = next(
            (
                item
                for item in data["timers"]
                if isinstance(item, dict) and item.get("id") == timer_id
            ),
            None,
        )
        if timer is None:
            raise HTTPException(
                status_code=404, detail=f"calendar timer {timer_id} not found"
            )
        if "title" in fields:
            timer["title"] = str(fields["title"] or "").strip() or "Untitled"
        if "target_at" in fields:
            timer["target_at"] = _validate_iso_datetime(fields["target_at"])
        if "color" in fields:
            timer["color"] = fields["color"] or timer.get("color", "#7aa2f7")
        _save_calendar(data)
    return {"timer": timer}


@app.delete("/api/calendar/timers/{timer_id}")
def delete_calendar_timer(timer_id: str) -> dict:
    with _calendar_lock:
        data = _load_calendar()
        before = len(data["timers"])
        data["timers"] = [
            timer
            for timer in data["timers"]
            if not (isinstance(timer, dict) and timer.get("id") == timer_id)
        ]
        if len(data["timers"]) == before:
            raise HTTPException(
                status_code=404, detail=f"calendar timer {timer_id} not found"
            )
        _save_calendar(data)
    return {"ok": True, "deleted": timer_id}


@app.get("/api/calendar/notes")
def list_calendar_notes(
    frm: Optional[date] = Query(default=None, alias="from"),
    to: Optional[date] = Query(default=None, alias="to"),
) -> dict:
    notes = rehoboam_db.list_calendar_day_notes(
        frm.isoformat() if frm else None,
        to.isoformat() if to else None,
    )
    return {"notes": notes}


@app.post("/api/calendar/notes")
def create_calendar_note(body: CalendarDayNoteCreate) -> dict:
    note_day = _require_calendar_date(body.date).isoformat()
    text = _day_note_text(body.text)
    color = _day_note_color(body.color)
    note = rehoboam_db.create_calendar_day_note(note_day, text, color)
    return {"note": note}


@app.patch("/api/calendar/notes/{note_id}")
@app.put("/api/calendar/notes/{note_id}")
def update_calendar_note(note_id: str, body: CalendarDayNoteUpdate) -> dict:
    fields = body.model_dump(exclude_unset=True)
    next_date = (
        _require_calendar_date(fields["date"]).isoformat()
        if "date" in fields
        else None
    )
    next_text = _day_note_text(fields["text"]) if "text" in fields else None
    next_color = _day_note_color(fields["color"]) if "color" in fields else None
    note = rehoboam_db.update_calendar_day_note(
        note_id,
        text=next_text,
        color=next_color,
        date_str=next_date,
    )
    if note is None:
        raise HTTPException(
            status_code=404, detail=f"calendar day note {note_id} not found"
        )
    return {"note": note}


@app.delete("/api/calendar/notes/{note_id}")
def delete_calendar_note(note_id: str) -> dict:
    if not rehoboam_db.delete_calendar_day_note(note_id):
        raise HTTPException(
            status_code=404, detail=f"calendar day note {note_id} not found"
        )
    return {"ok": True, "deleted": note_id}


# ---------------------------------------------------------------------------
# widget API — the only transport the Plasma plasmoid uses.
#
# Replaces `cat ~/.cache/rehoboam_widget.json` and the `python3
# rehoboam_config.py <verb>` shell-outs, one per plasmoid action. Every handler
# calls the same rehoboam_db / rehoboam_config helpers the TUI and the old
# helper CLI used, so there is still exactly one writer.
# ---------------------------------------------------------------------------

widget = APIRouter(prefix="/api/widget", tags=["widget"])


@widget.get("/state")
def widget_state() -> dict:
    """The payload the plasmoid eye renders. Same shape as the old snapshot."""
    snap = _read_snapshot()
    if snap is not None:
        return snap
    # No exporter thread (or it wedged): build one payload synchronously.
    try:
        return rehoboam_exporter.build_snapshot()
    except Exception as exc:
        return rehoboam_exporter.build_payload([], None, {}, False, error=str(exc))


@widget.get("/list")
def widget_list() -> dict:
    return rehoboam_config.list_board()


@widget.post("/config")
def widget_config(key: str, value: str = "") -> dict:
    rehoboam_config.set_config(key, value)
    return {"ok": True}


@widget.post("/timew/config")
def widget_timew_config(key: str, value: str) -> dict:
    rehoboam_config.set_timew_config(key, value)
    return {"ok": True}


@widget.post("/timew/start")
def widget_timew_start(group: str, task: str) -> dict:
    rehoboam_config.timew_start(group, task)
    return {"ok": True}


@widget.post("/timew/switch")
def widget_timew_switch(group: str, task: str) -> dict:
    rehoboam_config.timew_switch(group, task)
    return {"ok": True}


@widget.post("/timew/stop")
def widget_timew_stop() -> dict:
    rehoboam_config.timew_stop()
    rehoboam_exporter.publish_snapshot()
    return {"ok": True}


@widget.post("/tasks")
def widget_add_task(group: str, title: str) -> dict:
    rehoboam_config.add_task(group, title)
    return {"ok": True}


@widget.post("/tasks/{task_id}/done")
def widget_task_done(task_id: int) -> dict:
    rehoboam_config.task_done(task_id)
    return {"ok": True}


@widget.post("/tasks/{task_id}/postpone")
def widget_task_postpone(task_id: int) -> dict:
    rehoboam_config.task_postpone(task_id)
    return {"ok": True}


@widget.post("/tasks/{task_id}/unpostpone")
def widget_task_unpostpone(task_id: int) -> dict:
    rehoboam_config.task_unpostpone(task_id)
    return {"ok": True}


@widget.post("/tasks/{task_id}/group")
def widget_task_move(task_id: int, group: str) -> dict:
    rehoboam_config.task_move(task_id, group)
    return {"ok": True}


@widget.post("/tasks/{task_id}/title")
def widget_task_rename(task_id: int, title: str) -> dict:
    rehoboam_config.task_rename(task_id, title)
    return {"ok": True}


@widget.delete("/tasks/{task_id}")
def widget_task_delete(task_id: int) -> dict:
    rehoboam_config.task_delete(task_id)
    return {"ok": True}


app.include_router(widget)


# ---------------------------------------------------------------------------
# SPA mount — MUST stay last. FastAPI matches routes in registration order, so
# anything registered after this is shadowed by the static mount at "/".
# Starlette's StaticFiles resolves and confines paths itself, so there is no
# traversal surface here (unlike a hand-rolled {path:path} catch-all).
# ---------------------------------------------------------------------------

if STATIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="web")
else:

    @app.get("/", include_in_schema=False)
    def index_no_build() -> HTMLResponse:
        return HTMLResponse(_NO_BUILD_HTML, status_code=503)
