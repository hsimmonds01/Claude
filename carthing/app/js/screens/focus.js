/*
 * Focus timer -- works with no internet at all.
 *   press dial (stopped) -> edit mode: turn the dial to set minutes
 *   press dial again     -> start; press while running -> pause/resume
 *   Back                 -> reset
 * The dial only changes the minutes in edit mode, so turning it still
 * moves between screens the rest of the time.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h, setText } = CT;

  CT.defineScreen({
    id: "focus",
    title: "Focus",
    sources: [],
    mount(root) {
      let minutes = 25;
      let mode = "stopped"; // stopped | editing | running | paused | finished
      let endsAt = 0, remaining = minutes * 60e3;

      const R = 150, C = 2 * Math.PI * R;
      const svgNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", "0 0 340 340");
      svg.setAttribute("class", "ring");
      const track = document.createElementNS(svgNS, "circle");
      const arc = document.createElementNS(svgNS, "circle");
      [track, arc].forEach((c) => { c.setAttribute("cx", 170); c.setAttribute("cy", 170); c.setAttribute("r", R); });
      track.setAttribute("class", "ring-track");
      arc.setAttribute("class", "ring-arc");
      arc.setAttribute("stroke-dasharray", C);
      svg.append(track, arc);

      const big = h("div", { class: "focus-time" });
      const label = h("div", { class: "focus-label" });
      root.append(h("div", { class: "focus" }, h("div", { class: "ring-wrap" }, svg, h("div", { class: "ring-text" }, big, label))));

      function render() {
        if (mode === "running") remaining = Math.max(0, endsAt - Date.now());
        if (mode === "running" && remaining === 0) mode = "finished";
        const total = minutes * 60e3;
        const shown = mode === "stopped" || mode === "editing" ? total : remaining;
        const s = Math.ceil(shown / 1000);
        setText(big, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
        setText(label, {
          stopped: "press dial to set", editing: "turn to set · press to start", running: "focus",
          paused: "paused · press to resume", finished: "done! press to reset",
        }[mode]);
        arc.setAttribute("stroke-dashoffset", String(C * (1 - shown / total)));
        root.dataset.mode = mode;
      }

      return {
        render,
        tick: render,
        action(a) {
          if (mode === "editing" && (a === "next" || a === "prev")) {
            minutes = Math.min(120, Math.max(5, minutes + (a === "next" ? 5 : -5)));
            render();
            return true;
          }
          if (a === "select" || a === "tap") {
            if (mode === "stopped") mode = "editing";
            else if (mode === "editing") { mode = "running"; endsAt = Date.now() + minutes * 60e3; }
            else if (mode === "running") { mode = "paused"; remaining = Math.max(0, endsAt - Date.now()); }
            else if (mode === "paused") { mode = "running"; endsAt = Date.now() + remaining; }
            else if (mode === "finished") { mode = "stopped"; }
            render();
            return true;
          }
          if (a === "back" && mode !== "stopped") { mode = "stopped"; render(); return true; }
          return false;
        },
      };
    },
  });
})();
