/*
 * Where the numbers come from. Each source has a live loader and a mock (used
 * with ?mock=1 for previews and for testing without network).
 *
 * VERIFIED against live responses on 20 Dec 2026: Open-Meteo (same as
 * rain-alerter), TfL BikePoint / Line Status / Line Arrivals, ESPN schedule.
 * See PLAN.md for what is still unverified.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;

  // ---------------------------------------------------------------- weather
  // Open-Meteo (free, no key). Same point + windows as rain-alerter.

  const WMO = {
    0: ["Clear", "☀️"], 1: ["Mostly clear", "🌤️"], 2: ["Partly cloudy", "⛅"], 3: ["Overcast", "☁️"],
    45: ["Fog", "🌫️"], 48: ["Fog", "🌫️"], 51: ["Drizzle", "🌦️"], 53: ["Drizzle", "🌦️"], 55: ["Drizzle", "🌦️"],
    61: ["Light rain", "🌧️"], 63: ["Rain", "🌧️"], 65: ["Heavy rain", "🌧️"], 66: ["Freezing rain", "🌧️"], 67: ["Freezing rain", "🌧️"],
    71: ["Light snow", "🌨️"], 73: ["Snow", "🌨️"], 75: ["Heavy snow", "🌨️"], 77: ["Snow grains", "🌨️"],
    80: ["Showers", "🌦️"], 81: ["Showers", "🌧️"], 82: ["Heavy showers", "⛈️"], 85: ["Snow showers", "🌨️"], 86: ["Snow showers", "🌨️"],
    95: ["Thunderstorm", "⛈️"], 96: ["Thunderstorm", "⛈️"], 99: ["Thunderstorm", "⛈️"],
  };
  CT.weatherLabel = (code) => WMO[code] || ["—", "🌡️"];

  // Same thresholds as rain-alerter/rain_check.py so the screen and the
  // phone push never disagree.
  const WET_MM = 0.2, WET_MIN_PROB = 40, SURE_WET_MM = 0.5, MAYBE_PROB = 25;

  // hourly arrays -> verdict for one window on one day ("YYYY-MM-DD").
  CT.rainVerdict = function (hourly, ymd, range) {
    const from = CT.toMinutes(range[0]), to = CT.toMinutes(range[1]);
    let mm = 0, prob = 0, peak = 0, n = 0;
    hourly.time.forEach((t, i) => {
      if (!t.startsWith(ymd)) return;
      const hourStart = CT.toMinutes(t.slice(11, 16));
      // count an hour if any part of it overlaps the window
      if (hourStart + 60 <= from || hourStart >= to) return;
      const overlap = (Math.min(hourStart + 60, to) - Math.max(hourStart, from)) / 60;
      const p = hourly.precipitation[i] || 0;
      mm += p * overlap;
      peak = Math.max(peak, p);
      prob = Math.max(prob, hourly.precipitation_probability ? hourly.precipitation_probability[i] || 0 : 0);
      n++;
    });
    const wet = (mm >= WET_MM && prob >= WET_MIN_PROB) || mm >= SURE_WET_MM;
    const maybe = !wet && prob >= MAYBE_PROB;
    return { wet, maybe, mm: Math.round(mm * 10) / 10, prob, peak, hours: n };
  };

  // Should the fox bring the umbrella out? Yes if any commute window TODAY that
  // has not finished yet is wet. So rain at 17:00 shows the umbrella from the
  // morning, and once 18:30 has passed it is put away. "maybe" is not enough
  // (a wrong umbrella is cheaper than a missed one, but a permanent one is noise).
  // Pure function of its inputs so it can be tested with made-up weather.
  CT.umbrellaDue = function (hourly, date) {
    if (!hourly || !hourly.time) return false;
    const t = CT.london(date || CT.now());
    return [cfg.commute.morning, cfg.commute.evening].some(
      (win) => t.minutes < CT.toMinutes(win[1]) && CT.rainVerdict(hourly, t.ymd, win).wet);
  };

  CT.defineSource("weather", {
    every: cfg.refresh.weather,
    async load() {
      const p = cfg.weatherPoint;
      const q = new URLSearchParams({
        latitude: p.lat, longitude: p.lon, timezone: "Europe/London", forecast_days: 2,
        current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day",
        hourly: "temperature_2m,precipitation,precipitation_probability,weather_code",
        daily: "temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max",
      });
      return CT.fetchJSON("https://api.open-meteo.com/v1/forecast?" + q);
    },
    mock: () => CT.mockData.weather(),
  });

  // ------------------------------------------------------------------ bikes
  // TfL BikePoint -- same endpoint and fields as dock-alerter/check_docks.py.

  function parseBikePoint(json) {
    const props = {};
    (json.additionalProperties || []).forEach((p) => (props[p.key] = p.value));
    const num = (k) => (k in props ? Number(props[k]) : null);
    const bikes = num("NbBikes"), ebikes = num("NbEBikes"), std = num("NbStandardBikes");
    return {
      name: (json.commonName || "").split(",")[0],
      bikes,
      ebikes,
      standard: std !== null ? std : bikes !== null && ebikes !== null ? bikes - ebikes : bikes,
      emptyDocks: num("NbEmptyDocks"),
      totalDocks: num("NbDocks"),
    };
  }
  CT.parseBikePoint = parseBikePoint;

  CT.defineSource("bikes", {
    every: cfg.refresh.bikes,
    async load() {
      const docks = [cfg.homeDock, cfg.workDock, cfg.backupDock].filter(Boolean);
      const out = {};
      await Promise.all(docks.map(async (d) => {
        out[d.id] = Object.assign({ label: d.label }, parseBikePoint(await CT.fetchJSON("https://api.tfl.gov.uk/BikePoint/" + d.id)));
      }));
      return out;
    },
    mock: () => CT.mockData.bikes(),
  });

  // The two dock cards: [{label, n, unit, note}, ...]. Pure, so it can be tested.
  //   home dock set    -> where you start, then where you finish. If the work
  //                       dock is no use (full / no bikes) the backup takes its place.
  //   only a backup    -> the work dock and its backup, side by side.
  CT.dockCards = function (c, bikes, morning, mock) {
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const card = (dock, d, want) => {
      if (!d) return { label: dock ? dock.label : "Home", n: null, unit: "", note: dock ? "" : "set homeDock in config.local.js" };
      return want === "bikes"
        ? { label: dock.label, n: d.standard ?? d.bikes, unit: "bikes", note: d.ebikes ? "+" + plural(d.ebikes, "e-bike") : "" }
        : { label: dock.label, n: d.emptyDocks, unit: "docks free", note: d.totalDocks ? `of ${d.totalDocks}` : "" };
    };
    const workWant = morning ? "docks" : "bikes";
    const work = card(c.workDock, bikes[c.workDock.id], workWant);
    const backup = c.backupDock ? card(c.backupDock, bikes[c.backupDock.id], workWant) : null;
    if (!c.homeDock && backup) return [work, backup];

    let workCard = work;
    if (backup && backup.n) {
      workCard = work.n === 0
        ? Object.assign({}, backup, { note: `${work.label} ${morning ? "is full" : "has none"}` })
        : Object.assign({}, work, { note: `${backup.label}: ${backup.n}` });
    }
    const homeDock = c.homeDock || (mock ? { id: Object.keys(bikes)[0], label: "Home" } : null);
    const home = card(homeDock, homeDock && bikes[homeDock.id], morning ? "bikes" : "docks");
    return morning ? [home, workCard] : [workCard, home];
  };

  // ------------------------------------------------------------------- tube
  // /Line/{id}/Status (severity 10 = Good Service) and
  // /Line/{id}/Arrivals/{stop}?direction=inbound|outbound (seconds to station).

  CT.defineSource("tube", {
    every: cfg.refresh.tube,
    async load() {
      const t = cfg.tube;
      const status = await CT.fetchJSON(`https://api.tfl.gov.uk/Line/${t.line}/Status`);
      const ls = (status[0] && status[0].lineStatuses) || [];
      const worst = ls.slice().sort((a, b) => a.statusSeverity - b.statusSeverity)[0] || {};
      let departures = null, stations = null;
      if (t.stations) {
        const qs = t.direction ? "?direction=" + encodeURIComponent(t.direction) : "";
        // One station failing must not blank the other, or the line status.
        const got = await Promise.allSettled(t.stations.map((s) => CT.fetchJSON(`https://api.tfl.gov.uk/Line/${t.line}/Arrivals/${s.id}${qs}`)));
        stations = t.stations.map((s, i) => ({
          label: s.label,
          mins: got[i].status === "fulfilled" ? got[i].value.map((a) => Math.floor(a.timeToStation / 60)).sort((a, b) => a - b).slice(0, 3) : [],
        }));
      } else if (t.stationId) {
        const qs = t.direction ? "?direction=" + encodeURIComponent(t.direction) : "";
        const arr = await CT.fetchJSON(`https://api.tfl.gov.uk/Line/${t.line}/Arrivals/${t.stationId}${qs}`);
        departures = arr
          .sort((a, b) => a.timeToStation - b.timeToStation)
          .slice(0, 4)
          .map((a) => ({ mins: Math.floor(a.timeToStation / 60), towards: (a.towards || a.destinationName || "").replace(/ Underground Station$/, "") }));
      }
      return {
        status: worst.statusSeverityDescription || "Unknown",
        good: worst.statusSeverity === 10 || worst.statusSeverityDescription === "Good Service",
        reason: worst.reason || "",
        departures, stations,
      };
    },
    mock: () => CT.mockData.tube(),
  });

  // ---------------------------------------------------------------- chelsea
  // ESPN's public but undocumented site API -- could change without notice,
  // so it's kept behind one parse function. Events arrive unsorted; scores
  // are objects ({displayValue}) on results and absent on fixtures.

  function parseEspnEvent(ev) {
    const comp = (ev.competitions || [])[0] || {};
    const teams = (comp.competitors || []).map((c) => ({
      side: c.homeAway,
      name: (c.team && (c.team.shortDisplayName || c.team.displayName)) || "?",
      abbr: (c.team && c.team.abbreviation) || "?",
      id: c.team && String(c.team.id),
      score: c.score && typeof c.score === "object" ? c.score.displayValue : c.score,
    }));
    const st = (comp.status || ev.status || {}).type || {};
    return {
      date: new Date(ev.date),
      comp: (ev.league && ev.league.abbreviation) || (comp.type && comp.type.abbreviation) || "",
      home: teams.find((t) => t.side === "home") || teams[0],
      away: teams.find((t) => t.side === "away") || teams[1],
      state: st.state || "pre", // pre | in | post
      clock: st.shortDetail || st.detail || "",
    };
  }
  CT.parseEspnEvent = parseEspnEvent;

  CT.defineSource("chelsea", {
    every: () => cfg.refresh.chelsea,
    async load() {
      const c = cfg.chelsea;
      const base = `https://site.api.espn.com/apis/site/v2/sports/soccer/${c.league}/teams/${c.espnTeamId}/schedule`;
      const got = await Promise.allSettled([CT.fetchJSON(base), CT.fetchJSON(base + "?fixture=true")]);
      if (got.every((g) => g.status === "rejected")) throw got[0].reason;
      const [results, fixtures] = got.map((g) => (g.status === "fulfilled" && g.value) || { events: [] });
      const all = [...(results.events || []), ...(fixtures.events || [])].map(parseEspnEvent);
      const now = CT.now();
      const live = all.find((e) => e.state === "in") || null;
      const last = all.filter((e) => e.state === "post").sort((a, b) => b.date - a.date)[0] || null;
      const next = all.filter((e) => e.state === "pre" && e.date > now).sort((a, b) => a.date - b.date)[0] || null;
      return { live, last, next };
    },
    mock: () => CT.mockData.chelsea(),
  });

  // ---- Chelsea: goal detection + live-aware refresh ---------------------------

  // True only when it is the SAME match in both snapshots and Chelsea's own
  // score went up. First load (no prev), opponent goals and VAR score drops
  // are all false. Scores arrive as strings or null.
  CT.chelseaScored = function (prevLive, nextLive, teamId) {
    if (!prevLive || !nextLive) return false;
    const id = String(teamId !== undefined && teamId !== null ? teamId : (cfg.chelsea && cfg.chelsea.espnTeamId));
    const same = (a, b) => a && b && String(a.id) === String(b.id);
    const t = (d) => new Date(d).getTime();
    if (!(t(prevLive.date) === t(nextLive.date)) || isNaN(t(nextLive.date))) return false;
    if (!same(prevLive.home, nextLive.home) || !same(prevLive.away, nextLive.away)) return false;
    const side = String(nextLive.home.id) === id ? "home" : String(nextLive.away.id) === id ? "away" : null;
    if (!side) return false;
    const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
    const before = num(prevLive[side].score), after = num(nextLive[side].score);
    return Number.isFinite(before) && Number.isFinite(after) && after > before;
  };

  const GOAL_MS = 8000;
  CT.goalUntil = 0; // real Date.now() value; screens show GOAL! until then
  (function hookGoals() {
    const src = CT.sources.chelsea;
    let prevLive = null;
    src.on((s) => {
      const live = (s.value && s.value.live) || null;
      let scored = false;
      try { scored = CT.chelseaScored(prevLive, live, cfg.chelsea && cfg.chelsea.espnTeamId); } catch (e) { /* never break data */ }
      prevLive = live;
      if (!scored) return;
      CT.goalUntil = Date.now() + GOAL_MS;
      try { CT.fx && CT.fx.play("streamers", GOAL_MS); } catch (e) { /* art is optional */ }
      CT.refreshScene && CT.refreshScene(); // defined in main.js, which loads later
    });

    // Refresh every chelseaLive seconds while a match is live, otherwise the
    // normal rate. A self-rescheduling timeout (not setInterval) so the rate
    // can change; `gen` makes a stop()/start() during a fetch harmless.
    let gen = 0;
    const secs = () => {
      const r = cfg.refresh || {};
      const live = src.value && src.value.live;
      if (CT.mock && CT.mockData.chelseaDelay) { const d = CT.mockData.chelseaDelay(); if (d) return d; }
      return live ? (r.chelseaLive || 30) : (r.chelsea || 120);
    };
    function cycle(my) {
      Promise.resolve(src.refresh()).then(() => {
        if (my !== gen || !src.timer) return;
        src.timer = setTimeout(() => cycle(my), Math.max(1, secs()) * 1000);
      });
    }
    src.start = function () {
      if (src.timer) return;
      src.timer = setTimeout(() => {}, 0); // placeholder so "running" is true during the first fetch
      cycle(++gen);
    };
    src.stop = function () { gen++; clearTimeout(src.timer); src.timer = null; };
  })();

  // ----------------------------------------------------------------- claude
  // From the PC hub (hub/hub.py), which hears from Claude Code hooks.

  CT.defineSource("claude", {
    every: cfg.claude.pollSeconds,
    load: () => CT.fetchJSON(CT.hub("/claude/state"), { timeout: 4000 }),
    mock: () => CT.mockData.claude(),
  });

  // ---------------------------------------------------------------- spotify
  // The hub (hub/spotify.py) holds the login and hands over only the song:
  //   {setup:false} | {setup:true, relogin:true} | {setup:true, waiting:true}
  //   {setup:true, playing, title, artist, art, progress, duration}

  CT.defineSource("spotify", {
    every: 5,
    async load() {
      // Opened from disk with no hub: nothing to ask.
      if (!cfg.hubUrl && location.protocol === "file:") return { setup: false };
      // Only ask while the screen is showing: Spotify limits how often we may.
      const src = CT.sources.spotify;
      if (src.value && CT.current && CT.current() !== "spotify") return src.value;
      return CT.fetchJSON(CT.hub("/spotify/now"), { timeout: 12000 });
    },
    mock: () => CT.mockData.spotify(),
  });
})();
