"""SOAP DP1.00094.001. Build public hourly and daily files from verified 30-minute archives."""

import calendar, csv, gzip, hashlib, io, json, math, os, tempfile, zipfile
from pathlib import Path
from datetime import datetime, timezone, timedelta

CODE = "DP1.00094.001"
DEPTHS = [6, 16, 26, 46, 76, 116, 156, 196]  # SOAP swc_depthsV3, verified against corrected positions
IDS = [f"{p:03}.{v:03}" for p in range(1, 6) for v in range(501, 509)]
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "field-sites/soap-newt/dashboard/data/soil"
CACHE = Path.home() / "soap-soil-moisture"
SCALE = 100000


def write(path, obj):
    data = json.dumps(obj, allow_nan=False, separators=(",", ":")).encode() + b"\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_bytes() == data:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    os.chmod(f.name, 0o644)
    os.replace(f.name, path)


def check(ok, message):
    if not ok:
        raise ValueError(message)


def calibration(default, site):
    d, s = float(default or 0), float(site or 0)
    if d > 0 and s > 0:
        return "M"
    return "F" if d > 0 else "S" if s > 0 else "?"


def average(values, methods, need):
    good = [(v, c) for v, c in zip(values, methods) if v is not None]
    if len(good) < need:
        return None, "-"
    flags = {c for v, c in good}
    if "M" in flags or len(flags) > 1:
        return None, "M"
    return round(sum(v for v, c in good) / len(good)), good[0][1]


def summarize_month(month, files, release):
    start = datetime.fromisoformat(month + "-01T00:00:00+00:00")
    days = calendar.monthrange(start.year, start.month)[1]
    n = days * 48
    stamps = [(start + timedelta(minutes=30 * i)).strftime("%Y-%m-%dT%H:%M:%SZ") for i in range(n + 1)]
    slots = {t: i for i, t in enumerate(stamps[:-1])}
    hourly = {"month": month, "v": [], "c": []}
    daily = {"month": month, "release": release, "v": [], "c": [], "count": []}
    sources = []

    def rowfile(name):
        return csv.reader(io.StringIO(files[name].decode("utf-8-sig")))

    data = {}
    for name in files:
        if ".030.SWS_30_minute." not in name:
            continue
        parts = name.split(".")
        key = ".".join(parts[6:8])
        check(
            key in IDS
            and key not in data
            and parts[10] == month
            and name.startswith("NEON.D17.SOAP." + CODE + "."),
            name,
        )
        data[key] = name
    check(set(data) == set(IDS), month + " incomplete input")
    for key in IDS:
        name = data[key]
        reader = rowfile(name)
        header = next(reader)
        new = "VSWCsoilSpecificMean" in header
        field = "VSWCsoilSpecific" if new else "VSWC"
        ti, te, vi, qi = [
            header.index(c) for c in ("startDateTime", "endDateTime", field + "Mean", field + "FinalQF")
        ]
        if not new:
            di, si = header.index("calDefaultQM"), header.index("calNEONQM")
        vals = [None] * n
        methods = ["-"] * n
        seen = set()
        for r in reader:
            i = slots[r[ti]]
            check(i not in seen and r[te] == stamps[i + 1], name)
            seen.add(i)
            if not r[vi] or r[qi] not in ("0", "0.0"):
                continue
            v = float(r[vi])
            if not math.isfinite(v):
                continue
            vals[i] = round(v * SCALE)
            methods[i] = "S" if new else calibration(r[di], r[si])
        h, c = zip(*(average(vals[i : i + 2], methods[i : i + 2], 2) for i in range(0, n, 2)))
        d, dc = zip(*(average(vals[i : i + 48], methods[i : i + 48], 36) for i in range(0, n, 48)))
        daily["count"].append([sum(v is not None for v in vals[i : i + 48]) for i in range(0, n, 48)])
        hourly["v"].append(h)
        hourly["c"].append("".join(c))
        daily["v"].append(d)
        daily["c"].append("".join(dc))
        sources.append([name, hashlib.sha256(files[name]).hexdigest()])
    daily["soil_specific_field"] = new
    daily["source_id"] = hashlib.sha256(json.dumps(sources).encode()).hexdigest()[:16]
    hourly["source_id"] = daily["source_id"]
    return hourly, daily, sources


def read_archive(path):
    with zipfile.ZipFile(path) as z:
        meta = json.loads(z.read("expanded.json" if "expanded.json" in z.namelist() else "raw.json"))
        files = {}
        for f in meta["files"]:
            name = f["name"]
            b = z.read(name)
            check(hashlib.sha256(b).hexdigest() == f["sha256"], name)
            files[name] = b
        return files, meta["release"]


def build(source, out):
    months = sorted(source.glob("????-??.zip"))
    summary = []
    sources = {}
    for path in months:
        m = path.stem
        h, d, s = summarize_month(m, *read_archive(path))
        write(out / (m + ".json"), h)
        summary.append(d)
        sources[m] = s
        print(m, d["source_id"], flush=True)
    publish(out, summary, sources)


