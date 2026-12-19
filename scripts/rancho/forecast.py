#!/usr/bin/env python3
"""Build 12-hour Rancho forecast series on pi5 using only the standard library."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
from statistics import mean
import sys
import time
from urllib.parse import urlencode
from urllib.request import urlopen

# RVWS waypoint in field-sites/rancho/atlas/data/instruments.geojson
POINT = {"latitude": 39.15299, "longitude": -122.347547}
ENSEMBLES = {
    "ecmwf_ifs025_ensemble": "ECMWF EPS",
    "ecmwf_aifs025_ensemble": "ECMWF AIFS ENS",
    "ncep_gefs_seamless": "NOAA GEFS",
    "ncep_aigefs025": "NOAA AIGEFS",
    "gem_global_ensemble": "Canadian GEPS",
    "dwd_icon_global_eps": "DWD ICON EPS",
    "ukmo_global_ensemble_20km": "UK MOGREPS-G",
}
SINGLES = {
    "gfs_global": "GFS",
    "ecmwf_ifs025": "ECMWF IFS",
    "ecmwf_aifs025_single": "ECMWF AIFS",
    "ncep_nbm_conus": "NBM",
    "gem_regional": "Canadian RDPS",
    "gfs_hrrr": "HRRR",
}
UNITS = {"precipitation": "mm", "temperature_2m": "°C", "cloud_cover": "%"}
HOURS = 360
STEP = 12
WET_MM = 0.254


def fetch(model, start):
    base = ("https://ensemble-api.open-meteo.com/v1/ensemble" if model in ENSEMBLES
            else "https://api.open-meteo.com/v1/forecast")
    # Precipitation is an hourly sum ending at the specified timestamp.
    params = dict(POINT, hourly=",".join(UNITS), models=model, timeformat="unixtime",
                  start_hour=(start + timedelta(hours=1)).strftime("%Y-%m-%dT%H:00"),
                  end_hour=(start + timedelta(hours=HOURS)).strftime("%Y-%m-%dT%H:00"))
    with urlopen(base + "?" + urlencode(params), timeout=30) as response:
        return json.load(response)


def valid(x, low, high):
    return type(x) in (float, int) and math.isfinite(x) and low <= x <= high


def summarize(rows, ensemble=True):
    """Each row has equal weight. Accumulate the increments, even as coverage changes."""
    result = {key: [] for key in ("mm", "total", "temp", "cloud", "wet", "count")}
    for i in range(max(len(row["mm"]) for row in rows)):
        active = [row for row in rows if i < len(row["mm"])]
        result["count"].append(len(active))
        for key in ("mm", "temp", "cloud", "wet"):
            values = [row[key][i] for row in active if row[key][i] is not None]
            result[key].append(round(mean(values), 4) if values else None)
        result["total"].append(round(sum(result["mm"]), 4))
    if not ensemble:
        result["wet"] = [None] * len(result["mm"])
    return result


def process(model, payload, start):
    h = payload["hourly"]
    if h["time"] != [int(start.timestamp()) + 3600 * i for i in range(1, HOURS + 1)]:
        raise ValueError("unexpected time axis")
    suffixes = sorted(key[len("precipitation"):] for key in h
                      if key == "precipitation" or key.startswith("precipitation_member"))
    if not suffixes or (model in ENSEMBLES) != (len(suffixes) > 1):
        raise ValueError("unexpected member count")
    for suffix in suffixes:
        for key, unit in UNITS.items():
            if payload["hourly_units"][key + suffix] != unit or len(h[key + suffix]) != HOURS:
                raise ValueError("invalid units or length")
    members = [dict(mm=[], total=[], temp=[], cloud=[], wet=[]) for _ in suffixes]
    clipped = 0
    for i in range(0, HOURS, STEP):
        block = slice(i, i + STEP)
        amounts = [h["precipitation" + suffix][block] for suffix in suffixes]
        temps = [h["temperature_2m" + suffix][block] for suffix in suffixes]
        # Stop at the first incomplete interval. No dry padding or member switching.
        if not all(valid(x, -0.1, 500) for series in amounts for x in series):
            break
        if not all(valid(x, -80, 65) for series in temps for x in series):
            break
        for row, suffix, rain, temp in zip(members, suffixes, amounts, temps):
            # Interpolation can produce small negative hourly totals.
            clipped += sum(x < 0 for x in rain)
            mm = round(sum(max(0, x) for x in rain), 3)
            cloud = h["cloud_cover" + suffix][block]
            row["mm"].append(mm)
            row["total"].append(round(sum(row["mm"]), 3))
            row["temp"].append(round(mean(temp), 2))
            row["wet"].append(100 if mm >= WET_MM else 0)
            row["cloud"].append(mean(cloud) if all(valid(x, 0, 100) for x in cloud) else None)
    if not members[0]["mm"]:
        raise ValueError("no complete forecast intervals")
    stats = summarize(members, model in ENSEMBLES)
    for row in members:
        del row["cloud"], row["wet"]
    return dict(id=model, name=(ENSEMBLES | SINGLES)[model], members=members,
                grid=[payload["latitude"], payload["longitude"]], clipped_hours=clipped, **stats)


def build(now):
    start = now.replace(hour=now.hour // 6 * 6, minute=0, second=0, microsecond=0)

    def get(model):
        for attempt in range(3):
            try:
                return process(model, fetch(model, start), start)
            except (OSError, ValueError, TypeError, KeyError) as exc:
                print(model, exc, file=sys.stderr)
                if attempt < 2:
                    time.sleep(3 * (attempt + 1))

    names = ENSEMBLES | SINGLES
    with ThreadPoolExecutor(max_workers=3) as pool:
        models = [m for m in pool.map(get, names) if m]
    ensembles = [m for m in models if m["id"] in ENSEMBLES]
    if len(ensembles) < 2 or not any(len(m["mm"]) * STEP == HOURS for m in ensembles):
        raise ValueError("insufficient ensemble coverage, keeping previous forecast")
    for m in models:
        print(m["name"], len(m["members"]), "members,", len(m["mm"]) * STEP, "hours")
    return dict(retrieved=now.isoformat(), start=start.isoformat(), step=STEP, point=POINT,
                threshold_mm=WET_MM, models=models, blend=summarize(ensembles),
                unavailable=[name for k, name in names.items() if not any(m["id"] == k for m in models)])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = build(datetime.now(timezone.utc).replace(microsecond=0))
    args.output.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n")
