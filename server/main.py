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


# --- insight thresholds (tunable knobs for /api/analytics) -------------------
UNMATCHED_SHARE_WARN = 0.10    # ≥10% unmatched tracked time → warn highlight
QUIET_DAYS_WARN = 3            # ≥3 consecutive days without tracking → warn
SPIKE_MULTIPLIER = 1.8         # day ≥1.8× the active-day mean → info spike
SPIKE_MIN_ACTIVE_DAYS = 5      # need enough active days for a fair mean
NEGLECT_MIN_ALLTIME = 3600     # only flag groups with ≥1h lifetime tracked
NEGLECT_WINDOW_DAYS = 14       # neglect check only runs for windows ≥14d
VELOCITY_MIN_WEEKS = 8         # completed-per-week chart span, in weeks
VELOCITY_MAX_WEEKS = 26
HIGHLIGHTS_MAX = 4             # cap on insight rows returned


def _human_secs(seconds: float) -> str:
    """Compact '45m' / '3.4h' / '12h' formatting for narrative text."""
    s = int(max(0, round(seconds)))
    if s < 3600:
        return f"{s // 60}m"
    h = s / 3600
    return f"{h:.1f}h" if h < 10 else f"{round(h)}h"


@app.get("/api/analytics")
def get_analytics(days: int = Query(default=30, ge=7, le=365)) -> dict:
    """Aggregated analytics bundle for the Analytics tab.

    Windows: profiles/punchcard/cumulative/group_balance/kpi cover the last
    `days` days inclusive of today; `kpi.prev_*` and group_balance.previous
    cover the equal-length window right before it. Velocity spans
    clamp(ceil(days/7), VELOCITY_MIN_WEEKS..VELOCITY_MAX_WEEKS) Saturday-start
    weeks; completions and lead_times are scoped to the window; the
    leaderboard merges top window and top all-time rows (the UI picks which
    metric to show); aging open tasks stay all-time. `week_days` is a fixed
    last-7-local-days hour grid that ignores the selector entirely.

    `highlights` emits at most HIGHLIGHTS_MAX narrative rows ranked
    warn → info → good; thresholds are the module-level constants above.
    """
    end = datetime.now().date()
    start = end - timedelta(days=days - 1)
    prev_start = start - timedelta(days=days)
    prev_end = start - timedelta(days=1)

    def group_totals(frm: date, to: date) -> list[dict]:
        lo, hi = _utc_bounds(frm, to)
        with _db() as conn:
            matched = conn.execute(
                """
                SELECT g.name AS group_name, SUM(e.duration_seconds) AS total
                FROM time_entries e
                JOIN tasks t ON t.id = e.task_id
                JOIN groups g ON g.id = t.group_id
                WHERE e.start >= ? AND e.start < ?
                GROUP BY g.name
                """,
                (lo, hi),
            ).fetchall()
            unmatched = conn.execute(
                "SELECT COALESCE(SUM(duration_seconds), 0) AS total "
                "FROM time_entries WHERE task_id IS NULL "
                "AND start >= ? AND start < ?",
                (lo, hi),
            ).fetchone()["total"]
        out = [{"group_name": r["group_name"], "seconds": int(r["total"])} for r in matched]
        if unmatched:
            out.append({"group_name": "(unmatched)", "seconds": int(unmatched)})
        return sorted(out, key=lambda r: r["seconds"], reverse=True)

    with _db() as conn:
        utc_lo, utc_hi = _utc_bounds(start, end)
        cells = conn.execute(
            """
            SELECT strftime('%H', start, 'localtime') AS hh,
                   (CAST(strftime('%w', start, 'localtime') AS INTEGER) + 1) % 7
                       AS dow_idx,
                   SUM(duration_seconds) AS total
            FROM time_entries
            WHERE start >= ? AND start < ?
            GROUP BY hh, dow_idx
            """,
            (utc_lo, utc_hi),
        ).fetchall()
        cum_rows = conn.execute(
            """
            SELECT date(start, 'localtime') AS d,
                   COALESCE(g.name, '(unmatched)') AS group_name,
                   SUM(e.duration_seconds) AS total
            FROM time_entries e
            LEFT JOIN tasks t ON t.id = e.task_id
            LEFT JOIN groups g ON g.id = t.group_id
            WHERE start >= ? AND start < ?
            GROUP BY d, group_name
            """,
            (utc_lo, utc_hi),
        ).fetchall()
        daily = conn.execute(
            """
            SELECT date(start, 'localtime') AS d, SUM(duration_seconds) AS total
            FROM time_entries
            WHERE start >= ? AND start < ?
            GROUP BY d
            """,
            (utc_lo, utc_hi),
        ).fetchall()
        sess = conn.execute(
            """
            SELECT COALESCE(SUM(duration_seconds), 0) AS total,
                   COUNT(*) AS n
            FROM time_entries
            WHERE start >= ? AND start < ?
            """,
            (utc_lo, utc_hi),
        ).fetchone()
        # fixed last-7-local-days hour×date grid, independent of ?days
        wk_lo, wk_hi = _utc_bounds(end - timedelta(days=6), end)
        week_cells = conn.execute(
            """
            SELECT date(start, 'localtime') AS d,
                   CAST(strftime('%H', start, 'localtime') AS INTEGER) AS h,
                   SUM(duration_seconds) AS total
            FROM time_entries
            WHERE start >= ? AND start < ?
            GROUP BY d, h
            """,
            (wk_lo, wk_hi),
        ).fetchall()
        done_tasks = conn.execute(
            """
            SELECT t.id, t.description, g.name AS group_name,
                   t.created_at, t.updated_at,
                   COALESCE(SUM(e.duration_seconds), 0) AS total_seconds
            FROM tasks t
            JOIN groups g ON g.id = t.group_id
            LEFT JOIN time_entries e ON e.task_id = t.id
            WHERE t.is_done = 1
            GROUP BY t.id
            """
        ).fetchall()
        open_tasks = conn.execute(
            """
            SELECT t.id, t.description, t.created_at, g.name AS group_name
            FROM tasks t JOIN groups g ON g.id = t.group_id
            WHERE t.is_done = 0
            ORDER BY t.created_at ASC LIMIT 10
            """
        ).fetchall()
        lb_sql = """
            SELECT t.id, t.description, g.name AS group_name,
                   COALESCE(SUM(e.duration_seconds), 0) AS alltime_seconds,
                   COALESCE(SUM(CASE WHEN date(e.start, 'localtime')
                                          BETWEEN ? AND ?
                                     THEN e.duration_seconds ELSE 0 END), 0)
                       AS window_seconds,
                   MAX(date(e.start, 'localtime')) AS last_tracked
            FROM tasks t
            JOIN groups g ON g.id = t.group_id
            LEFT JOIN time_entries e ON e.task_id = t.id
            GROUP BY t.id
            HAVING alltime_seconds > 0 OR window_seconds > 0
            """
        lb_top_all = conn.execute(
            lb_sql + " ORDER BY alltime_seconds DESC LIMIT 10",
            (start.isoformat(), end.isoformat()),
        ).fetchall()
        lb_top_win = conn.execute(
            lb_sql + " ORDER BY window_seconds DESC LIMIT 10",
            (start.isoformat(), end.isoformat()),
        ).fetchall()

    # -- time patterns -----------------------------------------------------
    hour_profile = [0] * 24
    dow_profile = [0] * 7  # index 0 = Saturday … 6 = Friday
    punchcard: dict[tuple[int, int], int] = {}
    for c in cells:
        secs = int(c["total"])
        hour_profile[int(c["hh"])] += secs
        dow_profile[int(c["dow_idx"])] += secs
        punchcard[(int(c["dow_idx"]), int(c["hh"]))] = (
            punchcard.get((int(c["dow_idx"]), int(c["hh"])), 0) + secs
        )

    cumulative: dict[str, dict[str, int]] = {}
    for r in cum_rows:
        cumulative.setdefault(r["d"], {})[r["group_name"]] = int(r["total"])
    running: dict[str, int] = {}
    cumulative_series = []
    for i in range(days):
        key = (start + timedelta(days=i)).isoformat()
        for gname, secs in cumulative.get(key, {}).items():
            running[gname] = running.get(gname, 0) + secs
        cumulative_series.append({"date": key, **running.copy()})

    # -- completions: week buckets + window scoping -------------------------
    def sat_week_key(d: date) -> str:
        return (d - timedelta(days=(d.weekday() + 2) % 7)).isoformat()

    weeks_span = min(VELOCITY_MAX_WEEKS, max(VELOCITY_MIN_WEEKS, -(-days // 7)))

    parsed_done = []
    for r in done_tasks:
        try:
            c_dt = datetime.strptime(r["created_at"], "%Y-%m-%d %H:%M:%S").replace(
                tzinfo=timezone.utc
            )
            u_dt = datetime.strptime(r["updated_at"], "%Y-%m-%d %H:%M:%S").replace(
                tzinfo=timezone.utc
            )
        except ValueError:
            continue
        parsed_done.append((r, c_dt, u_dt.astimezone()))

    completed_now = sum(
        1 for _, _, lu in parsed_done if start <= lu.date() <= end
    )
    completed_prev = sum(
        1 for _, _, lu in parsed_done if prev_start <= lu.date() <= prev_end
    )

    velocity: dict[str, int] = {}
    for _, _, lu in parsed_done:
        wk = sat_week_key(lu.date())
        if (end - lu.date()).days < weeks_span * 7:
            velocity[wk] = velocity.get(wk, 0) + 1
    velocity_series = []
    first_week = sat_week_key(end - timedelta(days=weeks_span * 7 - 1))
    wk_date = datetime.strptime(first_week, "%Y-%m-%d").date()
    while wk_date <= end:
        key = wk_date.isoformat()
        velocity_series.append(
            {"week_start": key, "completed": velocity.get(key, 0)}
        )
        wk_date += timedelta(days=7)

    lead_times = [
        {
            "id": r["id"],
            "description": r["description"],
            "completed": lu.date().isoformat(),
            "lead_days": round((lu - lc).total_seconds() / 86400, 2),
        }
        for r, lc, lu in parsed_done
        if start <= lu.date() <= end
    ]

    aging_open = []
    for r in open_tasks:
        try:
            age = (
                datetime.now(timezone.utc)
                - datetime.strptime(r["created_at"], "%Y-%m-%d %H:%M:%S").replace(
                    tzinfo=timezone.utc
                )
            ).days
        except ValueError:
            continue
        aging_open.append(
            {
                "id": r["id"],
                "description": r["description"],
                "group_name": r["group_name"],
                "age_days": age,
            }
        )

    # -- leaderboard: union of window-top and all-time-top rows -------------
    merged_lb: dict[Any, Any] = {}
    for r in (*lb_top_win, *lb_top_all):
        merged_lb.setdefault(r["id"], r)
    board_rows = sorted(
        merged_lb.values(),
        key=lambda r: (int(r["window_seconds"]), int(r["alltime_seconds"])),
        reverse=True,
    )[:12]

    # -- headline KPIs -------------------------------------------------------
    total_cur = int(sess["total"])
    n_sessions = int(sess["n"])
    daily_map = {r["d"]: int(r["total"]) for r in daily}
    active_days = sum(1 for v in daily_map.values() if v > 0)

    # streak of consecutive active days ending today; a quiet today doesn't
    # reset it until tomorrow (partial day)
    cursor_day = (
        end if daily_map.get(end.isoformat(), 0) > 0 else end - timedelta(days=1)
    )
    streak = 0
    while daily_map.get(cursor_day.isoformat(), 0) > 0 and streak < 730:
        streak += 1
        cursor_day -= timedelta(days=1)

    peak_key = None
    peak_secs = 0
    if active_days:
        peak_key, peak_secs = max(daily_map.items(), key=lambda kv: kv[1])

    done_local_dates = [lu.date() for _, _, lu in parsed_done]

    # -- period totals for balance + insights --------------------------------
    cur_totals = group_totals(start, end)
    prev_totals = group_totals(prev_start, prev_end)
    prev_sum = sum(t["seconds"] for t in prev_totals)
    window_total = sum(t["seconds"] for t in cur_totals)
    window_unmatched = next(
        (t["seconds"] for t in cur_totals if t["group_name"] == "(unmatched)"), 0
    )

    with _db() as conn:
        lifetime_groups = {
            r["gn"]: int(r["tot"])
            for r in conn.execute(
                """
                SELECT g.name AS gn, SUM(e.duration_seconds) AS tot
                FROM time_entries e
                JOIN tasks t ON t.id = e.task_id
                JOIN groups g ON g.id = t.group_id
                GROUP BY gn
                """
            ).fetchall()
        }

    # -- narrative highlights --------------------------------------------------
    highlights: list[dict[str, str]] = []

    if window_total > 0 and window_unmatched / window_total >= UNMATCHED_SHARE_WARN:
        share = round(window_unmatched / window_total * 100)
        highlights.append({
            "severity": "warn",
            "text": f"{share}% of tracked time in this {days}d window is "
                    "unmatched to a task — review your TimeWarrior tags",
        })

    if daily_map:
        last_active_day = max(k for k, v in daily_map.items() if v > 0)
        gap = (end - date.fromisoformat(last_active_day)).days
        if gap >= QUIET_DAYS_WARN:
            highlights.append({
                "severity": "warn",
                "text": f"no tracked time in the last {gap} days",
            })

    if days >= NEGLECT_WINDOW_DAYS:
        current_names = {t["group_name"] for t in cur_totals}
        neglected = [
            (name, secs)
            for name, secs in lifetime_groups.items()
            if name not in current_names and secs >= NEGLECT_MIN_ALLTIME
        ]
        for name, secs in sorted(neglected, key=lambda kv: kv[1], reverse=True)[:2]:
            highlights.append({
                "severity": "warn",
                "text": f"'{name}' has no tracked time in this {days}d "
                        f"window ({_human_secs(secs)} over its lifetime)",
            })

    if peak_key is not None and active_days >= SPIKE_MIN_ACTIVE_DAYS:
        mean_active = total_cur / active_days
        if peak_secs >= mean_active * SPIKE_MULTIPLIER:
            peak_date = date.fromisoformat(peak_key)
            highlights.append({
                "severity": "info",
                "text": f"{peak_date.strftime('%a')} {peak_date.month}/"
                        f"{peak_date.day} spiked to {_human_secs(peak_secs)} — "
                        f"{peak_secs / mean_active:.1f}× your active-day average",
            })

    if len(highlights) > HIGHLIGHTS_MAX:
        rank = {"warn": 0, "info": 1, "good": 2}
        highlights.sort(key=lambda h: rank[h["severity"]])
        highlights = highlights[:HIGHLIGHTS_MAX]

    # -- fixed window: exact last-7-local-day heatmap rows ------------------
    # ascending so index 6 (rendered bottom-most in the UI) is today
    by_day_hour: dict[str, dict[int, int]] = {}
    for r in week_cells:
        by_day_hour.setdefault(r["d"], {})[int(r["h"])] = int(r["total"])
    week_days: list[dict] = []
    for offset in range(6, -1, -1):
        d = end - timedelta(days=offset)
        hours_by_h = by_day_hour.get(d.isoformat(), {})
        hours = [hours_by_h.get(h, 0) for h in range(24)]
        week_days.append(
            {
                "date": d.isoformat(),
                "total_seconds": sum(hours),
                "hours": hours,
            }
        )

    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "hour_profile": hour_profile,
        "dow_profile": dow_profile,
        "punchcard": [
            {"dow": d, "hour": h, "seconds": s} for (d, h), s in punchcard.items()
        ],
        "week_days": week_days,
        "kpi": {
            "total_seconds": total_cur,
            "prev_total_seconds": prev_sum,
            "daily_avg_seconds": round(total_cur / days),
            "active_days": active_days,
            "sessions": n_sessions,
            "avg_session_seconds": round(total_cur / n_sessions) if n_sessions else 0,
            "streak": streak,
            "completed_in_window": completed_now,
            "prev_completed_in_window": completed_prev,
        },
        "highlights": highlights,
        "group_balance": {
            "current": cur_totals,
            "previous": prev_totals,
        },
        "cumulative": cumulative_series,
        "velocity": velocity_series,
        "lead_times": lead_times,
        "aging_open": aging_open,
        "leaderboard": [
            {
                "id": r["id"],
                "description": r["description"],
                "group_name": r["group_name"],
                "window_seconds": int(r["window_seconds"]),
                "alltime_seconds": int(r["alltime_seconds"]),
                "last_tracked": r["last_tracked"],
            }
            for r in board_rows
        ],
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
                "createdAt": r["created_at"]
            }
            for r in rows
        ]

@app.post("/api/habits")
def add_habit(req: HabitCreate):
    with _habits_db() as conn:
        conn.execute("""
            INSERT INTO habits (id, name, type, unit, target, color, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (req.id, req.name, req.type, req.unit, req.target, req.color, req.createdAt))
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
