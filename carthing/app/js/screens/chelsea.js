/*
 * Chelsea: live score when a match is on (this screen takes over by itself),
 * otherwise the last result, with the next fixture along the bottom.
 * The fox wears a scarf and cheers only while a match is live.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h } = CT;

  // Long names ("Wolverhampton Wanderers") get a smaller font first, and an
  // ellipsis as the safety net.
  const teamEl = (name) => h("div", { class: "team ell" + (name.length > 16 ? " long" : "") }, name);

  CT.defineScreen({
    id: "chelsea",
    title: "Chelsea",
    sources: ["chelsea"],
    mount(root) {
      const col = h("div", { class: "col" });
      const strip = h("div", { class: "strip" });
      root.append(col, strip);

      function render() {
        const c = CT.sources.chelsea.value;
        const err = CT.sources.chelsea.error;
        strip.replaceChildren();
        if (!c) return col.replaceChildren(h("div", { class: "muted", style: { fontSize: "20px", marginTop: "120px" } }, err ? "Couldn't load fixtures" : "Loading…"));
        const m = c.live || c.last;
        if (m) {
          col.replaceChildren(h("div", { class: "fixture" + (c.live ? "" : " calm") },
            c.live
              ? h("div", { class: "label live ell" }, h("span", { class: "live-dot" }), ` LIVE · ${m.comp} · ${m.clock}`)
              : h("div", { class: "label ell" }, `Last result · ${CT.fmtDay(m.date)} · ${m.comp}`),
            teamEl(m.home.name),
            h("div", { class: "score" }, `${m.home.score} – ${m.away.score}`),
            teamEl(m.away.name)));
        } else {
          col.replaceChildren(h("div", { class: "muted", style: { fontSize: "20px", marginTop: "120px" } }, "No results yet"));
        }
        const n = c.next;
        strip.append(h("div", { class: "next-fixture" },
          h("div", { class: "label ell" }, n ? `Next · ${CT.fmtDay(n.date, { weekday: "long" })} ${CT.fmtTime(n.date)} · ${n.comp}` : "Next fixture"),
          h("div", { class: "match ell" }, n ? `${n.home.name} v ${n.away.name}` : "No upcoming fixture"),
          n ? h("div", { class: "when" }, whenText(n)) : null));
      }

      function whenText(n) {
        const days = Math.ceil((n.date - CT.now()) / 864e5);
        return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
      }

      return {
        render,
        scene: () => {
          const c = CT.sources.chelsea.value;
          return c && c.live ? "match-live" : "match-calm";
        },
      };
    },
  });
})();
