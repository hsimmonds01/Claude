/*
 * Screen manager: which screens this device shows, moving between them, the
 * top bar, night dimming, and "jump to what matters" rules.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;
  const { h } = CT;

  const PROFILES = {
    home: ["commute", "clock", "chelsea", "spotify", "focus"],
    desk: ["claude", "clock", "focus", "commute"],
  };
  const order = (PROFILES[cfg.profile] || PROFILES.home).filter((id) => CT.screens[id]);

  const app = document.getElementById("app");
  const titleEl = h("div", { class: "bar-title" });
  const dotsEl = h("div", { class: "bar-dots" });
  const clockEl = h("div", { class: "bar-clock" });
  const netEl = h("div", { class: "bar-net", title: "data status" });
  const bar = h("div", { class: "bar" }, titleEl, dotsEl, h("div", { class: "bar-right" }, netEl, clockEl));
  const stage = h("div", { class: "stage" });
  const dimmer = h("div", { class: "dimmer" });
  app.append(bar, stage, dimmer);
  // CSS hooks: which buddy scene is showing (colours that depend on it).
  app.dataset.scene = "";
  if (CT.mock) app.append(h("div", { class: "mock-badge" }, "PREVIEW DATA"));

  // Build every screen once; switching just shows/hides.
  const built = {};
  function build(id) {
    if (built[id]) return built[id];
    const def = CT.screens[id];
    const root = h("section", { class: "screen screen-" + id });
    const inst = def.mount(root) || {};
    stage.append(root);
    (def.sources || []).forEach((s) => CT.sources[s] && CT.sources[s].on(() => {
      if (current !== id) return;
      inst.render && inst.render();
      applyScene();
    }));
    built[id] = { def, root, inst };
    return built[id];
  }

  let current = null;
  let lastInput = 0; // when the person last touched anything

  function show(id) {
    if (!CT.screens[id]) return;
    const b = build(id);
    (b.def.sources || []).forEach((s) => CT.sources[s] && CT.sources[s].start());
    Object.values(built).forEach((x) => x.root.classList.toggle("active", x === b));
    current = id;
    CT.setText(titleEl, b.def.title);
    dotsEl.replaceChildren(...order.map((o) => h("span", { class: o === id ? "on" : "" })));
    b.inst.render && b.inst.render();
    applyScene();
  }
  CT.show = show;
  CT.current = () => current;
  CT.refreshScene = () => applyScene();

  // ---- buddy scene ---------------------------------------------------------
  // Each screen instance may have scene() returning null (no buddy), a scene
  // name, or {name, frozen}. Applied when a screen is shown, after any
  // data-driven render, and every second (so a timer finishing, or night
  // falling, changes the picture without anyone touching anything).
  function applyScene() {
    const b = built[current];
    let sc = b && b.inst.scene ? b.inst.scene() : null;
    if (typeof sc === "string") sc = { name: sc };
    let name = (sc && sc.name) || null;
    // Fun extras may swap the picture (Santa hat, a boop) but never the data.
    // They return the same name when they have nothing to add.
    if (name && CT.eggs) name = CT.eggs.dress(name, current) || name;
    app.dataset.scene = name || "";
    CT.buddy && CT.buddy.show(name, { frozen: !!(sc && sc.frozen) });
  }

  function step(dir) {
    const i = order.indexOf(current);
    show(order[(i + dir + order.length) % order.length] || order[0]);
  }

  CT.onAction((action, raw) => {
    if (action === "raw") {
      if (current === "keys") built.keys.inst.render();
      return;
    }
    lastInput = Date.now();
    if (CT.eggs) CT.eggs.onAction(action, current); // watches only; never swallows input
    const b = built[current];
    if (b && b.inst.action && b.inst.action(action, raw)) { applyScene(); return; } // screen used it
    if (action === "next") step(1);
    else if (action === "prev") step(-1);
    else if (action === "back") show(order[0]);
    else if (action === "keytester") show(current === "keys" ? order[0] : "keys");
    else if (/^preset[1-4]$/.test(action)) {
      const target = order[Number(action.slice(-1)) - 1];
      if (target) show(target);
    }
  });

  // ---- "jump to what matters" ---------------------------------------------
  // Only moves the screen if nobody has touched it for a couple of minutes,
  // so it never yanks the screen away mid-use. Claude needing you is the one
  // exception: that always jumps.

  const IDLE_MS = 2 * 60 * 1000;
  function autoFocus() {
    const idle = Date.now() - lastInput > IDLE_MS;
    const t = CT.london();

    const claude = CT.sources.claude && CT.sources.claude.value;
    if (order.includes("claude") && claude && (claude.sessions || []).some((s) => s.state === "needs_you" && !s.seen)) {
      if (current !== "claude") show("claude");
      return;
    }
    if (!idle) return;

    // A focus or break timer that is running (or just finished and not yet
    // acknowledged) holds the screen: drifting off to the clock would hide it.
    // busy() works from the clock, so this also catches a timer that ended
    // while some other screen was showing.
    const fb = built.focus && built.focus.inst.busy && built.focus.inst.busy();
    if (order.includes("focus") && fb) {
      if (current !== "focus") show("focus");
      return;
    }

    const chelsea = CT.sources.chelsea && CT.sources.chelsea.value;
    if (order.includes("chelsea") && chelsea && chelsea.live) {
      if (current !== "chelsea") show("chelsea");
      return;
    }
    const commuteDay = cfg.commute.days.includes(t.weekday);
    if (order.includes("commute") && commuteDay && cfg.commute.autoFocus.some((r) => CT.inRange(t.minutes, r))) {
      if (current !== "commute") show("commute");
      return;
    }
    // Otherwise drift back to the resting screen.
    const rest = cfg.profile === "desk" ? "claude" : "clock";
    if (order.includes(rest) && current !== rest) show(rest);
  }

  // Test hooks (tools/screenshots.js): run the "jump to what matters" rules
  // now, and pretend the last touch was long ago.
  CT.autoFocus = autoFocus;
  CT.setLastInput = (ms) => { lastInput = ms; };

  // ---- top bar + night dimming --------------------------------------------

  function tick() {
    const now = CT.now();
    CT.setText(clockEl, CT.fmtTime(now));
    // The midnight fireworks (30 s, once a year) are worth full brightness.
    const show = CT.fx && CT.fx.playing() === "fireworks";
    dimmer.style.opacity = CT.isNight(now) && !show ? String(1 - cfg.night.dim) : "0";

    // Data status dot: red if any running source has failed, amber if stale.
    const running = Object.values(CT.sources).filter((s) => s.timer);
    const failed = running.filter((s) => s.error && !s.value);
    const stale = running.filter((s) => s.error && s.value);
    netEl.className = "bar-net " + (failed.length ? "bad" : stale.length ? "warn" : "ok");
    netEl.title = failed.concat(stale).map((s) => `${s.id}: ${s.error}`).join("\n") || "all good";

    const b = built[current];
    b && b.inst.tick && b.inst.tick(now);
    if (CT.eggs) CT.eggs.tick(now, current);
    applyScene();
  }

  // ---- go -----------------------------------------------------------------

  // Sources that drive auto-focus run all the time, not just when on screen.
  ["claude", "chelsea"].forEach((s) => order.includes(s) && CT.sources[s].start());
  build("keys");
  show(CT.params.get("screen") || order[0]);
  // a ?screen= preview should stay put
  if (!CT.params.get("screen")) setInterval(autoFocus, 5000);
  tick();
  setInterval(tick, 1000);

  // Fit the 800x480 canvas into whatever window this is (PC preview).
  function fit() {
    const s = Math.min(window.innerWidth / 800, window.innerHeight / 480);
    app.style.transform = s === 1 ? "" : `scale(${s})`;
  }
  window.addEventListener("resize", fit);
  fit();
})();
