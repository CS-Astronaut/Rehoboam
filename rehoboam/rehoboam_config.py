#!/usr/bin/env python3
"""
rehoboam_config.py — config and board verbs for Rehoboam.

The Plasma widget shells out to the HTTP widget API (rehoboam_api), which calls
the functions below directly. The CLI dispatcher in main() is kept for debugging:
  get KEY                    print KEY from ~/.config/rehoboam/config
  set KEY VALUE              set KEY (VALUE URL-encoded), atomic rewrite
  cat PATH                   print contents of PATH (URL-encoded)
  list                       JSON: {"groups": [...], "tasks": {group: [tasks]}}
  get-timew KEY              print current timew config value for KEY ("" if unset)
  timew-config KEY VALUE     timew config KEY VALUE (VALUE URL-encoded)
  timew-start GROUP TASK     timew start GROUP + timew annotate @1 TASK (both URL-encoded)
  timew-switch GROUP TASK    stop current tracking (if any), then timew-start (both URL-encoded)
  add-task GROUP TITLE       add a task to GROUP in the rehoboam DB (both URL-encoded)
  task-done ID               mark task ID as done (sets is_done flag, preserves group)
  task-postpone ID           manually postpone task ID (sets is_postponed flag, preserves group)
  task-unpostpone ID         clear postponed flag on task ID (rescue back to active)
  task-delete ID             delete task ID
  task-move ID GROUP         move task ID to GROUP (URL-encoded, created if missing)
  task-rename ID TITLE       rename task ID to TITLE (URL-encoded)

The config file is sourced by common.sh and parsed by rehoboam_db.py, so values
are written shell-quoted (shlex.quote).
"""

import json
import os
import shlex
import subprocess
import sys
from urllib.parse import unquote

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

import rehoboam_db  # noqa: E402
import rehoboam_exporter  # noqa: E402

CONFIG_DIR = rehoboam_db.CONFIG_DIR
CONFIG_FILE = os.path.join(CONFIG_DIR, "config")


def load_config():
    data = {}
    try:
        with open(CONFIG_FILE, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                parts = shlex.split(line)
                if not parts or "=" not in parts[0]:
                    continue
                key, _, value = parts[0].partition("=")
                data[key.strip()] = value
    except OSError:
        pass
    return data


def save_config(data):
    os.makedirs(CONFIG_DIR, exist_ok=True)
    tmp = CONFIG_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        for key in sorted(data):
            f.write(f"{key}={shlex.quote(data[key])}\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, CONFIG_FILE)


def get_timew_value(key):
    if not rehoboam_db.TIMEW_AVAILABLE:
        return ""
    out = subprocess.run(["timew", "config"], capture_output=True, text=True).stdout
    for line in out.splitlines():
        if " = " in line:
            k, _, v = line.partition(" = ")
            if k.strip() == key:
                return v.strip()
    return ""


def list_board():
    groups = [g["name"] for g in rehoboam_db.get_groups()]
    tasks = {}
    for t in rehoboam_db.get_open_tasks():
        tasks.setdefault(t["group_name"], []).append(t["description"])
    return {"groups": groups, "tasks": tasks}


# ---------------------------------------------------------------------------
# verbs — shared by the HTTP widget API and the CLI dispatcher below.
# Values arriving here are already decoded; only main() unquotes.
# ---------------------------------------------------------------------------


def expand_path(value):
    if value.startswith("~/"):
        value = os.path.expanduser(value)
    return value


def set_config(key, value):
    data = load_config()
    if value:
        data[key] = expand_path(value)
    else:
        data.pop(key, None)
    save_config(data)


def set_timew_config(key, value):
    if not rehoboam_db.TIMEW_AVAILABLE:
        return
    subprocess.run(["timew", "config", key, expand_path(value)],
                   input="yes\n", text=True, check=False)


def timew_start(group, task):
    if not rehoboam_db.TIMEW_AVAILABLE:
        return
    subprocess.run(["timew", "start", expand_path(group)], check=False)
    subprocess.run(["timew", "annotate", "@1", expand_path(task)], check=False)


def timew_switch(group, task):
    if not rehoboam_db.TIMEW_AVAILABLE:
        return
    subprocess.run(["timew", "stop"], check=False)
    timew_start(group, task)


def timew_stop():
    if not rehoboam_db.TIMEW_AVAILABLE:
        return
    subprocess.run(["timew", "stop"], check=False)


def add_task(group, title):
    rehoboam_db.add_task(expand_path(group), expand_path(title))
    rehoboam_exporter.publish_snapshot()


def task_done(task_id):
    rehoboam_db.mark_task_done(int(task_id))
    rehoboam_exporter.publish_snapshot()


def task_postpone(task_id):
    rehoboam_db.postpone_task(int(task_id))
    rehoboam_exporter.publish_snapshot()


def task_unpostpone(task_id):
    rehoboam_db.unpostpone_task(int(task_id))
    rehoboam_exporter.publish_snapshot()


def task_delete(task_id):
    rehoboam_db.delete_task(int(task_id))
    rehoboam_exporter.publish_snapshot()


def task_move(task_id, group):
    rehoboam_db.move_task(int(task_id), expand_path(group))
    rehoboam_exporter.publish_snapshot()


def task_rename(task_id, title):
    rehoboam_db.edit_task_text(int(task_id), expand_path(title))
    rehoboam_exporter.publish_snapshot()


def main():
    """CLI dispatcher, kept for debugging. The widget uses the HTTP API instead."""
    if len(sys.argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    cmd = sys.argv[1]
    if cmd == "list":
        print(json.dumps(list_board()))
        return 0
    if len(sys.argv) < 3:
        print(f"missing argument for {cmd}", file=sys.stderr)
        return 2
    arg = sys.argv[2]
    if cmd == "get":
        print(load_config().get(arg, ""))
    elif cmd == "set":
        set_config(arg, unquote(sys.argv[3]) if len(sys.argv) > 3 else "")
    elif cmd == "cat":
        with open(expand_path(unquote(arg)), encoding="utf-8") as f:
            print(f.read())
    elif cmd == "get-timew":
        print(get_timew_value(arg))
    elif cmd == "timew-config":
        set_timew_config(arg, unquote(sys.argv[3]))
    elif cmd == "timew-start":
        timew_start(unquote(arg), unquote(sys.argv[3]))
        print("ok")
    elif cmd == "timew-switch":
        timew_switch(unquote(arg), unquote(sys.argv[3]))
        print("ok")
    elif cmd == "add-task":
        add_task(unquote(arg), unquote(sys.argv[3]))
        print("ok")
    elif cmd == "task-done":
        task_done(arg)
        print("ok")
    elif cmd == "task-postpone":
        task_postpone(arg)
        print("ok")
    elif cmd == "task-unpostpone":
        task_unpostpone(arg)
        print("ok")
    elif cmd == "task-delete":
        task_delete(arg)
        print("ok")
    elif cmd == "task-move":
        task_move(arg, unquote(sys.argv[3]))
        print("ok")
    elif cmd == "task-rename":
        task_rename(arg, unquote(sys.argv[3]))
        print("ok")
    else:
        print(f"unknown command: {cmd}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
