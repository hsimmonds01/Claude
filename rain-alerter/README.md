# Commute rain alerter

A phone push (ntfy, the same app as the dock alerts) on office days
(Mon–Thu) when rain is forecast for your commute:

- **07:30 brief**, only sent if rain is likely in either window:
  - morning commute **07:45–09:00**
  - evening commute **17:00–18:30**

  It says how likely the rain is, roughly how much (mm), how heavy it gets at
  its worst and when, and any dry spell inside the window if you can shift
  when you leave. If there's a reason to, it adds wind ("umbrella may not
  cope"), cold ("gloves weather") or "the Tube may beat a Santander bike".
- **16:00 re-check**, only sent if the evening outlook has *changed* since
  07:30 (rain now expected, or rain that's cleared). A forecast made ten
  hours ahead is a lot shakier than one made one hour ahead.
- Dry days → silence. Bank holidays → silence (gov.uk feed).

Example:

> **Rain on the way home**
> Morning 07:45-09:00: dry (10%).
> Evening 17:00-18:30: moderate rain likely (80%), about 3.1 mm in total, heaviest 17:00-18:00. Dry spell: 18:00-18:30.
> Wet enough that the Tube may beat a Santander bike today.

## How it runs

There's no separate schedule. It's an extra step in the dock-alerter's
workflow (`.github/workflows/checks.yml`), which cron-job.org already pings
every 5 minutes through the commute hours. Every ping runs
`rain_check.py`, which checks London time and `state.json` and does nothing
unless it's the first run at or after 07:30 (or 16:00) that day. The step is
`continue-on-error`, so a weather outage can't break the dock alerts.

**Dependency to know about:** if the dock-alerter's workflow or its
cron-job.org job is ever switched off, this stops too.

Weather comes from Open-Meteo (free, no key), checked at Tooley Street.

## Settings

All in the top of `rain_check.py`: windows, send times, office days,
thresholds. Optional GitHub settings (none are needed):

| Name | Kind | What it does |
|---|---|---|
| `RAIN_ALWAYS_SEND` | variable | `true` = also send a short "dry both ways" message |
| `NTFY_TOPIC_RAIN` | secret | send to a different ntfy topic than the dock alerts |
| `RAIN_EXTRA_POINTS` | secret | `lat,lon;lat,lon`: also check near the office. The worst point wins. Kept as a secret because this repo is public. |

## Testing

- `python -m unittest -v` in this folder (synthetic forecasts, no network).
- Live: **Actions → Tooley Street dock check → Run workflow**, choose
  `rain_morning` or `rain_afternoon`. Tick *dry run* to only print the message
  in the log. Manual runs never write `state.json`, so they can't suppress
  the real one.

## Known limit: timing is hour-by-hour

For London, Open-Meteo's "15-minute" rain series turned out (Dec 2026) to be
each hour's total split into four equal parts, so it carries no extra timing
detail. The script detects that and falls back to hourly wording ("heaviest
17:00-18:00") rather than suggesting a precision the forecast doesn't have.
If a genuinely finer series appears, it gets used automatically.
