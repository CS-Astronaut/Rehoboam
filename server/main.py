"""
server/main.py — read-only REST API for the REHOBOAM progress dashboard.

Reuses ../rehoboam/rehoboam_db.py for all board/time queries (single source of
truth). Never mutates state: no timew imports, no DB writes — the exporter
daemon already syncs finished TimeWarrior intervals into time_entries every
~30 s, so the dashboard only reads.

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
STARTED_AT_TTL = 10  # seconds to cache the timew export used for started_at

app = FastAPI(title="rehoboam-front API", docs_url="/api/docs")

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
        if started_at:
            try:
                live_seconds = max(
                    int(
                        (
                            datetime.now()
                            - datetime.strptime(started_at, "%Y-%m-%d %H:%M:%S")
                        ).total_seconds()
                    ),
                    0,
                )
            except ValueError:
                pass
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
        if started_at:
            try:
                elapsed = max(
                    int(
                        (
                            datetime.now()
                            - datetime.strptime(started_at, "%Y-%m-%d %H:%M:%S")
                        ).total_seconds()
                    ),
                    0,
                )
            except ValueError:
                pass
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


@app.get("/api/day")
def get_day(date: date = Query(...)) -> dict:
    """Everything that happened on one local calendar day.

    - tracked: per-task seconds from time_entries (start is stored local)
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
            "FROM time_entries WHERE task_id IS NULL AND date(start) = ?",
            (day_str,),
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


