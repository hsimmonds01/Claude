#!/usr/bin/env python3
"""Commute rain alerter.

Sends one ntfy push in the morning (default 07:30 London, Mon-Thu) when rain
is forecast for either commute window:

  - Morning commute: 07:45-09:00
  - Evening commute: 17:00-18:30

...saying how likely it is, how much (mm), how heavy at its worst, and when
the driest half-hour inside the window is. A second, *conditional* push goes
out at ~16:00 only if the evening outlook has CHANGED since the morning
(rain now expected when it wasn't, or rain that has now cleared). Dry days
send nothing at all unless ALWAYS_SEND is switched on.

Not a separate workflow: it runs as an extra step inside the dock-alerter's
workflow (.github/workflows/checks.yml), which is already pinged every
5 minutes through the commute hours by cron-job.org. Every run calls this
script; it decides for itself (London time + state.json) whether it is the
moment to send, and exits instantly otherwise. state.json is committed back
by that workflow's existing commit step, which is what stops a second run
five minutes later from sending the same message again.

Weather: Open-Meteo (free, no key) -- the same API the dock-alerter already
uses. Bank holidays: gov.uk's public JSON feed, best-effort.

Usage:
  python rain_check.py                     # auto: decide from the clock
  python rain_check.py --force morning     # send the morning brief now
  python rain_check.py --force afternoon   # run the 16:00 re-check now
  python rain_check.py --force morning --dry-run   # print, don't send
Forced runs never write state, so a test can't suppress the real message.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

# --- Settings you might want to change -------------------------------------

LONDON = ZoneInfo("Europe/London")

# Mon=0 ... Thu=3. Office days.
ACTIVE_WEEKDAYS = {0, 1, 2, 3}

MORNING_WINDOW = (time(7, 45), time(9, 0))
EVENING_WINDOW = (time(17, 0), time(18, 30))

# When the morning brief goes out. Runs arrive every ~5 min, so the first
# run at/after this time sends it. If no run arrives before MORNING_SEND_LATEST
# the brief is skipped for the day (it would be useless after you've left).
MORNING_SEND_AT = time(7, 30)
MORNING_SEND_LATEST = time(9, 0)

# The evening re-check. A 07:30 forecast for 17:30 is ten hours out; by 16:00
# it is much better. Only sends if the verdict changed.
AFTERNOON_CHECK_AT = time(16, 0)
AFTERNOON_CHECK_LATEST = time(17, 15)

# Send a short "dry both ways" message on dry days too. Off by default so the
# phone only buzzes when there's something to act on.
ALWAYS_SEND = os.environ.get("RAIN_ALWAYS_SEND", "").lower() in {"1", "true", "yes"}

# Where to check. Tooley Street (the dock-alerter's station, already public
# in this repo). Extra points -- e.g. near the office -- can be supplied via
# the RAIN_EXTRA_POINTS secret as "lat,lon;lat,lon" so they never appear in
# this public repo; the worst point wins for each window.
HOME_POINT = (51.5045, -0.0805)

# --- Thresholds ------------------------------------------------------------

# A window counts as "wet" (worth a push) when EITHER:
#   - at least WET_MM is forecast across the window, with at least
#     WET_MIN_PROB % chance; or
#   - at least SURE_WET_MM is forecast whatever the probability says.
WET_MM = 0.2
WET_MIN_PROB = 40
SURE_WET_MM = 0.5
# Below "wet" but with this chance or more, we mention "small chance" as a
# footnote in a message that's going out anyway -- never a push on its own.
MAYBE_PROB = 25

# Peak intensity labels (mm per hour). Roughly the common meteorological
# convention (light < 2.5, moderate 2.5-7.6, heavy > 7.6); "drizzle" is our
# own label for the very light end.
def intensity_label(mm_per_h: float) -> str:
    if mm_per_h < 0.5:
        return "drizzle"
    if mm_per_h < 2.5:
        return "light rain"
    if mm_per_h < 7.6:
        return "moderate rain"
    return "heavy rain"

# Extras added to a message that is already going out.
GUSTY_KMH = 40      # umbrellas struggle / cycling gets unpleasant
COLD_FEELS_C = 3    # gloves weather

# --- Plumbing --------------------------------------------------------------

WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
BANK_HOLIDAYS_URL = "https://www.gov.uk/bank-holidays.json"
HTTP_TIMEOUT = 15
STATE_FILE = Path(__file__).parent / "state.json"

# GitHub Actions passes an empty string for an unset secret -- use `or`.
NTFY_TOPIC = os.environ.get("NTFY_TOPIC_RAIN") or os.environ.get("NTFY_TOPIC") or ""


def http_get_json(url: str, params: dict | None = None):
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "commute-rain-alerter"})
    with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as resp:
        return json.load(resp)


# --- Forecast model --------------------------------------------------------

@dataclass
class Slot:
    """A forecast interval [start, end) in London time."""
    start: datetime
    end: datetime
    mm: float


@dataclass
class PointForecast:
    hourly: list[dict]          # each: start, end, mm, prob, snow, gust, feels
    slots15: list[Slot]         # 15-minute precipitation, if the API gave it


def parse_forecast(payload: dict) -> PointForecast:
    """Turn an Open-Meteo response (timezone=Europe/London) into intervals.

    Open-Meteo labels each hourly/15-min value with the END of the period it
    covers ("sum of the preceding hour"), so the value stamped 08:00 is the
    rain between 07:00 and 08:00.
    """
    def ts(s: str) -> datetime:
        return datetime.fromisoformat(s).replace(tzinfo=LONDON)

    h = payload.get("hourly") or {}
    times = h.get("time") or []
    def col(name):
        values = h.get(name) or []
        return [values[i] if i < len(values) else None for i in range(len(times))]
    precip, prob = col("precipitation"), col("precipitation_probability")
    snow, gust, feels = col("snowfall"), col("wind_gusts_10m"), col("apparent_temperature")

    hourly = []
    for i, t in enumerate(times):
        end = ts(t)
        hourly.append({
            "start": end - timedelta(hours=1), "end": end,
            "mm": precip[i] or 0.0,
            "prob": prob[i],
            "snow": snow[i] or 0.0,
            "gust": gust[i],
            "feels": feels[i],
        })

    slots15 = []
    m = payload.get("minutely_15") or {}
    mtimes, mprec = m.get("time") or [], m.get("precipitation") or []
    if mtimes and len(mprec) == len(mtimes) and all(v is not None for v in mprec):
        for t, v in zip(mtimes, mprec):
            end = ts(t)
            slots15.append(Slot(end - timedelta(minutes=15), end, float(v)))
    if slots15 and looks_interpolated(slots15):
        # Seen for London (Dec 2026): the "15-minute" series was just each
        # hourly total split into four equal quarters. Using it would invent
        # timing precision the forecast doesn't have, so fall back to hourly.
        slots15 = []
    return PointForecast(hourly, slots15)


def looks_interpolated(slots: list[Slot]) -> bool:
    """True if every clock hour's four quarter-hour values are identical."""
    by_hour: dict[datetime, list[float]] = {}
    for sl in slots:
        by_hour.setdefault(sl.start.replace(minute=0), []).append(round(sl.mm, 2))
    full = [v for v in by_hour.values() if len(v) == 4]
    return bool(full) and all(len(set(v)) == 1 for v in full)


