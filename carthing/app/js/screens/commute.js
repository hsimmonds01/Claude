/*
 * Commute board: bikes/docks at both ends, rain for both commute windows,
 * Northern line, and a small Chelsea corner. The fox sits on the left and
 * holds an umbrella only while rain is due (CT.umbrellaDue).
 *
 * Morning: you need a BIKE at home and a free DOCK at Tooley St.
 * Evening: the other way round. The number that matters is shown big.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;
  const { h, setText } = CT;

  CT.defineScreen({
    id: "commute",
    title: "Commute",
    sources: ["bikes", "weather", "tube", "chelsea"],
    mount(root) {
      const dockCard = (cls) => {
        const big = h("div", { class: "big" }), unit = h("div", { class: "unit" }), name = h("div", { class: "name ell" }), sub = h("div", { class: "sub" });
        const el = h("div", { class: "card dock " + cls }, name, big, unit, sub);
        return { el, big, unit, name, sub };
      };
      const from = dockCard("from"), to = dockCard("to");
      const tubeStatus = h("div", { class: "tube-status" }), tubeDeps = h("div", { class: "tube-deps" });
      const rainAm = h("div", { class: "rain" }), rainPm = h("div", { class: "rain" });
      const temp = h("div", { class: "temp" });
      const crest = h("div", { class: "strip-row chelsea-mini" });

      temp.classList.add("card");
      root.append(
        h("div", { class: "col" },
          h("div", { class: "docks" }, from.el, to.el),
          h("div", { class: "wx" }, temp, rainAm, rainPm)),
        h("div", { class: "strip" },
          h("div", { class: "strip-row" }, h("div", { class: "tube-line" }, "Northern"), tubeStatus, tubeDeps),
          crest),
      );

      function renderDocks() {
        const t = CT.london();
        const morning = t.hour < 12;
        const bikes = (CT.sources.bikes.value) || {};
        const home = cfg.homeDock ? bikes[cfg.homeDock.id] : CT.mock ? Object.values(bikes)[0] : null;
        const work = bikes[cfg.workDock.id];
        // Morning: home -> work. Evening: work -> home.
        const [a, b] = morning ? [home, work] : [work, home];
        const [aLabel, bLabel] = morning
          ? [(cfg.homeDock && cfg.homeDock.label) || "Home", cfg.workDock.label]
          : [cfg.workDock.label, (cfg.homeDock && cfg.homeDock.label) || "Home"];

        setText(from.name, aLabel);
        if (a) {
          setText(from.big, a.standard ?? a.bikes ?? "?");
          setText(from.unit, "bikes");
          setText(from.sub, a.ebikes ? `+${a.ebikes} e-bike${a.ebikes === 1 ? "" : "s"}` : "");
          from.el.dataset.level = level(a.standard ?? a.bikes);
        } else {
          setText(from.big, "–");
          setText(from.unit, "");
          setText(from.sub, aLabel === "Home" ? "set homeDock in config.local.js" : "");
          from.el.dataset.level = "";
        }
        setText(to.name, bLabel);
        if (b) {
          setText(to.big, b.emptyDocks ?? "?");
          setText(to.unit, "docks free");
          setText(to.sub, b.totalDocks ? `of ${b.totalDocks}` : "");
          to.el.dataset.level = level(b.emptyDocks);
        } else {
          setText(to.big, "–");
          setText(to.unit, "");
          setText(to.sub, bLabel === "Home" ? "set homeDock in config.local.js" : "");
          to.el.dataset.level = "";
        }
      }

      function level(n) {
        if (n === null || n === undefined) return "";
        return n <= 2 ? "bad" : n <= 5 ? "warn" : "ok";
      }

      function renderRain() {
        const w = CT.sources.weather.value;
        if (!w) {
          temp.replaceChildren(h("b", {}, "–"));
          [rainAm, rainPm].forEach((el) => el.replaceChildren(h("div", { class: "rain-label" }, "Rain"), h("div", { class: "muted" }, CT.sources.weather.error ? "no forecast" : "…")));
          return;
        }
        const ymd = CT.london().ymd;
        temp.replaceChildren(h("b", {}, `${Math.round(w.current.temperature_2m)}°`), h("span", {}, CT.weatherLabel(w.current.weather_code)[1]));
        const one = (el, label, range) => {
          const v = CT.rainVerdict(w.hourly, ymd, range);
          el.dataset.level = v.wet ? "bad" : v.maybe ? "warn" : "ok";
          el.replaceChildren(
            h("div", { class: "rain-label" }, label),
            h("div", { class: "rain-verdict" }, v.wet ? "☔ Rain" : v.maybe ? "🌦 Maybe" : "Dry"),
            h("div", { class: "rain-detail" }, v.wet || v.maybe ? `${v.prob}% · ${v.mm}mm` : `${v.prob}%`),
          );
        };
        one(rainAm, "Morning", cfg.commute.morning);
        one(rainPm, "Evening", cfg.commute.evening);
      }

      function renderTube() {
        const t = CT.sources.tube.value;
        if (!t) {
          setText(tubeStatus, CT.sources.tube.error ? "No data" : "…");
          tubeStatus.dataset.level = "";
          tubeDeps.replaceChildren(h("span", { class: "muted" }, CT.sources.tube.error || ""));
          return;
        }
        setText(tubeStatus, t.status);
        tubeStatus.dataset.level = t.good ? "ok" : "warn";
        if (t.departures && t.departures.length) {
          tubeDeps.replaceChildren(...t.departures.slice(0, 3).map((d) =>
            h("span", { class: "dep ell" }, h("b", {}, d.mins === 0 ? "due" : `${d.mins}m`), " ", d.towards)));
        } else {
          tubeDeps.replaceChildren(h("span", { class: "muted ell" }, t.good ? "" : t.reason.slice(0, 70)));
        }
      }

      function renderChelsea() {
        CT.renderChelseaMini(crest, CT.sources.chelsea.value);
      }

      // Umbrella out only while rain is due in a commute window still to come.
      function scene() {
        const w = CT.sources.weather.value;
        return w && CT.umbrellaDue(w.hourly, CT.now()) ? "commute-rain" : "commute-dry";
      }

      return {
        scene,
        render() { renderDocks(); renderRain(); renderTube(); renderChelsea(); },
        tick(now) { if (now.getSeconds() === 0) renderDocks(); },
      };
    },
  });

  // Shared by the commute corner and anywhere else that wants a one-liner.
  CT.renderChelseaMini = function (el, c) {
    if (!c) return el.replaceChildren(h("span", { class: "muted" }, "Chelsea …"));
    const me = cfg.chelsea.espnTeamId;
    const opp = (m) => (m.home.id === me ? m.away : m.home);
    const ha = (m) => (m.home.id === me ? "H" : "A");
    if (c.live) {
      el.dataset.live = "1";
      return el.replaceChildren(h("span", { class: "live-dot" }), h("b", {}, `${c.live.home.abbr} ${c.live.home.score}–${c.live.away.score} ${c.live.away.abbr}`), h("span", { class: "muted" }, " " + c.live.clock));
    }
    el.dataset.live = "";
    const bits = [];
    if (c.last) bits.push(h("span", {}, `${c.last.home.abbr} ${c.last.home.score}–${c.last.away.score} ${c.last.away.abbr}`));
    if (c.next) bits.push(h("span", { class: "muted" }, ` · next ${CT.fmtDay(c.next.date)} ${CT.fmtTime(c.next.date)} v ${opp(c.next).abbr} (${ha(c.next)})`));
    el.replaceChildren(h("span", { class: "crest" }, "CFC"), ...bits);
  };
})();
