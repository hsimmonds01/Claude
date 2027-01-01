/*
 * The buddy layer: ONE shared canvas behind every screen that plays a
 * pre-rendered sprite sheet (app/buddy/<name>.png, 16 frames stacked
 * vertically, made by tools/render-buddy.js).
 *
 * WHY sheets and not drawing live: drawing a frame with studio.js takes
 * 20-45 ms on a fast PC. The Car Thing is far weaker, so the device only ever
 * copies one 267x160 slice per tick.
 *
 *   CT.buddy.show("work")                  play a scene
 *   CT.buddy.show("focus", {frozen:true})  show one still frame
 *   CT.buddy.show(null)                    hide the buddy
 *
 * If a sheet is missing or broken the canvas just hides: the data screens
 * must work without any art.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = (CT.config.buddy) || { enabled: true, frameMs: 130 };

  const W = 267, H = 160, FRAMES = 16;
  const MAX_SHEETS = 3;          // ~2.7 MB decoded each; the device has ~512 MB RAM
  const KEEP = "needs";          // the one scene that must never be slow to appear
  const RETRY_MS = 30000;        // a sheet that failed is not retried every tick
  // Scenes that leave the right side free for information. They are pushed
  // down so the umbrella clears the top bar (the bottom of those frames is empty).
  const SPLIT_SHIFT = 32;
  const isSplit = (name) => /^(commute|match|music|focus|break|hello)/.test(name);

  const sheets = {};             // name -> { img, state: "loading"|"ready"|"failed", used, failedAt }
  let canvas = null, ctx = null;
  let wanted = null;             // what the screen asked for
  let shown = null;              // what is on the canvas right now
  let frozen = false;
  let frame = 0;
  let timer = null;

  const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function paint() {
    if (!ctx || !shown) return;
    const s = sheets[shown];
    if (!s || s.state !== "ready") return;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(s.img, 0, frame * H, W, H, 0, 0, W, H);
  }

  // One timer, and only while something is actually animating.
  function sync() {
    const run = !!(canvas && shown && !frozen && !reduced && !document.hidden);
    if (run && !timer) {
      timer = setInterval(() => { frame = (frame + 1) % FRAMES; paint(); }, Math.max(40, cfg.frameMs || 130));
    } else if (!run && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function hide() {
    shown = null;
    if (canvas) canvas.style.display = "none";
    sync();
  }

  function evict() {
    const ready = Object.keys(sheets).filter((n) => sheets[n].state === "ready");
    ready.sort((a, b) => sheets[a].used - sheets[b].used);
    while (ready.length > MAX_SHEETS) {
      const n = ready.find((x) => x !== shown && x !== wanted && x !== KEEP);
      if (!n) break;
      sheets[n].img.src = "";
      delete sheets[n];
      ready.splice(ready.indexOf(n), 1);
    }
  }

  function swapTo(name) {
    const sameScene = shown === name;
    shown = name;
    sheets[name].used = Date.now();
    if (!sameScene) frame = 0;
    canvas.style.top = (isSplit(name) ? SPLIT_SHIFT : 0) + "px";
    canvas.style.display = "block";
    paint();
    sync();
    evict();
  }

  function load(name) {
    const cur = sheets[name];
    if (cur && (cur.state === "loading" || cur.state === "ready")) return;
    if (cur && cur.state === "failed" && Date.now() - cur.failedAt < RETRY_MS) return;
    const img = new Image();
    const rec = (sheets[name] = { img, state: "loading", used: Date.now(), failedAt: 0 });
    img.onload = () => {
      rec.state = "ready";
      // A stale answer (the screen moved on while this was loading) is kept
      // for later but must not replace what the screen wants now.
      if (wanted === name) swapTo(name); else evict();
    };
    img.onerror = () => {
      rec.state = "failed";
      rec.failedAt = Date.now();
      if (wanted === name) hide();
    };
    img.src = "buddy/" + name + ".png";
  }

  function show(name, opts) {
    if (!canvas) return;
    const wantFrozen = !!(opts && opts.frozen);
    if (!name) { wanted = null; frozen = wantFrozen; hide(); return; }
    if (!/^[a-z-]+$/.test(name)) return;
    const changedFreeze = wantFrozen !== frozen;
    frozen = wantFrozen;
    if (name === wanted) {
      // Same scene: no restart. Only a change of frozen needs any work.
      if (changedFreeze && shown === name) { paint(); sync(); }
      if (shown !== name) load(name);
      return;
    }
    wanted = name;
    const s = sheets[name];
    if (s && s.state === "ready") swapTo(name); // else keep the old picture until it loads
    else load(name);
  }

  if (cfg.enabled !== false) {
    canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    canvas.className = "buddy";
    canvas.style.display = "none";
    ctx = canvas.getContext("2d");
    document.getElementById("app").prepend(canvas);
    document.addEventListener("visibilitychange", () => { sync(); paint(); });
  }

  CT.buddy = {
    show,
    // What the current screen asked for (used by tests); null = hidden.
    current: () => wanted,
    // What is actually painted, and whether it is a still frame.
    shown: () => shown,
    frozen: () => frozen,
    running: () => !!timer,
    enabled: () => !!canvas,
  };
})();