def overlap_fraction(a_start, a_end, b_start, b_end) -> float:
    lo, hi = max(a_start, b_start), min(a_end, b_end)
    return max(0.0, (hi - lo).total_seconds()) / (a_end - a_start).total_seconds()


@dataclass
class WindowVerdict:
    name: str
    start: datetime
    end: datetime
    total_mm: float = 0.0
    max_prob: int | None = None
    peak_mm_h: float = 0.0
    peak_at: datetime | None = None
    peak_hourly: bool = False   # peak_at is the start of an hour, not a 15-min slot
    snow: bool = False
    max_gust: float | None = None
    min_feels: float | None = None
    driest: tuple[datetime, datetime, float] | None = None  # 30-min stretch

    @property
    def wet(self) -> bool:
        prob = self.max_prob if self.max_prob is not None else 100
        return (self.total_mm >= WET_MM and prob >= WET_MIN_PROB) or self.total_mm >= SURE_WET_MM

    @property
    def maybe(self) -> bool:
        return not self.wet and (self.max_prob or 0) >= MAYBE_PROB

    def to_state(self) -> dict:
        return {"wet": self.wet, "mm": round(self.total_mm, 1), "prob": self.max_prob}


def assess_window(fc: PointForecast, name: str, day: date, window: tuple[time, time]) -> WindowVerdict:
    start = datetime.combine(day, window[0], LONDON)
    end = datetime.combine(day, window[1], LONDON)
    v = WindowVerdict(name, start, end)

    for hr in fc.hourly:
        f = overlap_fraction(hr["start"], hr["end"], start, end)
        if f <= 0:
            continue
        if not fc.slots15:
            v.total_mm += hr["mm"] * f
            if hr["mm"] > v.peak_mm_h:
                v.peak_mm_h, v.peak_at, v.peak_hourly = hr["mm"], hr["start"], True
            seg = (max(hr["start"], start), min(hr["end"], end), hr["mm"] * f)
            if (seg[1] - seg[0]) >= timedelta(minutes=30) and (v.driest is None or seg[2] < v.driest[2]):
                v.driest = seg
        if hr["prob"] is not None:
            v.max_prob = max(v.max_prob or 0, int(hr["prob"]))
        if hr["snow"] > 0:
            v.snow = True
        if hr["gust"] is not None:
            v.max_gust = max(v.max_gust or 0, hr["gust"])
        if hr["feels"] is not None:
            v.min_feels = hr["feels"] if v.min_feels is None else min(v.min_feels, hr["feels"])

    if fc.slots15:
        inside = [s for s in fc.slots15 if s.start >= start and s.end <= end]
        v.total_mm = sum(s.mm for s in inside)
        for s in inside:
            rate = s.mm * 4  # mm in 15 min -> mm/h
            if rate > v.peak_mm_h:
                v.peak_mm_h, v.peak_at = rate, s.start
        # Driest 30-minute stretch (two consecutive slots) inside the window.
        best = None
        for a, b in zip(inside, inside[1:]):
            mm = a.mm + b.mm
            if best is None or mm < best[2]:
                best = (a.start, b.end, mm)
        v.driest = best
    return v


