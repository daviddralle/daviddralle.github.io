"""Reproduce storage.js dry-day estimates, without modifying published data.

Pass the 2026-11-23 Campbell TOA5 archive directory as the only argument.
The dashboard months supply the observations after that offload. Restrict
the search to the half-hour era and retain only complete calendar days.
"""
import csv
import json
import math
from collections import defaultdict
from pathlib import Path
from statistics import median
import sys

DATA = Path(__file__).resolve().parents[2] / "field-sites/rancho/dashboard/data"
SLOTS = {f"{hour:02d}:{minute:02d}:00" for hour in range(24) for minute in (0, 30)}
PROFILES = {
    "north": ("SoilMoisture", ["VWC_1_Avg", "VWC_2_Avg", "VWC_5_Avg"], [300, 200, 100]),
    "7": ("GropointTable", [f"groM7_{i}_Avg" for i in range(1, 5)], [1.5] * 4),
    "P": ("GroPointP", [f"groMP_{i}" for i in range(1, 6)], [1.5] * 5),
}


def table_rows(archive, table):
    if table != "GroPointP":
        with (archive / f"RV_{table}.dat").open(newline="") as source:
            reader = csv.reader(source)
            next(reader)
            keys = next(reader)
            next(reader)
            next(reader)
            for row in reader:
                if row and row[0] >= "2025-01-01":
                    yield row[0], dict(zip(keys, row))
    keys = json.loads((DATA / "manifest.json").read_text())["tables"][table]["keys"]
    for month in ("2026-11", "2026-12"):
        for stamp, _, *values in json.loads((DATA / f"{month}.json").read_text()).get(table, []):
            if stamp < "2026-12-30":
                yield stamp, dict(zip(keys, values))


def dry_day(archive, table, fields, weights):
    days = defaultdict(dict)
    for stamp, row in table_rows(archive, table):
        day, time = stamp.split()
        values = [row.get(key) for key in fields]
        if None in values:
            continue
        mm = sum(float(v) * w for v, w in zip(values, weights))
        if math.isfinite(mm):
            days[day][time] = mm
    return min((round(median(rows.values()), 6), day)
               for day, rows in days.items() if rows.keys() == SLOTS)


if __name__ == "__main__":
    for profile, spec in PROFILES.items():
        print(profile, *dry_day(Path(sys.argv[1]), *spec))
