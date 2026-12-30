import unittest
from update_soap_newt_soil import IDS, average, calibration, summarize_month


class SoilTests(unittest.TestCase):
    def test_methods(self):
        self.assertEqual(calibration("0", "100"), "S")
        self.assertEqual(calibration("99", "0"), "F")
        self.assertEqual(calibration("", ""), "?")
        self.assertEqual(calibration("40", "60"), "M")
        self.assertEqual(average([0, 200], ["F", "F"], 2), (100, "F"))
        self.assertEqual(average([0, None], ["F", "-"], 2), (None, "-"))
        self.assertEqual(average([0, 200], ["F", "S"], 2), (None, "M"))
        self.assertEqual(average([1] * 35, ["S"] * 35, 36), (None, "-"))
        self.assertEqual(average([1] * 36, ["S"] * 36, 36), (1, "S"))

    def test_profile(self):
        rows = "startDateTime,endDateTime,VSWCsoilSpecificMean,VSWCsoilSpecificFinalQF,VSWCfactoryMean\n"
        for i in range(40):
            t = lambda k: f"2024-02-01T{k // 2:02}:{k % 2 * 30:02}:00Z"
            rows += f"{t(i)},{t(i + 1)},0.12,{int(i in (0, 2, 4, 6))},0.25\n"
        data = {
            f"NEON.D17.SOAP.DP1.00094.001.{k}.030.SWS_30_minute.2024-02.basic.test.csv": rows.encode()
            for k in IDS
        }
        h, d, s = summarize_month("2024-02", data, "PROVISIONAL")
        self.assertEqual(len(s), 40)
        self.assertEqual(len(h["v"][0]), 29 * 24)
        self.assertEqual(h["v"][0][:5], (None, None, None, None, 12000))
        self.assertEqual(d["v"][0][:2], (12000, None))
        self.assertEqual(d["count"][0][:2], [36, 0])
        self.assertEqual(d["c"][0][:2], "S-")
        data.popitem()
        with self.assertRaises(ValueError):
            summarize_month("2024-02", data, "PROVISIONAL")
