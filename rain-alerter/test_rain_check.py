"""Synthetic-data tests for rain_check.py (no network). Run: python -m unittest -v"""

import json
import tempfile
import unittest
from datetime import date, datetime, time, timedelta
from pathlib import Path
from unittest import mock

import rain_check as rc

DAY = date(2026, 12, 17)  # a Thursday


def payload(hourly_mm=None, hourly_prob=None, slots15=None, gust=20, feels=8, snow=None):
    """Build an Open-Meteo-shaped payload for DAY.

    hourly_mm / hourly_prob / snow: {end_hour: value}; slots15: {"HH:MM" end: mm}.
    """
    hourly_mm, hourly_prob, snow = hourly_mm or {}, hourly_prob or {}, snow or {}
    times = [f"{DAY.isoformat()}T{h:02d}:00" for h in range(24)]
    p = {"hourly": {
        "time": times,
        "precipitation": [hourly_mm.get(h, 0.0) for h in range(24)],
        "precipitation_probability": [hourly_prob.get(h, 5) for h in range(24)],
        "snowfall": [snow.get(h, 0.0) for h in range(24)],
        "wind_gusts_10m": [gust] * 24,
        "apparent_temperature": [feels] * 24,
    }}
    if slots15 is not None:
        start = datetime.combine(DAY, time(0, 15))
        mt = [(start + timedelta(minutes=15 * i)).strftime("%Y-%m-%dT%H:%M") for i in range(95)]
        p["minutely_15"] = {"time": mt, "precipitation": [slots15.get(t[-5:], 0.0) for t in mt]}
    return p


def verdicts(p):
    fc = rc.parse_forecast(p)
    return (rc.assess_window(fc, "Morning", DAY, rc.MORNING_WINDOW),
            rc.assess_window(fc, "Evening", DAY, rc.EVENING_WINDOW))


class WindowMaths(unittest.TestCase):
    def test_hourly_overlap_uses_preceding_hour_convention(self):
        # Value stamped 08:00 covers 07:00-08:00; window 07:45-09:00 gets a quarter of it.
        m, _ = verdicts(payload(hourly_mm={8: 2.0, 9: 1.0}, hourly_prob={8: 80, 9: 60}))
        self.assertAlmostEqual(m.total_mm, 2.0 * 0.25 + 1.0)
        self.assertEqual(m.max_prob, 80)
        self.assertTrue(m.wet)

    def test_rain_outside_window_is_ignored(self):
        # 07:00 stamp = 06:00-07:00, before the window. 20:00 stamp = after evening window.
        m, e = verdicts(payload(hourly_mm={7: 5.0, 20: 5.0}, hourly_prob={7: 90, 20: 90}))
        self.assertFalse(m.wet)
        self.assertFalse(e.wet)

    def test_15min_data_preferred_and_gives_timing(self):
        slots = {"17:15": 0.0, "17:30": 0.0, "17:45": 0.5, "18:00": 1.0, "18:15": 0.2, "18:30": 0.0}
        _, e = verdicts(payload(hourly_mm={18: 9.9}, hourly_prob={18: 70}, slots15=slots))
        self.assertAlmostEqual(e.total_mm, 1.7)          # from 15-min, not the hourly 9.9
        self.assertEqual(rc.hm(e.peak_at), "17:45")      # slot 17:45-18:00 had 1.0 mm
        self.assertAlmostEqual(e.peak_mm_h, 4.0)
        self.assertEqual((rc.hm(e.driest[0]), rc.hm(e.driest[1])), ("17:00", "17:30"))
        self.assertIn("Dry spell: 17:00-17:30", rc.describe(e))

    def test_interpolated_15min_is_discarded(self):
        # Real London shape: each hour's total split into four equal quarters.
        slots = {"18:15": 0.83, "18:30": 0.83, "18:45": 0.83, "19:00": 0.83}
        fc = rc.parse_forecast(payload(hourly_mm={19: 3.3}, hourly_prob={19: 100}, slots15=slots))
        self.assertEqual(fc.slots15, [])
        e = rc.assess_window(fc, "Evening", DAY, rc.EVENING_WINDOW)
        self.assertIn("heaviest 18:00-19:00", rc.describe(e))

    def test_hourly_dry_spell(self):
        # Rain 08:00-09:00 only -> 07:45-08:00 is too short to count, so no dry spell
        # in the morning; evening rain only 18:00-19:00 -> 17:00-18:00 is dry.
        _, e = verdicts(payload(hourly_mm={19: 2.0}, hourly_prob={19: 90}))
        self.assertIn("Dry spell: 17:00-18:00", rc.describe(e))

    def test_low_prob_trace_is_not_wet(self):
        m, _ = verdicts(payload(hourly_mm={9: 0.3}, hourly_prob={9: 20}))
        self.assertFalse(m.wet)

    def test_big_amount_is_wet_even_if_prob_low(self):
        m, _ = verdicts(payload(hourly_mm={9: 1.0}, hourly_prob={9: 30}))
        self.assertTrue(m.wet)

    def test_maybe(self):
        m, _ = verdicts(payload(hourly_mm={9: 0.05}, hourly_prob={9: 30}))
        self.assertTrue(m.maybe)
        self.assertIn("small chance", rc.describe(m))

    def test_missing_15min_falls_back_to_hourly(self):
        p = payload(hourly_mm={9: 1.0}, hourly_prob={9: 80})
        p["minutely_15"] = {"time": ["2026-12-17T00:15"], "precipitation": [None]}
        m, _ = verdicts(p)
        self.assertAlmostEqual(m.total_mm, 1.0)

    def test_worst_point_wins(self):
        dry = rc.assess_window(rc.parse_forecast(payload()), "Morning", DAY, rc.MORNING_WINDOW)
        wet = rc.assess_window(rc.parse_forecast(payload(hourly_mm={9: 2}, hourly_prob={9: 90}, gust=10)),
                               "Morning", DAY, rc.MORNING_WINDOW)
        w = rc.worst([dry, wet])
        self.assertTrue(w.wet)
        self.assertEqual(w.max_gust, 20)  # gust from the dry point is higher


