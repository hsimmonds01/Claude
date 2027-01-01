/*
 * Made-up data for previews (?mock=1). Shapes match the live sources.
 * Nothing here is real -- safe for a public repo.
 */
(function () {
  "use strict";
  const CT = window.CT;

  function hourlyFor(ymd, rainy) {
    const time = [], precipitation = [], precipitation_probability = [], temperature_2m = [], weather_code = [];
    for (let h = 0; h < 24; h++) {
      time.push(`${ymd}T${String(h).padStart(2, "0")}:00`);
      const evening = h >= 16 && h <= 19;
      precipitation.push(rainy && evening ? [0.4, 1.2, 0.8, 0.2][h - 16] : 0);
      precipitation_probability.push(rainy && evening ? [45, 70, 65, 40][h - 16] : 10);
      temperature_2m.push(4 + Math.round(4 * Math.sin(((h - 8) / 24) * Math.PI * 2) * 10) / 10);
      weather_code.push(rainy && evening ? 61 : 2);
    }
    return { time, precipitation, precipitation_probability, temperature_2m, weather_code };
  }

  // ?goal=1 (with live=1): the match starts 1-1 and Chelsea score on the 2nd
  // refresh, which is scheduled ~1.5 s after start so the real detection path
  // can be previewed.
  let chelseaCalls = 0;
  const matchStart = new Date(Date.now() - 67 * 6e4);

  CT.mockData = {
    chelseaDelay() {
      const on = CT.params.get("goal") === "1" && CT.params.get("live") === "1";
      return on && chelseaCalls === 1 ? 1.5 : null;
    },
    weather() {
      const ymd = CT.london().ymd;
      const tomorrow = CT.london(new Date(CT.now().getTime() + 864e5)).ymd;
      // ?rain=0 gives a completely dry day (for the dry-commute preview)
      const a = hourlyFor(ymd, CT.params.get("rain") !== "0"), b = hourlyFor(tomorrow, false);
      const hourly = {};
      Object.keys(a).forEach((k) => (hourly[k] = a[k].concat(b[k])));
      return {
        current: { temperature_2m: 6.4, apparent_temperature: 3.1, weather_code: 2, wind_speed_10m: 14, is_day: 1 },
        hourly,
        daily: {
          time: [ymd], temperature_2m_max: [8.2], temperature_2m_min: [2.9],
          sunrise: [`${ymd}T08:02`], sunset: [`${ymd}T15:54`], precipitation_probability_max: [70],
        },
      };
    },
    bikes() {
      const out = {};
      const home = CT.config.homeDock || { id: "MOCK_HOME", label: "Home" };
      out[home.id] = { label: home.label, name: "Home dock", bikes: 6, ebikes: 2, standard: 4, emptyDocks: 12, totalDocks: 18 };
      const work = CT.config.workDock;
      out[work.id] = { label: work.label, name: "Tooley Street", bikes: 19, ebikes: 1, standard: 18, emptyDocks: 3, totalDocks: 22 };
      const b = CT.config.backupDock;
      if (b) {
        out[b.id] = { label: b.label, name: "Backup", bikes: 7, ebikes: 2, standard: 5, emptyDocks: 9, totalDocks: 20 };
        if (CT.params.get("full") === "1") out[work.id].emptyDocks = 0; // ?full=1: the work dock is full
      }
      return out;
    },
    tube() {
      // ?tube=suspended: the longest status text, to test layout
      const bad = CT.params.get("tube") === "suspended";
      return {
        status: bad ? "Part Suspended" : "Minor Delays", good: false, reason: "Northern Line: Minor delays due to an earlier signal failure.",
        stations: CT.config.tube.stations ? CT.config.tube.stations.map((s, i) => ({ label: s.label, mins: [1 + i, 5 + i, 11 + i] })) : null,
        departures: [{ mins: 2, towards: "Morden" }, { mins: 5, towards: "Kennington" }, { mins: 9, towards: "Morden" }],
      };
    },
    chelsea() {
      const now = CT.now();
      const live = CT.params.get("live") === "1";
      const goal = CT.params.get("goal") === "1";
      const chelseaScore = goal && chelseaCalls++ === 0 ? "1" : "2";
      const t = (id, name, abbr, side, score) => ({ id, name, abbr, side, score });
      // ?names=long: the longest realistic team name, to test layout
      const far = CT.params.get("names") === "long" ? "Wolverhampton Wanderers" : null;
      return {
        live: live ? { date: goal ? matchStart : now, comp: "PL", state: "in", clock: "67'", home: t("363", "Chelsea", "CHE", "home", chelseaScore), away: t("1", far || "Visitors FC", "VIS", "away", "1") } : null,
        last: { date: new Date(now - 4 * 864e5), comp: "PL", state: "post", clock: "FT", home: t("2", far || "Rivals", "RIV", "home", "0"), away: t("363", "Chelsea", "CHE", "away", "3") },
        next: { date: new Date(now.getTime() + 3 * 864e5 + 3 * 36e5), comp: "PL", state: "pre", clock: "", home: t("363", "Chelsea", "CHE", "home", null), away: t("3", far || "Someone United", "SOM", "away", null) },
      };
    },
    claude() {
      const now = Date.now();
      const which = CT.params.get("claude") || "needs";
      const longText = CT.params.get("long") === "1";
      const sessions = {
        needs: [
          { id: "a", state: "needs_you", project: longText ? "a-very-long-project-folder-name-for-testing" : "carthing", message: longText ? "Claude needs your permission to use Bash to run a very long command that goes on and on" : "Claude needs your permission to use Bash", updated: now - 40e3 },
          { id: "b", state: "working", project: "dock-alerter", message: "", updated: now - 90e3 },
        ],
        working: [{ id: "b", state: "working", project: "dock-alerter", message: "", updated: now - 200e3 }],
        done: [{ id: "c", state: "done", project: "fpl-agent", message: "", updated: now - 120e3 }],
        idle: [],
      }[which] || [];
      return { sessions, now };
    },
    spotify() {
      // ?playing=0 paused, ?playing=none nothing playing, ?song=long a very long title
      const p = CT.params.get("playing");
      if (p === "none") return { setup: true, playing: false };
      const long = CT.params.get("song") === "long";
      return {
        setup: true, playing: p !== "0",
        title: long ? "A Really Quite Extraordinarily Long Song Title That Keeps Going (Extended Anniversary Remaster)" : "A Made-Up Song",
        artist: long ? "The Placeholders feat. Many Other Very Long Artist Names" : "The Placeholders",
        art: null, progress: 83000, duration: 214000,
      };
    },
  };
})();
