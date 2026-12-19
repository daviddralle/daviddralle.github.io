from datetime import datetime, timezone
import unittest
from unittest.mock import patch

import forecast as f


START = datetime(2026, 12, 19, 6, tzinfo=timezone.utc)


def payload(amounts):
    h = {"time": [int(START.timestamp()) + 3600 * i for i in range(1, f.HOURS + 1)]}
    units = {}
    for i, p in enumerate(amounts):
        suffix = f"_member{i:02d}" if i else ""
        for k, value in zip(f.UNITS, [p, 10, 50]):
            h[k + suffix] = [value] * f.HOURS
            units[k + suffix] = f.UNITS[k]
    return dict(hourly=h, hourly_units=units, latitude=39, longitude=-122)


class TestForecast(unittest.TestCase):
    def test_member_aggregation(self):
        data = payload([0, 0])
        data["hourly"]["precipitation"][:2] = [-.02, .253]
        data["hourly"]["precipitation_member01"][11:13] = [.254, 2]
        model = f.process("ncep_gefs_seamless", data, START)
        self.assertEqual(model["wet"][:3], [50, 50, 0])
        self.assertEqual(model["clipped_hours"], 1)
        self.assertEqual(model["members"][1]["total"][:2], [.254, 2.254])
        self.assertEqual(model["temp"][0], 10)
        self.assertEqual(model["cloud"][0], 50)
        self.assertEqual(model["total"][-1], 1.2535)

    def test_short_ensemble_cannot_decrease_totals_or_count_as_dry(self):
        short = payload([3, 3, 3])
        short["hourly"]["precipitation_member01"][21] = None
        a = f.process("ecmwf_ifs025_ensemble", short, START)
        b = f.process("ncep_gefs_seamless", payload([0, 1]), START)
        self.assertEqual(a["total"], [36])
        combined = f.summarize([a, b])
        self.assertEqual(combined["count"][:2], [2, 1])
        self.assertEqual(combined["total"][:2], [21, 27])
        self.assertEqual(combined["wet"][:2], [75, 50])

    def test_single_forecast_has_no_probabilities(self):
        d = payload([0])
        d["hourly"]["cloud_cover"][0] = None
        m = f.process("gfs_global", d, START)
        self.assertIsNone(m["cloud"][0])
        self.assertEqual(m["wet"], [None]*30)
        self.assertEqual(m["total"], [0]*30)

    def test_invalid_time_units_and_values(self):
        for key, val in [("time", 0), ("precipitation", -1), ("temperature_2m", None)]:
            d = payload([0])
            d["hourly"][key][0] = val
            with self.assertRaises(ValueError):
                f.process("gfs_global", d, START)
        d = payload([0])
        d["hourly_units"]["precipitation"] = "inch"
        with self.assertRaises(ValueError):
            f.process("gfs_global", d, START)

    @patch.object(f, "fetch")
    def test_reject_incomplete_horizon(self, fetch):
        def short(model, start):
            d = payload([0, 1] if model in f.ENSEMBLES else [0])
            d["hourly"]["precipitation"][-1] = None
            return d
        fetch.side_effect = short
        with self.assertRaisesRegex(ValueError, "coverage"):
            f.build(START)


if __name__ == "__main__":
    unittest.main()
