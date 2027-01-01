/*
 * Focus timer (and the coffee break that follows it) -- works with no
 * internet at all.
 *
 *   press dial (stopped) -> edit mode: turn the dial to set minutes (steps of 5)
 *   press dial again     -> start; press while running -> pause/resume
 *   focus reaches zero   -> "Time for a coffee break": turn the dial to pick
 *                           1-30 minutes, press to start the break, Back to skip
 *   break running        -> press = pause/resume; at zero "Break over";
 *                           press or Back = finished, back to stopped
 *   Back (any time)      -> stop
 * The dial only changes minutes while editing or when a break is offered, so
 * turning it still moves between screens the rest of the time.
 *
 * Everything is worked out from the clock (settle()), not from "was tick
 * called", because the timer must still finish while another screen is showing.
 *
 * For tests and previews, with ?mock=1: ?focusSeconds=N makes the focus N
 * seconds long, and ?breakSeconds=M does the same for the break.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h, setText } = CT;

  const BREAK_MIN = 1, BREAK_MAX = 30, BREAK_DEFAULT = 5;
  const FOCUS_MIN = 5, FOCUS_MAX = 120;
  const HOLD_MS = 10 * 60e3; // a finished timer keeps the screen this long if nobody acknowledges it

  const secs = (name) => {
    const n = CT.mock ? Number(CT.params.get(name)) : 0;
    return n > 0 ? n : 0;
  };

  const TEXT = {
    stopped: ["Focus", "press dial to set"],
    editing: ["Focus", "turn to set · press to start"],
    running: ["Focus", "press to pause"],
    paused: ["Paused", "press to resume"],
    finished: ["Time for a coffee break", "turn for minutes · press to start · back to skip"],
    break: ["Coffee break", "press to pause"],
    "break-paused": ["Break paused", "press to resume"],
    "break-done": ["Break over", "press to finish"],
  };

  CT.defineScreen({
    id: "focus",
    title: "Focus",
    sources: [],
    mount(root) {
      let minutes = 25, breakMinutes = BREAK_DEFAULT;
      let mode = "stopped"; // stopped|editing|running|paused|finished|break|break-paused|break-done
      let endsAt = 0, remaining = 0, doneAt = 0;

      const focusMs = () => (secs("focusSeconds") || minutes * 60) * 1000;
      const breakMs = () => (secs("breakSeconds") || breakMinutes * 60) * 1000;

      const label = h("div", { class: "focus-label" });
      const big = h("div", { class: "focus-time" });
      const fill = h("div", { class: "focus-fill" });
      const hint = h("div", { class: "focus-hint" });
      root.append(h("div", { class: "col" }, h("div", { class: "focus" }, label, big, h("div", { class: "focus-bar" }, fill), hint)));

      // Move running timers on if their time has come. Safe to call any time.
      function settle() {
        const now = Date.now();
        if (mode === "running" && endsAt <= now) { mode = "finished"; doneAt = endsAt; }
        else if (mode === "break" && endsAt <= now) { mode = "break-done"; doneAt = endsAt; }
      }

      const fmt = (ms) => {
        const s = Math.ceil(ms / 1000);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      };

      function render() {
        settle();
        if (mode === "running" || mode === "break") remaining = Math.max(0, endsAt - Date.now());
        // [what to show, what the bar is a fraction of]
        const view = {
          stopped: [focusMs(), focusMs()], editing: [focusMs(), focusMs()],
          running: [remaining, focusMs()], paused: [remaining, focusMs()],
          finished: [breakMs(), breakMs()],
          break: [remaining, breakMs()], "break-paused": [remaining, breakMs()],
          "break-done": [0, breakMs()],
        }[mode];
        setText(big, fmt(view[0]));
        setText(label, TEXT[mode][0]);
        setText(hint, TEXT[mode][1]);
        fill.style.width = `${Math.max(0, Math.min(100, (100 * view[0]) / view[1]))}%`;
        root.dataset.mode = mode;
      }

      function scene() {
        settle();
        if (mode === "paused") return { name: "focus", frozen: true };
        if (mode === "break-paused") return { name: "break", frozen: true };
        if (mode === "finished" || mode === "break") return "break";
        if (mode === "break-done") return "hello";
        return "focus";
      }

      // True while this screen should keep (or win back) the display.
      function busy() {
        settle();
        if (mode === "running" || mode === "break") return true;
        return (mode === "finished" || mode === "break-done") && Date.now() - doneAt < HOLD_MS;
      }

      function action(a) {
        settle();
        const turn = a === "next" ? 1 : a === "prev" ? -1 : 0;
        if (turn && mode === "editing") {
          minutes = Math.min(FOCUS_MAX, Math.max(FOCUS_MIN, minutes + 5 * turn));
          render();
          return true;
        }
        if (turn && mode === "finished") {
          breakMinutes = Math.min(BREAK_MAX, Math.max(BREAK_MIN, breakMinutes + turn));
          render();
          return true;
        }
        if (a === "select" || a === "tap") {
          if (mode === "stopped") mode = "editing";
          else if (mode === "editing") { mode = "running"; endsAt = Date.now() + focusMs(); }
          else if (mode === "running") { mode = "paused"; remaining = Math.max(0, endsAt - Date.now()); }
          else if (mode === "paused") { mode = "running"; endsAt = Date.now() + remaining; }
          else if (mode === "finished") { mode = "break"; endsAt = Date.now() + breakMs(); }
          else if (mode === "break") { mode = "break-paused"; remaining = Math.max(0, endsAt - Date.now()); }
          else if (mode === "break-paused") { mode = "break"; endsAt = Date.now() + remaining; }
          else if (mode === "break-done") mode = "stopped";
          render();
          return true;
        }
        if (a === "back" && mode !== "stopped") { mode = "stopped"; render(); return true; }
        return false;
      }

      render();
      return { render, tick: render, scene, busy, action };
    },
  });
})();