def worst(verdicts: list[WindowVerdict]) -> WindowVerdict:
    """Combine the same window across several points: take the wettest, and
    the worst-case wind/cold across all of them."""
    w = max(verdicts, key=lambda x: (x.wet, x.total_mm, x.max_prob or 0))
    gusts = [x.max_gust for x in verdicts if x.max_gust is not None]
    feels = [x.min_feels for x in verdicts if x.min_feels is not None]
    w.max_gust = max(gusts) if gusts else None
    w.min_feels = min(feels) if feels else None
    w.snow = any(x.snow for x in verdicts)
    return w


# --- Wording ---------------------------------------------------------------

def hm(t: datetime) -> str:
    return t.strftime("%H:%M")


def describe(v: WindowVerdict) -> str:
    span = f"{hm(v.start)}-{hm(v.end)}"
    prob = f"{v.max_prob}%" if v.max_prob is not None else "chance unknown"
    if not v.wet:
        if v.maybe:
            return f"{v.name} {span}: probably dry (small chance, {prob})."
        return f"{v.name} {span}: dry ({prob})."
    kind = "sleet/snow" if v.snow else intensity_label(v.peak_mm_h)
    line = f"{v.name} {span}: {kind} likely ({prob}), about {v.total_mm:.1f} mm in total"
    if v.peak_at is not None and v.peak_mm_h >= 0.5:
        if v.peak_hourly:
            line += f", heaviest {hm(v.peak_at)}-{hm(v.peak_at + timedelta(hours=1))}"
        else:
            line += f", heaviest around {hm(v.peak_at)}"
    line += "."
    if v.driest and v.driest[2] < 0.1 and v.total_mm >= 0.3:
        line += f" Dry spell: {hm(v.driest[0])}-{hm(v.driest[1])}."
    return line


def extras(vs: list[WindowVerdict]) -> list[str]:
    out = []
    gusts = [v.max_gust for v in vs if v.max_gust is not None]
    if gusts and max(gusts) >= GUSTY_KMH:
        out.append(f"Gusts up to {max(gusts):.0f} km/h, so an umbrella may not cope.")
    feels = [v.min_feels for v in vs if v.min_feels is not None]
    if feels and min(feels) <= COLD_FEELS_C:
        out.append(f"Feels like {min(feels):.0f}°C, so it's gloves weather.")
    if any(v.wet and v.peak_mm_h >= 2.5 for v in vs):
        out.append("Wet enough that the Tube may beat a Santander bike today.")
    return out


def morning_message(morning: WindowVerdict, evening: WindowVerdict) -> tuple[str, str, str, str] | None:
    """(title, body, priority, tags), or None for 'send nothing'."""
    if not (morning.wet or evening.wet):
        if not ALWAYS_SEND:
            return None
        return ("Dry commute both ways",
                "\n".join([describe(morning), describe(evening)]), "low", "sunny")
    if morning.wet and evening.wet:
        title = "Rain both ways today"
    elif morning.wet:
        title = "Rain on the way in"
    else:
        title = "Rain on the way home"
    body = "\n".join([describe(morning), describe(evening)] + extras([morning, evening]))
    heavy = any(v.wet and v.peak_mm_h >= 7.6 for v in (morning, evening))
    return title, body, ("high" if heavy else "default"), "umbrella"


def afternoon_message(evening: WindowVerdict, earlier: dict | None) -> tuple[str, str, str, str] | None:
    """Only speak up if the evening outlook changed since the morning push.

    `earlier` is what the morning run recorded for the evening window (None
    if the morning run never happened -- then any rain is news)."""
    was_wet = bool(earlier and earlier.get("wet"))
    if evening.wet and not was_wet:
        body = "\n".join([describe(evening)] + extras([evening]))
        return "Update: rain now expected on the way home", body, "default", "umbrella"
    if was_wet and not evening.wet:
        return ("Update: the way home now looks dry",
                f"This morning's rain forecast has cleared. {describe(evening)}", "low", "sunny")
    return None


