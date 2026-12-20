/*
 * Chelsea: live score when a match is on (this screen takes over by itself),
 * otherwise the last result and the next fixture.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h } = CT;

  CT.defineScreen({
    id: "chelsea",
    title: "Chelsea",
    sources: ["chelsea"],
    mount(root) {
      const body = h("div", { class: "chelsea" });
      root.append(body);

      const scoreline = (m, big) =>
        h("div", { class: "scoreline" + (big ? " big" : "") },
          h("div", { class: "team" }, m.home.name),
          h("div", { class: "score" }, m.state === "pre" ? "v" : `${m.home.score} – ${m.away.score}`),
          h("div", { class: "team" }, m.away.name));

      function render() {
        const c = CT.sources.chelsea.value;
        const err = CT.sources.chelsea.error;
        if (!c) return body.replaceChildren(h("div", { class: "muted center" }, err ? "Couldn't load fixtures: " + err : "Loading…"));
        const parts = [];
        if (c.live) {
          parts.push(h("div", { class: "label live" }, h("span", { class: "live-dot" }), " LIVE · " + c.live.clock), scoreline(c.live, true));
        } else if (c.last) {
          parts.push(h("div", { class: "label" }, `Last result · ${CT.fmtDay(c.last.date)} · ${c.last.comp}`), scoreline(c.last, true));
        }
        if (c.next) {
          parts.push(h("div", { class: "label next" }, `Next · ${CT.fmtDay(c.next.date, { weekday: "long" })} ${CT.fmtTime(c.next.date)} · ${c.next.comp}`), scoreline(c.next, false));
          const days = Math.ceil((c.next.date - CT.now()) / 864e5);
          if (days > 0) parts.push(h("div", { class: "muted center" }, days === 1 ? "tomorrow" : `in ${days} days`));
        }
        body.replaceChildren(...parts);
      }
      return { render };
    },
  });
})();
