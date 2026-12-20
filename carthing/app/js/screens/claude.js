/*
 * Claude buddy. Whole screen colour = the most urgent state across your
 * Claude Code sessions:
 *   NEEDS YOU (amber, pulsing) > WORKING (blue) > DONE (green) > ALL QUIET
 * Press the dial to say "seen it" -- clears the amber/green.
 * Data comes from the PC hub (hub/hub.py), fed by Claude Code hooks.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;
  const { h, setText } = CT;

  const RANK = { needs_you: 3, working: 2, done: 1, idle: 0 };
  const WORDS = { needs_you: "Needs you", working: "Working", done: "Done", idle: "All quiet" };

  CT.defineScreen({
    id: "claude",
    title: "Claude",
    sources: ["claude"],
    mount(root) {
      const word = h("div", { class: "claude-word" });
      const detail = h("div", { class: "claude-detail" });
      const list = h("div", { class: "claude-list" });
      const hint = h("div", { class: "claude-hint" });
      root.append(h("div", { class: "claude-wrap" }, word, detail, list, hint));

      function effective(s, now) {
        if (s.state === "done" && now - s.updated > cfg.claude.doneFadeMinutes * 60e3) return "idle";
        if (s.seen && (s.state === "done" || s.state === "needs_you")) return s.state === "done" ? "idle" : "working";
        return s.state;
      }

      function render() {
        const src = CT.sources.claude;
        const v = src.value;
        if (!v) {
          root.dataset.state = "offline";
          setText(word, "Hub offline");
          setText(detail, src.error ? "Start the hub on your PC (hub/start-hub.bat)" : "Connecting…");
          list.replaceChildren();
          setText(hint, "");
          return;
        }
        const now = v.now || Date.now();
        const sessions = (v.sessions || []).map((s) => Object.assign({}, s, { eff: effective(s, now) }))
          .sort((a, b) => RANK[b.eff] - RANK[a.eff] || b.updated - a.updated);
        const top = sessions[0] ? sessions[0].eff : "idle";
        root.dataset.state = top;
        setText(word, WORDS[top]);
        const lead = sessions[0];
        setText(detail, lead && top !== "idle" ? `${lead.project}${lead.message ? " — " + lead.message : ""}` : CT.fmtTime(CT.now()));
        list.replaceChildren(...sessions.filter((s) => s.eff !== "idle").slice(lead && top !== "idle" ? 1 : 0, 4).map((s) =>
          h("div", { class: "claude-row", "data-state": s.eff },
            h("span", { class: "pill" }, WORDS[s.eff]), h("span", {}, s.project), h("span", { class: "muted" }, CT.ago(now - s.updated)))));
        setText(hint, top === "needs_you" || top === "done" ? "press dial = seen" : "");
        if (src.error) setText(hint, "hub not answering — showing last known");
      }

      async function ack() {
        try {
          await CT.fetchJSON(CT.hub("/claude/ack"), { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
        } catch (e) { /* hub down: nothing to clear */ }
        CT.sources.claude.refresh();
      }

      return {
        render,
        tick() { if (root.dataset.state === "idle") render(); },
        action(a) {
          if (a === "select" || a === "tap") { ack(); return true; }
          return false;
        },
      };
    },
  });
})();