# --- Side effects ----------------------------------------------------------

def fetch_point(lat: float, lon: float) -> PointForecast:
    payload = http_get_json(WEATHER_URL, {
        "latitude": lat, "longitude": lon,
        "hourly": "precipitation,precipitation_probability,snowfall,wind_gusts_10m,apparent_temperature",
        "minutely_15": "precipitation",
        "timezone": "Europe/London",
        "forecast_days": 2,
    })
    return parse_forecast(payload)


def points() -> list[tuple[float, float]]:
    pts = [HOME_POINT]
    for chunk in (os.environ.get("RAIN_EXTRA_POINTS") or "").split(";"):
        try:
            lat, lon = (float(x) for x in chunk.split(","))
            pts.append((lat, lon))
        except ValueError:
            continue  # blank or malformed -- ignore, never print (it's a secret)
    return pts


def is_bank_holiday(day: date) -> bool:
    try:
        data = http_get_json(BANK_HOLIDAYS_URL)
        events = data["england-and-wales"]["events"]
        return any(e.get("date") == day.isoformat() for e in events)
    except Exception as exc:  # best-effort: a failed lookup means "assume workday"
        print(f"Bank-holiday lookup failed ({exc.__class__.__name__}); assuming a workday.")
        return False


def send(title: str, body: str, priority: str, tags: str, dry_run: bool) -> None:
    print(f"--- {title} [{priority}] ---\n{body}")
    if dry_run:
        print("(dry run: not sent)")
        return
    if not NTFY_TOPIC:
        raise SystemExit("NTFY_TOPIC is not set -- can't send.")
    req = urllib.request.Request(
        f"https://ntfy.sh/{NTFY_TOPIC}", data=body.encode("utf-8"), method="POST",
        headers={"Title": title, "Priority": priority, "Tags": tags},
    )
    with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as resp:
        # Never print the URL: this repo's Actions logs are public.
        print(f"ntfy POST -> {resp.status}")


def load_state() -> dict:
    try:
        return json.loads(STATE_FILE.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_state(state: dict) -> None:
    STATE_FILE.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")


# --- Main ------------------------------------------------------------------

def due(now: datetime, state: dict) -> str | None:
    """Which job (if any) this run should do."""
    today = now.date().isoformat()
    t = now.time()
    if MORNING_SEND_AT <= t < MORNING_SEND_LATEST and state.get("morning", {}).get("date") != today:
        return "morning"
    if AFTERNOON_CHECK_AT <= t < AFTERNOON_CHECK_LATEST and state.get("afternoon", {}).get("date") != today:
        return "afternoon"
    return None


def run(job: str, now: datetime, state: dict, forecasts: list[PointForecast], dry_run: bool, write_state: bool) -> None:
    day = now.date()
    morning = worst([assess_window(f, "Morning", day, MORNING_WINDOW) for f in forecasts])
    evening = worst([assess_window(f, "Evening", day, EVENING_WINDOW) for f in forecasts])

    if job == "morning":
        msg = morning_message(morning, evening)
        record = {"date": day.isoformat(), "sent": msg is not None,
                  "morning": morning.to_state(), "evening": evening.to_state()}
    else:
        earlier = state.get("morning", {})
        earlier_evening = earlier.get("evening") if earlier.get("date") == day.isoformat() else None
        msg = afternoon_message(evening, earlier_evening)
        record = {"date": day.isoformat(), "sent": msg is not None, "evening": evening.to_state()}

    if msg:
        send(*msg, dry_run=dry_run)
    else:
        print(f"{job}: nothing worth sending.\n{describe(morning)}\n{describe(evening)}")

    if write_state and not dry_run:
        state[job] = record
        save_state(state)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", choices=["morning", "afternoon"])
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    now = datetime.now(LONDON)
    state = load_state()

    if args.force:
        job = args.force
    else:
        if now.weekday() not in ACTIVE_WEEKDAYS:
            return
        job = due(now, state)
        if job is None:
            return
        if is_bank_holiday(now.date()):
            print("Bank holiday -- no commute, nothing to send.")
            state[job] = {"date": now.date().isoformat(), "sent": False, "skipped": "bank holiday"}
            if not args.dry_run:
                save_state(state)
            return

    forecasts = [fetch_point(lat, lon) for lat, lon in points()]
    run(job, now, state, forecasts, args.dry_run, write_state=not args.force)


if __name__ == "__main__":
    main()