class Messages(unittest.TestCase):
    def test_dry_day_sends_nothing(self):
        m, e = verdicts(payload())
        self.assertIsNone(rc.morning_message(m, e))

    def test_dry_day_with_always_send(self):
        m, e = verdicts(payload())
        with mock.patch.object(rc, "ALWAYS_SEND", True):
            self.assertEqual(rc.morning_message(m, e)[0], "Dry commute both ways")

    def test_evening_only(self):
        m, e = verdicts(payload(hourly_mm={18: 1.5, 19: 1.0}, hourly_prob={18: 70, 19: 60}))
        title, body, prio, tags = rc.morning_message(m, e)
        self.assertEqual(title, "Rain on the way home")
        self.assertIn("Morning 07:45-09:00: dry", body)
        self.assertIn("light rain likely (70%)", body)
        self.assertEqual(tags, "umbrella")

    def test_heavy_cold_gusty(self):
        m, e = verdicts(payload(hourly_mm={9: 9.0}, hourly_prob={9: 95}, gust=55, feels=1))
        title, body, prio, _ = rc.morning_message(m, e)
        self.assertEqual(prio, "high")
        self.assertIn("heavy rain", body)
        self.assertIn("Gusts up to 55 km/h", body)
        self.assertIn("Feels like 1°C", body)
        self.assertIn("Tube", body)

    def test_snow_label(self):
        m, e = verdicts(payload(hourly_mm={9: 1.0}, hourly_prob={9: 80}, snow={9: 0.5}))
        self.assertIn("sleet/snow", rc.describe(m))

    def test_afternoon_only_on_change(self):
        _, wet = verdicts(payload(hourly_mm={18: 2}, hourly_prob={18: 80}))
        _, dry = verdicts(payload())
        self.assertIsNone(rc.afternoon_message(wet, {"wet": True}))
        self.assertIsNone(rc.afternoon_message(dry, {"wet": False}))
        self.assertIn("now expected", rc.afternoon_message(wet, {"wet": False})[0])
        self.assertIn("now looks dry", rc.afternoon_message(dry, {"wet": True})[0])
        self.assertIn("now expected", rc.afternoon_message(wet, None)[0])  # morning missed


class Scheduling(unittest.TestCase):
    def at(self, hh, mm):
        return datetime.combine(DAY, time(hh, mm), rc.LONDON)

    def test_due(self):
        self.assertIsNone(rc.due(self.at(7, 25), {}))
        self.assertEqual(rc.due(self.at(7, 30), {}), "morning")
        self.assertIsNone(rc.due(self.at(7, 35), {"morning": {"date": DAY.isoformat()}}))
        self.assertIsNone(rc.due(self.at(9, 5), {}))  # too late to be useful
        self.assertEqual(rc.due(self.at(16, 5), {}), "afternoon")
        self.assertIsNone(rc.due(self.at(16, 10), {"afternoon": {"date": DAY.isoformat()}}))

    def test_run_records_state_and_dedupes(self):
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.object(rc, "STATE_FILE", Path(d) / "state.json"), \
                mock.patch.object(rc, "send") as send:
            fc = [rc.parse_forecast(payload(hourly_mm={18: 2}, hourly_prob={18: 80}))]
            state = {}
            rc.run("morning", self.at(7, 30), state, fc, dry_run=False, write_state=True)
            self.assertEqual(send.call_count, 1)
            saved = json.loads((Path(d) / "state.json").read_text())
            self.assertTrue(saved["morning"]["evening"]["wet"])
            self.assertIsNone(rc.due(self.at(7, 35), saved))
            # 16:00 re-check with the same forecast: unchanged -> silent.
            rc.run("afternoon", self.at(16, 0), saved, fc, dry_run=False, write_state=True)
            self.assertEqual(send.call_count, 1)

    def test_extra_points_from_env(self):
        with mock.patch.dict("os.environ", {"RAIN_EXTRA_POINTS": "51.5,-0.1; bad ;"}):
            self.assertEqual(rc.points(), [rc.HOME_POINT, (51.5, -0.1)])


if __name__ == "__main__":
    unittest.main()
