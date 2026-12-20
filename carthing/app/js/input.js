/*
 * Turns raw keys / wheel / touch into a small set of actions:
 *   next, prev (dial turn), select (dial press), back, preset1..4, menu
 *
 * The Car Thing's real key codes are not confirmed until it is plugged in.
 * Every raw event is recorded so the Key Tester screen can show it; then the
 * `keys` map in config.js gets corrected. Holding Back for 1.5s opens the
 * Key Tester from anywhere.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const cfg = CT.config;

  const listeners = [];
  CT.onAction = (fn) => listeners.push(fn);
  CT.rawLog = [];

  function emit(action, raw) {
    for (const fn of listeners) fn(action, raw);
  }

  function logRaw(entry) {
    CT.rawLog.unshift(Object.assign({ t: Date.now() }, entry));
    CT.rawLog.length = Math.min(CT.rawLog.length, 12);
    emit("raw", entry);
  }

  const keyToAction = {};
  for (const [action, keys] of Object.entries(cfg.keys)) keys.forEach((k) => (keyToAction[k] = action));

  let backHeld = null;

  window.addEventListener("keydown", (e) => {
    logRaw({ kind: "keydown", key: e.key, code: e.code, keyCode: e.keyCode });
    const action = keyToAction[e.key] || keyToAction[e.code];
    if (!action) return;
    e.preventDefault();
    if (action === "back") {
      if (e.repeat) return;
      backHeld = setTimeout(() => { backHeld = null; emit("keytester"); }, 1500);
      return; // fire "back" on release, unless it became a long-press
    }
    emit(action, e);
  });

  window.addEventListener("keyup", (e) => {
    logRaw({ kind: "keyup", key: e.key, code: e.code, keyCode: e.keyCode });
    const action = keyToAction[e.key] || keyToAction[e.code];
    if (action === "back" && backHeld) {
      clearTimeout(backHeld);
      backHeld = null;
      emit("back", e);
    }
  });

  // The dial: expected to show up as wheel events, on either axis.
  let wheelAcc = 0;
  window.addEventListener("wheel", (e) => {
    e.preventDefault();
    logRaw({ kind: "wheel", dx: Math.round(e.deltaX), dy: Math.round(e.deltaY), mode: e.deltaMode });
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    // deltaMode 1/2 = lines/pages: one event is already one notch.
    wheelAcc += e.deltaMode ? Math.sign(d) * cfg.wheelStep : d;
    while (Math.abs(wheelAcc) >= cfg.wheelStep) {
      const dir = Math.sign(wheelAcc);
      wheelAcc -= dir * cfg.wheelStep;
      emit(dir > 0 ? "next" : "prev", e);
    }
  }, { passive: false });

  // Touch: swipe left/right to change screen, tap = select.
  let touchStart = null;
  window.addEventListener("pointerdown", (e) => { touchStart = { x: e.clientX, y: e.clientY, t: Date.now() }; });
  window.addEventListener("pointerup", (e) => {
    if (!touchStart) return;
    const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
    logRaw({ kind: "touch", dx: Math.round(dx), dy: Math.round(dy) });
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) emit(dx < 0 ? "next" : "prev", e);
    else if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && Date.now() - touchStart.t < 600) emit("tap", e);
    touchStart = null;
  });
})();