@app.get("/api/analytics")
def get_analytics(days: int = Query(default=30, ge=7, le=365)) -> dict:
    """Aggregated analytics bundle for the Analytics tab.

    Profiles/balance/cumulative cover the last `days` days (inclusive of
    today); group_balance.previous covers the equal-length window before it.
    Velocity uses the last 12 Saturday-start weeks; leaderboard, lead times
    and aging tasks are all-time.
    """
    end = datetime.now().date()
    start = end - timedelta(days=days - 1)
    prev_start = start - timedelta(days=days)
    prev_end = start - timedelta(days=1)

    def group_totals(frm: date, to: date) -> list[dict]:
        with _db() as conn:
            matched = conn.execute(
                """
                SELECT g.name AS group_name, SUM(e.duration_seconds) AS total
                FROM time_entries e
                JOIN tasks t ON t.id = e.task_id
                JOIN groups g ON g.id = t.group_id
                WHERE date(start) BETWEEN ? AND ?
                GROUP BY g.name
                """,
                (frm.isoformat(), to.isoformat()),
            ).fetchall()
            unmatched = conn.execute(
                "SELECT COALESCE(SUM(duration_seconds), 0) AS total "
                "FROM time_entries WHERE task_id IS NULL "
                "AND date(start) BETWEEN ? AND ?",
                (frm.isoformat(), to.isoformat()),
            ).fetchone()["total"]
        out = [{"group_name": r["group_name"], "seconds": int(r["total"])} for r in matched]
        if unmatched:
            out.append({"group_name": "(unmatched)", "seconds": int(unmatched)})
        return sorted(out, key=lambda r: r["seconds"], reverse=True)

    with _db() as conn:
        cells = conn.execute(
            """
            SELECT strftime('%H', start) AS hh,
                   (CAST(strftime('%w', start) AS INTEGER) + 1) % 7 AS dow_idx,
                   SUM(duration_seconds) AS total
            FROM time_entries
            WHERE date(start) BETWEEN ? AND ?
            GROUP BY hh, dow_idx
            """,
            (start.isoformat(), end.isoformat()),
        ).fetchall()
        cum_rows = conn.execute(
            """
            SELECT date(start) AS d,
                   COALESCE(g.name, '(unmatched)') AS group_name,
                   SUM(e.duration_seconds) AS total
            FROM time_entries e
            LEFT JOIN tasks t ON t.id = e.task_id
            LEFT JOIN groups g ON g.id = t.group_id
            WHERE date(start) BETWEEN ? AND ?
            GROUP BY d, group_name
            """,
            (start.isoformat(), end.isoformat()),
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
        board_top = conn.execute(
            """
            SELECT t.id, t.description, g.name AS group_name,
                   COALESCE(SUM(e.duration_seconds), 0) AS total_seconds,
                   MAX(date(e.start)) AS last_tracked
            FROM tasks t
            JOIN groups g ON g.id = t.group_id
            LEFT JOIN time_entries e ON e.task_id = t.id
            GROUP BY t.id
            HAVING total_seconds > 0
            ORDER BY total_seconds DESC LIMIT 10
            """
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

    # -- velocity (completions per Saturday-start week, last 12 weeks) -----
    def sat_week_key(d: date) -> str:
        return (d - timedelta(days=(d.weekday() + 2) % 7)).isoformat()

    velocity: dict[str, int] = {}
    this_week = sat_week_key(end)
    for r in done_tasks:
        try:
            local_dt = (
                datetime.strptime(r["updated_at"], "%Y-%m-%d %H:%M:%S")
                .replace(tzinfo=timezone.utc)
                .astimezone()
            )
        except ValueError:
            continue
        wk = sat_week_key(local_dt.date())
        if (end - local_dt.date()).days < 12 * 7:
            velocity[wk] = velocity.get(wk, 0) + 1
    velocity_series = []
    first_week = sat_week_key(end - timedelta(days=12 * 7 - 1))
    wk_date = datetime.strptime(first_week, "%Y-%m-%d").date()
    while wk_date <= end:
        key = wk_date.isoformat()
        velocity_series.append(
            {"week_start": key, "completed": velocity.get(key, 0)}
        )
        wk_date += timedelta(days=7)
    del this_week

    lead_times = []
    for r in done_tasks:
        try:
            c = datetime.strptime(r["created_at"], "%Y-%m-%d %H:%M:%S").replace(
                tzinfo=timezone.utc
            )
            u = datetime.strptime(r["updated_at"], "%Y-%m-%d %H:%M:%S").replace(
                tzinfo=timezone.utc
            )
        except ValueError:
            continue
        lead_times.append(
            {
                "id": r["id"],
                "description": r["description"],
                "completed": u.astimezone().date().isoformat(),
                "lead_days": round((u - c).total_seconds() / 86400, 2),
            }
        )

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

    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "hour_profile": hour_profile,
        "dow_profile": dow_profile,
        "punchcard": [
            {"dow": d, "hour": h, "seconds": s} for (d, h), s in punchcard.items()
        ],
        "group_balance": {
            "current": group_totals(start, end),
            "previous": group_totals(prev_start, prev_end),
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
                "total_seconds": int(r["total_seconds"]),
                "last_tracked": r["last_tracked"],
            }
            for r in board_top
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
    with _db() as conn:
        groups = conn.execute(
            "SELECT id, name, position FROM groups ORDER BY position ASC, id ASC"
        ).fetchall()
        rows = conn.execute(
            """
            SELECT t.id, t.group_id, t.description, t.is_done, t.position,
                   t.created_at, t.updated_at,
                   COALESCE(SUM(e.duration_seconds), 0) AS total_seconds
            FROM tasks t
            LEFT JOIN time_entries e ON e.task_id = t.id
            GROUP BY t.id
            ORDER BY t.group_id, t.position ASC, t.id ASC
            """
        ).fetchall()
    return {
        "groups": [dict(g) for g in groups],
        "tasks": [{**dict(r), "today_seconds": day_durs.get(r["id"], 0)} for r in rows],
    }


@app.get("/api/history")
def get_history(days: int = Query(default=30, ge=1, le=365)) -> dict:
    since = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
    with _db() as conn:
        rows = conn.execute(
            "SELECT date(start) AS d, SUM(duration_seconds) AS total "
            "FROM time_entries WHERE date(start) >= ? GROUP BY d ORDER BY d",
            (since,),
        ).fetchall()
    totals = {r["d"]: int(r["total"]) for r in rows}
    out = []
    cur = datetime.now() - timedelta(days=days - 1)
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
    with _db() as conn:
        rows = conn.execute(
            """
            SELECT t.id, t.description, g.name AS group_name,
                   SUM(e.duration_seconds) AS total_seconds,
                   COUNT(e.id) AS intervals,
                   MIN(date(e.start)) AS first_entry,
                   MAX(date(e.start)) AS last_entry
            FROM time_entries e
            JOIN tasks t ON t.id = e.task_id
            JOIN groups g ON g.id = t.group_id
            WHERE date(e.start) BETWEEN ? AND ?
            GROUP BY t.id
            ORDER BY total_seconds DESC
            """,
            (begin.isoformat(), end.isoformat()),
        ).fetchall()
        unmatched = conn.execute(
            """
            SELECT COALESCE(SUM(duration_seconds), 0) AS total
            FROM time_entries
            WHERE task_id IS NULL AND date(start) BETWEEN ? AND ?
            """,
            (begin.isoformat(), end.isoformat()),
        ).fetchone()["total"]
    return {
        "from": begin.isoformat(),
        "to": end.isoformat(),
        "unmatched_seconds": int(unmatched),
        "tasks": [dict(r) for r in rows],
    }
