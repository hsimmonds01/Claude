/*
 * Desk clock: big time, date, weather now, today's high/low, sunrise/sunset
 * and a strip of the next few hours.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h, setText } = CT;

  CT.defineScreen({
    id: "clock",
    title: "Clock",
    sources: ["weather"],
    mount(root) {
      const time = h("div", { class: "clock-time" });
      const secs = h("span", { class: "clock-secs" });
      const date = h("div", { class: "clock-date" });
      const now = h("div", { class: "clock-weather" });
      const meta = h("div", { class: "clock-meta" });
      const strip = h("div", { class: "hours" });
      root.append(
        h("div", { class: "clock-main" }, h("div", {}, time, secs), date),
        h("div", { class: "clock-side" }, now, meta),
        strip,
      );

      function render() {
        const w = CT.sources.weather.value;
        if (!w) {
          const err = CT.sources.weather.error;
          now.replaceChildren(h("div", { class: "muted" }, err ? `Weather unavailable (${err})` : "Loading weather…"));
          return;
        }
        const [label, icon] = CT.weatherLabel(w.current.weather_code);
        now.replaceChildren(
          h("div", { class: "w-icon" }, icon),
          h("div", { class: "w-temp" }, `${Math.round(w.current.temperature_2m)}°`),
          h("div", { class: "w-label" }, `${label} · feels ${Math.round(w.current.apparent_temperature)}°`),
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

      function tick(d) {
        setText(time, CT.fmtTime(d));
        setText(secs, String(CT.london(d).second).padStart(2, "0"));
        setText(date, CT.fmtDay(d, { weekday: "long", month: "long" }));
      }
      tick(CT.now());
      return { render, tick };
    },
  });
})();
