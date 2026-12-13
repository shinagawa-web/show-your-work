import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

results = Path(sys.argv[1])
table = [line.split("\t") for line in (Path(__file__).parent.parent / "jobs.tsv").read_text().splitlines()[1:]]
JST = timezone(timedelta(hours=9))
ZONE_ABBR = {"UTC": "UTC", "Asia/Tokyo": "JST"}
CONVERT = "SELECT CONVERT_TZ(created_at, '+00:00', '+09:00')"
CHANGED = {
    "tz-tokyo": "`TZ=Asia/Tokyo` for the Rails process",
    "default-timezone-local": "`config.active_record.default_timezone = :local`",
    "local-and-tz-tokyo": "`config.active_record.default_timezone = :local` and `TZ=Asia/Tokyo`",
}
invalid = []


def cell(path):
    if not path.exists():
        return None
    for line in path.read_text().splitlines():
        m = re.match(r"^\| (\S.*?) +\|$", line)
        if m and re.match(r"\d{4}-\d\d-\d\d ", m.group(1)):
            return m.group(1)
    return None


def naive(s):
    return datetime.strptime(s[:19], "%Y-%m-%d %H:%M:%S")


def hours(value, actual):
    return round((value - actual).total_seconds() / 3600)


def load(cond):
    d = results / cond
    rows = []
    lines = (d / "rows.tsv").read_text().splitlines()[1:] if (d / "rows.tsv").exists() else []
    phases = (Path(__file__).parent.parent / "conditions" / f"{cond}.tsv").read_text().splitlines()[1:]
    if len(lines) != len(phases):
        invalid.append(f"{cond}: {len(lines)} orders created, expected {len(phases)}")
    for line in lines:
        phase, tz, dtz, actual, oid, status, _ = (line.split("\t") + [""] * 7)[:7]
        name = f"{cond} {phase}"
        if status != "302" or not oid:
            invalid.append(f"{name}: create returned status {status!r} with no order id")
            continue
        probe = (d / f"{phase}-rails.txt").read_text() if (d / f"{phase}-rails.txt").exists() else ""
        for want in (f"Time.now.zone={ZONE_ABBR[tz]}", f"ActiveRecord.default_timezone={dtz}", "Time.zone.name=Tokyo"):
            if want not in probe.splitlines():
                invalid.append(f"{name}: `{want}` not in {phase}-rails.txt")
        r = {"phase": phase, "id": oid, "actual_s": actual, "actual": naive(actual)}
        try:
            r["json_s"] = json.loads((d / f"show-{oid}.json").read_text())["created_at"]
            r["json"] = datetime.fromisoformat(r["json_s"]).astimezone(JST).replace(tzinfo=None)
        except (OSError, ValueError, KeyError) as e:
            invalid.append(f"{name}: no created_at in show-{oid}.json ({e})")
            continue
        r["sql_s"] = cell(d / f"sql-{oid}.txt")
        r["convert_s"] = cell(d / f"convert-{oid}.txt")
        if not r["sql_s"] or not r["convert_s"]:
            invalid.append(f"{name}: no value in sql-{oid}.txt or convert-{oid}.txt")
            continue
        r["sql"], r["convert"] = naive(r["sql_s"]), naive(r["convert_s"])
        for k in ("json", "sql", "convert"):
            r[k + "_h"] = hours(r[k], r["actual"])
        rows.append(r)
    if (d / "invalid.txt").exists():
        invalid.extend(f"{cond}: {l}" for l in (d / "invalid.txt").read_text().splitlines())
    tzs = (d / "mysql-time-zone.txt").read_text() if (d / "mysql-time-zone.txt").exists() else ""
    if not re.search(r"\| SYSTEM +\| UTC +\|", tzs):
        invalid.append(f"{cond}: MySQL @@global.time_zone is not SYSTEM with @@system_time_zone UTC (mysql-time-zone.txt)")
    return {r["phase"]: r for r in rows}


jobs = [(j, c) for j, c in table if (results / c / "job.txt").exists()]
if not jobs:
    invalid.append("no job results under " + str(results))
data = {c: load(c) for _, c in jobs}

out = []
for j, c in jobs:
    if c != "baseline":
        continue
    out.append(f"## {j}\n")
    out.append(
        "One order created through the scaffold form with the baseline settings "
        "(`config.time_zone = \"Tokyo\"`, Rails process `TZ=UTC`, MySQL `time_zone` SYSTEM on UTC), "
        "then read from Rails as JSON and from MySQL with the `mysql` CLI. "
        "All values were read right after the order was created.\n"
    )
    out.append("| Value | Time | Difference from the actual time (h) |")
    out.append("|---|---|---:|")
    r = data[c].get("main")
    if r:
        out.append(f"| Actual time (create request sent, JST) | {r['actual_s']} | |")
        out.append(f"| Rails JSON `created_at` (`GET /orders/{r['id']}.json`) | {r['json_s']} | {r['json_h']} |")
        out.append(f"| `SELECT created_at` | {r['sql_s']} | {r['sql_h']} |")
        out.append(f"| `{CONVERT}` | {r['convert_s']} | {r['convert_h']} |")
    out.append("")

s4 = [(j, c) for j, c in jobs if c != "baseline"]
if s4:
    out.append("## " + ", ".join(j for j, _ in s4) + "\n")
    out.append(
        "Each row starts Rails with a change from the baseline, creates one order through the scaffold form, "
        "and reads it from Rails as JSON and from MySQL with the `mysql` CLI. "
        "In `s4-local-and-tz-tokyo`, one order is created with the baseline settings first, then Rails is restarted with both changes "
        "and a second order is created; both are read after the restart. "
        "Each value is the difference from the actual time the create request was sent, in hours.\n"
    )
    out.append(
        "| Job | Changed from the baseline | `SELECT created_at` (h) | Rails JSON `created_at` (h) "
        "| Rails JSON `created_at` of the order created before the change (h) | `" + CONVERT + "` (h) |"
    )
    out.append("|---|---|---:|---:|---:|---:|")
    for j, c in s4:
        rows = data[c]
        r = rows.get("main") or rows.get("after")
        if not r:
            continue
        before = rows.get("before")
        extra = f"{before['json_h']} | {r['convert_h']}" if before else " | "
        out.append(f"| {j} | {CHANGED[c]} | {r['sql_h']} | {r['json_h']} | {extra} |")
    out.append("")

if invalid:
    out.append("## RUN INVALID\n")
    out += [f"- {i}" for i in invalid]
    out.append("")
print("\n".join(out))
sys.exit(1 if invalid else 0)
