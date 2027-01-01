/*
 * Claude buddy. The whole room tells you the most urgent state across your
 * Claude Code sessions:
 *   NEEDS YOU (room turns red, fox holds up a sign) > WORKING (fox types)
 *   > DONE (celebration) > ALL QUIET (fox rests; asleep at night)
 * Press the dial to say "seen it" -- clears the red/green.
 * Data comes from the PC hub (hub/hub.py), fed by Claude Code hooks.
 *
 * Text sits under the desk, clear of the fox's legs and tail (x 300-560,
 * y 354-450): state + project bottom-left, time and "+N more" bottom-right,
 * one message/help line along the very bottom.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;
  const { h, setText } = CT;

  const RANK = { needs_you: 3, working: 2, done: 1, idle: 0 };
  const WORDS = { needs_you: "Needs you", working: "Working", done: "Done", idle: "All quiet" };
  const SCENES = { needs_you: "needs", working: "work", done: "done", idle: "idle" };

  CT.defineScreen({
    id: "claude",
    title: "Claude",
    sources: ["claude"],
    mount(root) {
      const word = h("div", { class: "word ell" });
      const project = h("div", { class: "k ell" });
      const since = h("div", { class: "v ell" });
      const more = h("div", { class: "k ell" });
      const msg = h("span", { class: "msg" });
      const hint = h("span", { class: "hint" });
      root.append(
        h("div", { class: "bl" }, word, project),
        h("div", { class: "br" }, since, more),
        h("div", { class: "line" }, msg, hint));

      let top = "offline";

      function effective(s, now) {
        if (s.state === "done" && now - s.updated > cfg.claude.doneFadeMinutes * 60e3) return "idle";
        if (s.seen && (s.state === "done" || s.state === "needs_you")) return s.state === "done" ? "idle" : "working";
        return s.state;
      }

      function render() {
        const src = CT.sources.claude;
        const v = src.value;
        if (!v) {
          top = "offline";
          setText(word, "Hub offline");
          setText(project, "");
          setText(since, "");
          setText(more, "");
          setText(msg, src.error ? "Start the hub on your PC (hub/start-hub.bat)" : "Connecting…");
          setText(hint, "");
          return;
        }
        const now = v.now || Date.now();
        const sessions = (v.sessions || []).map((s) => Object.assign({}, s, { eff: effective(s, now) }))
          .sort((a, b) => RANK[b.eff] - RANK[a.eff] || b.updated - a.updated);
        const lead = sessions[0];
        top = lead ? lead.eff : "idle";
        setText(word, WORDS[top]);
        if (top === "idle") {
          // A short quip (changes hourly); the time is already in the top bar.
          const quip = CT.eggs && CT.eggs.quipFor ? CT.eggs.quipFor(CT.now()) : null;
          setText(project, quip || CT.fmtTime(CT.now()));
          setText(since, "");
          setText(more, "");
          setText(msg, "");
        } else {
          setText(project, lead.project);
          setText(since, CT.ago(now - lead.updated));
          const others = sessions.slice(1).filter((s) => s.eff !== "idle");
          const same = others.length && others.every((s) => s.eff === others[0].eff);
          setText(more, !others.length ? "" : same ? `+${others.length} ${others[0].eff === "needs_you" ? "waiting" : WORDS[others[0].eff].toLowerCase()}` : `+${others.length} more`);
          setText(msg, top === "needs_you" ? lead.message || "" : "");
        }
        setText(hint, top === "needs_you" || top === "done" ? (top === "needs_you" && lead.message ? "· " : "") + "press dial = seen" : "");
        if (src.error) { setText(msg, "hub not answering, showing last known"); setText(hint, ""); }
      }

      async function ack() {
        try {
          await CT.fetchJSON(CT.hub("/claude/ack"), { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
        } catch (e) { /* hub down: nothing to clear */ }
        CT.sources.claude.refresh();
      }

      return {
        render,
        // "All quiet" at night means the fox is asleep.
        scene: () => (top === "idle" || top === "offline") ? (CT.isNight(CT.now()) ? "sleep" : "idle") : SCENES[top],
        tick() { if (top === "idle") render(); },
        action(a) {
          if (a === "select" || a === "tap") { ack(); return true; }
          return false;
        },
      };
    },
  });
})();
