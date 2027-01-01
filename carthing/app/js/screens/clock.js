/*
 * Desk clock. By day: the fox says hello on the left, and the right column has
 * the big time, date, weather now, today's high/low and sunrise/sunset, with
 * the next few hours along the bottom. At night the fox sleeps in the full
 * room and only the time and tomorrow's rain are shown.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;
  const { h, setText } = CT;

  // "Rain AM", "Rain PM", "Rain AM+PM", "Maybe rain" or "Dry" for one day's
  // commute windows (the same two windows the commute screen uses).
  function rainSummary(w, ymd) {
    if (!w || !w.hourly) return null;
    const am = CT.rainVerdict(w.hourly, ymd, cfg.commute.morning);
    const pm = CT.rainVerdict(w.hourly, ymd, cfg.commute.evening);
    if (am.hours + pm.hours === 0) return null; // forecast does not reach that day
    if (am.wet || pm.wet) return "Rain " + [am.wet && "AM", pm.wet && "PM"].filter(Boolean).join("+");
    return am.maybe || pm.maybe ? "Maybe rain" : "Dry";
  }

  CT.defineScreen({
    id: "clock",
    title: "Clock",
    sources: ["weather"],
    mount(root) {
      // ---- day layout (right column + hours strip) ----
      const time = h("span", { class: "clock-time" });
      const secs = h("span", { class: "clock-secs" });
      const date = h("div", { class: "clock-date ell" });
      const now = h("div", { class: "clock-wx" });
      const meta = h("div", { class: "clock-meta" });
      const strip = h("div", { class: "hours" });
      const note = h("div", { class: "egg-note ell" }); // "Friday!", "Happy birthday!" ...
      const day = h("div", {},
        h("div", { class: "col" }, h("div", { class: "ell" }, time, secs), date, now, meta, note),
        h("div", { class: "strip" }, strip));

      // ---- night layout (under the desk, like the Claude screen) ----
      const nWeekday = h("div", { class: "k" });
      const nTime = h("div", { class: "word" });
      const nWhen = h("div", { class: "k" });
      const nRain = h("div", { class: "v" });
      const nNote = h("span", { class: "msg" });
      const night = h("div", {}, h("div", { class: "bl" }, nWeekday, nTime), h("div", { class: "br" }, nWhen, nRain),
        h("div", { class: "line" }, nNote));
      const eggNote = (d) => (CT.eggs && CT.eggs.clockNote ? CT.eggs.clockNote(d) : "");
      root.append(day, night);

      let isNight = null;
      const sleeping = () => CT.isNight(CT.now());

      function renderWeather() {
        const w = CT.sources.weather.value;
        if (!w) {
          const err = CT.sources.weather.error;
          now.replaceChildren(h("div", { class: "muted" }, err ? "Weather unavailable" : "Loading weather…"));
          meta.replaceChildren();
          strip.replaceChildren();
          return;
        }
        const [label, icon] = CT.weatherLabel(w.current.weather_code);
        now.replaceChildren(
          h("div", { class: "w-icon" }, icon),
          h("div", { class: "w-temp" }, `${Math.round(w.current.temperature_2m)}°`),
          h("div", { class: "w-label" }, h("div", {}, label), h("div", {}, `feels ${Math.round(w.current.apparent_temperature)}°`)),
        );
        const d = w.daily;
        meta.replaceChildren(
          h("div", {}, `↑ ${Math.round(d.temperature_2m_max[0])}°  ↓ ${Math.round(d.temperature_2m_min[0])}°`),
          h("div", { class: "muted" }, `🌅 ${d.sunrise[0].slice(11, 16)}   🌇 ${d.sunset[0].slice(11, 16)}`),
        );
        // next 8 hours
        const t = CT.london();
        const start = w.hourly.time.findIndex((x) => x.startsWith(t.ymd) && Number(x.slice(11, 13)) >= t.hour);
        const cells = [];
        for (let i = Math.max(0, start); i < Math.max(0, start) + 8 && i < w.hourly.time.length; i++) {
          const p = w.hourly.precipitation_probability[i];
          cells.push(h("div", { class: "hour" + (p >= 40 ? " wet" : "") },
            h("div", { class: "muted" }, w.hourly.time[i].slice(11, 13)),
            h("div", {}, CT.weatherLabel(w.hourly.weather_code[i])[1]),
            h("div", {}, `${Math.round(w.hourly.temperature_2m[i])}°`),
            h("div", { class: "hour-rain" }, `${p}%`)));
        }
        strip.replaceChildren(...cells);
      }

      function renderNight(d) {
        const t = CT.london(d);
        setText(nWeekday, CT.fmtDay(d, { weekday: "long", day: undefined, month: undefined }));
        setText(nTime, CT.fmtTime(d));
        // Before midnight the "coming day" is tomorrow; after it, today.
        const coming = t.hour >= 12 ? CT.london(new Date(d.getTime() + 864e5)).ymd : t.ymd;
        setText(nWhen, t.hour >= 12 ? "Tomorrow" : "Today");
        const r = rainSummary(CT.sources.weather.value, coming);
        setText(nRain, r || "");
        setText(nNote, eggNote(d));
      }

      function paintClock(d) {
        if (isNight) return renderNight(d);
        setText(time, CT.fmtTime(d));
        setText(secs, String(CT.london(d).second).padStart(2, "0"));
        setText(date, CT.fmtDay(d, { weekday: "long", month: "long" }));
        setText(note, eggNote(d));
      }

      function render() {
        isNight = sleeping();
        day.style.display = isNight ? "none" : "";
        night.style.display = isNight ? "" : "none";
        renderWeather();
        paintClock(CT.now());
      }

      // Crossing into or out of night re-lays the whole screen.
      function tick(d) { if (sleeping() !== isNight) render(); else paintClock(d); }
      render();
      return { render, tick, scene: () => (sleeping() ? "sleep" : "hello") };
    },
  });
})();
