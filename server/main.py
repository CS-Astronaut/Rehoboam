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
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel

_HERE = Path(__file__).resolve()


def _find_rehoboam_src() -> Path:
    """REHOBOAM_SRC env wins; otherwise probes likely sibling locations."""
    env = os.environ.get("REHOBOAM_SRC")
    if env:
        return Path(env)
    candidates = [
        _HERE.parents[1] / "rehoboam",  # ../rehoboam next to this repo
        _HERE.parent / "rehoboam",  # vendored copy
        Path.home() / ".local/share/rehoboam",  # installer layout
    ]
    for cand in candidates:
        if (cand / "rehoboam_db.py").is_file():
            return cand
    raise FileNotFoundError(
        "rehoboam_db.py not found — set REHOBOAM_SRC to the rehoboam checkout"
    )


sys.path.insert(0, str(_find_rehoboam_src()))

import rehoboam_db  # noqa: E402  (resolves REHOBOAM_DB_PATH from ~/.config/rehoboam/config)

SNAPSHOT_FILE = os.path.expanduser("~/.cache/rehoboam_widget.json")
SNAPSHOT_MAX_AGE = 5  # seconds before the snapshot is considered stale
# postpone timestamps sidecar: task_id -> UTC "YYYY-MM-DD HH:MM:SS" (same
# naive-UTC format as tasks.updated_at). tasks.updated_at is bumped by
# postpone_task but also by later description edits, so this sidecar is what
# lets the board order the postponed stack by actual postpone time.
POSTPONE_TS_FILE = os.path.expanduser("~/.cache/rehoboam_postponed.json")
STARTED_AT_TTL = 10  # seconds to cache the timew export used for started_at

app = FastAPI(title="rehoboam-front API", docs_url="/api/docs")

HABITS_DB_PATH = os.path.expanduser("~/.config/rehoboam/habits.db")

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

_init_habits_db()

def _habits_db() -> sqlite3.Connection:
    conn = sqlite3.connect(HABITS_DB_PATH)
    conn.row_factory = sqlite3.Row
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
    """Returns the widget snapshot if present and fresh, else None."""
    try:
        age = time.time() - os.path.getmtime(SNAPSHOT_FILE)
        if age > SNAPSHOT_MAX_AGE:
            return None
        with open(SNAPSHOT_FILE, encoding="utf-8") as f:
            snap = json.load(f)
        ts = datetime.strptime(snap.get("timestamp", ""), "%Y-%m-%dT%H:%M:%S")
        if abs((datetime.now() - ts).total_seconds()) > SNAPSHOT_MAX_AGE * 2:
            return None
        return snap
    except Exception:
        return None


def _load_postpone_times() -> dict[int, str]:
    try:
        with open(POSTPONE_TS_FILE, encoding="utf-8") as f:
            raw = json.load(f)
        return (
            {int(k): str(v) for k, v in raw.items()}
            if isinstance(raw, dict)
            else {}
        )
    except Exception:
        return {}


def _save_postpone_times(times: dict[int, str]) -> None:
    try:
        tmp = POSTPONE_TS_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({str(k): v for k, v in sorted(times.items())}, f)
        os.replace(tmp, POSTPONE_TS_FILE)
    except Exception:
        pass  # best-effort sidecar; ordering falls back to updated_at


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
# placeholder pages (the dashboard UI lives on the Vite server, :5173 in dev)
# ---------------------------------------------------------------------------

_FAVICON_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<circle cx="16" cy="16" r="15" fill="#1a1b26"/>
<circle cx="16" cy="16" r="11" fill="none" stroke="#7aa2f7" stroke-width="2"/>
<circle cx="16" cy="16" r="5" fill="#7dcfff"/>
</svg>"""

_INDEX_HTML = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>REHOBOAM — API</title>
<style>
  body { margin:0; height:100vh; display:grid; place-items:center;
         background:#1a1b26; color:#c0caf5;
         font-family:ui-monospace,Menlo,Consolas,monospace; }
  .card { text-align:center; border:1px solid #2f334d; background:#1f2335;
          padding:2.5rem 3rem; border-radius:12px; }
  h1 { letter-spacing:.35em; color:#7aa2f7; font-size:1rem; margin:0 0 1rem; }
  p { color:#565f89; font-size:.8rem; margin:.4rem 0; }
  a { color:#7dcfff; text-decoration:none; }
  a:hover { text-decoration:underline; }
</style>
</head>
<body>
<div class="card">
  <h1>REHOBOAM</h1>
  <p style="color:#9ece6a">● API is running</p>
  <p><a href="/api/docs">API docs</a></p>
  <p>dashboard UI: <a href="http://localhost:5173">localhost:5173</a> (npm run web)</p>
</div>
</body>
</html>"""


@app.get("/", include_in_schema=False)
def index() -> HTMLResponse:
    return HTMLResponse(_INDEX_HTML)


@app.get("/favicon.ico", include_in_schema=False)
def favicon() -> Response:
    return Response(content=_FAVICON_SVG, media_type="image/svg+xml")


# ---------------------------------------------------------------------------
# mutations (the only writes the dashboard performs — same helpers as the TUI)
# ---------------------------------------------------------------------------


class GroupMove(BaseModel):
    group_name: str


def _push_widget_snapshot() -> None:
    """Best-effort instant refresh of the HAL-Octopus snapshot after a move."""
    try:
        from rehoboam_exporter import publish_snapshot

        publish_snapshot()
    except Exception:
        pass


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
            "SELECT id, name, position FROM groups ORDER BY position ASC, id ASC"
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
        "groups": [dict(g) for g in groups],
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