def publish(out, summary, sources):
    check(len(summary) > 0, "No months")
    periods = [int(x["month"][:4]) * 12 + int(x["month"][5:]) for x in summary]
    check(periods == list(range(periods[0], periods[-1] + 1)), "Missing month")
    export = out / "SOAP_hourly.csv.gz"
    if (
        not export.exists()
        or not (out / "sources.json").exists()
        or json.loads((out / "sources.json").read_text()) != sources
    ):
        with tempfile.NamedTemporaryFile(dir=out, delete=False) as f:
            with gzip.GzipFile(filename="", mode="wb", fileobj=f, compresslevel=5, mtime=0) as gz:
                names = [f"SP{p}_{d}cm" for p in range(1, 6) for d in DEPTHS]
                gz.write((",".join(["start_UTC"] + names + [s + "_cal" for s in names]) + "\n").encode())
                for month in summary:
                    data = json.loads((out / (month["month"] + ".json")).read_text())
                    check(data["source_id"] == month["source_id"], "Mismatched revisions")
                    t = datetime.fromisoformat(month["month"] + "-01")
                    for i, row in enumerate(zip(*data["v"])):
                        vals = ["" if v is None else f"{v / SCALE:.5f}" for v in row]
                        stamp = (t + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M:%SZ")
                        gz.write((",".join([stamp] + vals + [c[i] for c in data["c"]]) + "\n").encode())
        os.chmod(f.name, 0o644)
        os.replace(f.name, export)
    write(out / "sources.json", sources)
    write(out / "daily.json", dict(scale=SCALE, depths=DEPTHS, months=summary))


def refresh(client, out=OUT):
    from concurrent.futures import ThreadPoolExecutor

    previous = json.loads((out / "daily.json").read_text())
    by_month = {d["month"]: d for d in previous["months"]}
    sources = json.loads((out / "sources.json").read_text())
    product = next(p for p in client.api("sites/SOAP")["dataProducts"] if p["dataProductCode"] == CODE)
    months = sorted(set(product["availableMonths"]))
    check(set(by_month) <= set(months), "Portal no longer lists a previously downloaded month")
    changed = {}
    for m in months:
        old = by_month.get(m)
        releases = {r["release"] for r in product["availableReleases"] if m in r["availableMonths"]}
        if (
            old
            and old["release"] != "PROVISIONAL"
            and old["release"] in releases
            and (out / (m + ".json")).exists()
        ):
            continue
        info = client.api(f"data/{CODE}/SOAP/{m}?package=basic")
        check(info["siteCode"] == "SOAP" and info["productCode"] == CODE, "Wrong source")
        fs = sorted(
            [f for f in info["files"] if ".030.SWS_30_minute." in f["name"]], key=lambda f: f["name"]
        )
        if (
            old
            and old["release"] == info["release"]
            and [f["name"] for f in fs] == [n for n, _ in sources[m]]
            and (out / (m + ".json")).exists()
        ):
            continue
        check(len(fs) == 40, "Incomplete 30-minute product for " + m)

        def load(f):
            client.file(f)
            return f["name"], (client.cache / f["name"]).read_bytes()

        pos = next(f for f in info["files"] if ".sensor_positions." in f["name"])
        posrows, _ = client.file(pos)
        actual = {
            r["HOR.VER"]: round(-100 * float(r["zOffset"]), 4)
            for r in posrows
            if not r.get("effectiveEndDateTime")
        }
        check(actual == dict(zip(IDS, DEPTHS * 5)), "Review new depth metadata for " + m)
        with ThreadPoolExecutor(6) as pool:
            files = dict(pool.map(load, fs))
        h, d, s = summarize_month(m, files, info["release"])
        check(
            d["soil_specific_field"] and any(any(v is not None for v in seq) for seq in h["v"]),
            "Review new data for " + m,
        )
        by_month[m] = d
        changed[m] = h
        sources[m] = s
    # Require a complete record before replacing any published month.
    check(
        len(months)
        == (int(months[-1][:4]) - int(months[0][:4])) * 12
        + int(months[-1][5:])
        - int(months[0][5:])
        + 1,
        "Month gap",
    )
    for m, h in changed.items():
        write(out / (m + ".json"), h)
    publish(out, [by_month[m] for m in months], sources)
    return months, changed


def main():
    import argparse

    p = argparse.ArgumentParser()
    p.add_argument("--archives", type=Path, help="Offline rebuild from monthly ZIP files")
    p.add_argument("--out", type=Path, default=OUT)
    args = p.parse_args()
    if args.archives:
        build(args.archives, args.out)
        return
    from update_soap_newt_observations import Client, utc_now

    token = Path.home() / ".config/soap-newt/neon-token"
    status = args.out / "status.json"
    now = utc_now()
    try:
        check(token.stat().st_mode & 0o077 == 0, "Check token permissions")
        months, changed = refresh(Client(token.read_text().strip(), CACHE / "raw"), args.out)
    except Exception as e:
        write(status, dict(checked_at=now, status="check_failed"))
        raise SystemExit("SOAP soil moisture check failed: " + type(e).__name__)
    write(status, dict(checked_at=now, status="ok"))
    print("SOAP soil moisture:", len(months), "months through", months[-1], len(changed), "updated")


if __name__ == "__main__":
    main()
