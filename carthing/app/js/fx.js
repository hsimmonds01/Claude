/*
 * Effects layer: ONE small canvas (267x160, shown at 3x like the buddy art)
 * between the fox and the text. Used for celebrations (Chelsea goal) and small
 * flourishes (hearts, snow, ...).
 *
 *   CT.fx.play("streamers", 8000)   start (replaces anything already playing)
 *   CT.fx.stop()                    clear it now
 *   CT.fx.playing()                 effect name, or null
 *
 * Built for a weak device: fillRect only, ~15 fps, at most ~70 particles, and
 * a single timer that exists ONLY while an effect plays. It is paused while the
 * page is hidden, does nothing under prefers-reduced-motion, and every entry
 * point is wrapped so a failure here can never break a data screen.
 */
(function () {
  "use strict";
  const CT = window.CT;

  const W = 267, H = 160;
  const STEP_MS = 66;        // ~15 fps
  const MAX_PARTICLES = 70;
  const FADE_MS = 900;       // thin out + fade over the last bit of an effect

  const BLUES = ["#2a5cc7", "#4c8dff", "#f7f4ec"];
  const PARTY = ["#f2c14b", "#ff7d92", "#2aa198", "#f7f4ec"];

  let canvas = null, ctx = null;
  let timer = null;
  let cur = null;            // { name, def, t, ms, ps, last, n }

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Snap to a 2px grid so everything looks like the chunky art.
  function dot(x, y, s, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x / 2) * 2, Math.round(y / 2) * 2, s, s);
  }

  // ---- effects --------------------------------------------------------------
  // Each effect: dur (default ms), step(e) moves things and spawns, draw(e, a)
  // paints with 0..1 "a" = fade factor. e.spawning is false near the end so
  // things thin out instead of vanishing.

  const EFFECTS = {
    streamers: {
      dur: 8000,
      step(e) {
        // Bursts from both top corners, then a couple of smaller encores.
        const bursts = [[0, 5], [2600, 3], [5000, 3]];
        for (const b of bursts) {
          if (e.t >= b[0] && !(e.done || (e.done = {}))[b[0]]) {
            e.done[b[0]] = true;
            for (let i = 0; i < b[1]; i++) for (const side of [-1, 1]) {
              e.ps.push({
                k: "s", x: side < 0 ? 3 : W - 5, y: 3,
                vx: -side * rnd(1.5, 5.5), vy: rnd(-0.4, 2.6),
                ph: rnd(0, 6.28), c0: Math.floor(rnd(0, 3)), hist: [],
              });
            }
          }
        }
        // matching confetti
        if (e.spawning && e.ps.length < MAX_PARTICLES - 6) {
          for (let i = 0; i < 2; i++) {
            e.ps.push({ k: "c", x: rnd(0, W), y: -2, vx: rnd(-0.4, 0.4), vy: rnd(0.7, 1.5), ph: rnd(0, 6.28), col: pick(BLUES), id: e.n++ });
          }
        }
        e.ps = e.ps.filter((p) => {
          p.ph += 0.35;
          if (p.k === "s") {
            // Swirl in the air, then settle into a gentle flutter downwards.
            p.vx = p.vx * 0.95 + Math.cos(p.ph) * 0.3;
            p.vy = Math.min(1.3, p.vy * 0.93 + 0.1);
            p.x += p.vx; p.y += p.vy;
            p.hist.push([p.x, p.y]);
            if (p.hist.length > 22) p.hist.shift();
            return p.y < H + 4;
          }
          p.x += p.vx + Math.sin(p.ph) * 0.5; p.y += p.vy;
          return p.y < H + 2;
        });
      },
      draw(e, a) {
        for (const p of e.ps) {
          if (p.k === "s") {
            const h = p.hist;
            for (let i = 0; i < h.length; i++) {
              // 4px-wide ribbon, striped in 3s; midpoints close the gaps when fast
              const col = BLUES[(Math.floor(i / 3) + p.c0) % 3];
              const x = h[i][0], y = h[i][1];
              dot(x, y, 2, col); dot(x + 2, y, 2, col);
              if (i) { const mx = (x + h[i - 1][0]) / 2, my = (y + h[i - 1][1]) / 2; dot(mx, my, 2, col); dot(mx + 2, my, 2, col); }
            }
          } else if (a >= 1 || (p.id % 4) / 4 < a) {
            dot(p.x, p.y, Math.sin(p.ph) > 0 ? 2 : 1, p.col);
          }
        }
      },
    },

    confetti: {
      dur: 5000,
      step(e) {
        if (e.spawning && e.ps.length < MAX_PARTICLES - 4) {
          for (let i = 0; i < 3; i++) e.ps.push({ x: rnd(0, W), y: -2, vx: rnd(-0.5, 0.5), vy: rnd(0.8, 1.9), ph: rnd(0, 6.28), col: pick(PARTY), id: e.n++ });
        }
        e.ps = e.ps.filter((p) => {
          p.ph += 0.3; p.x += p.vx + Math.sin(p.ph) * 0.6; p.y += p.vy;
          return p.y < H + 2;
        });
      },
      draw(e, a) {
        for (const p of e.ps) if (a >= 1 || (p.id % 4) / 4 < a) dot(p.x, p.y, Math.sin(p.ph) > 0 ? 2 : 1, p.col);
      },
    },

    snow: {
      dur: 12000,
      step(e) {
        if (e.spawning && e.ps.length < 22 && Math.random() < 0.5) {
          e.ps.push({ x: rnd(0, W), y: -2, vx: rnd(-0.15, 0.15), vy: rnd(0.3, 0.7), ph: rnd(0, 6.28), s: Math.random() < 0.3 ? 2 : 1, id: e.n++ });
        }
        e.ps = e.ps.filter((p) => {
          p.ph += 0.12; p.x += p.vx + Math.sin(p.ph) * 0.25; p.y += p.vy;
          return p.y < H + 2;
        });
      },
      draw(e, a) {
        ctx.globalAlpha = a * 0.85;
        for (const p of e.ps) dot(p.x, p.y, p.s, "#f7f4ec");
      },
    },

    hearts: {
      dur: 3800,
      step(e) {
        // Take turns between lanes beside each ear and above the head, so the
        // hearts never pile up over the fox's face. The fox stands further
        // right in the full-room scenes than in the split ones.
        const LANES = [[-52, 58], [0, 38], [50, 52], [-44, 34], [44, 30]];
        const mid = CT.buddy && /^(idle|sleep)/.test(CT.buddy.current() || "") ? 124 : 62;
        e.age = (e.age || 0) + 1;
        if (e.spawning && e.ps.length < 5 && e.age % 5 === 1) {
          const [dx, y] = LANES[Math.floor(e.age / 5) % LANES.length];
          e.ps.push({ x: mid + dx + rnd(-3, 3), y, vy: rnd(0.45, 0.8), ph: rnd(0, 6.28), life: 0 });
        }
        e.ps = e.ps.filter((p) => {
          p.ph += 0.2; p.life++; p.y -= p.vy; p.x += Math.sin(p.ph) * 0.5;
          return p.life < 40 && p.y > 4;
        });
      },
      draw(e, a) {
        const HEART = ["01010", "11111", "01110", "00100"];
        for (const p of e.ps) {
          ctx.globalAlpha = a * Math.min(1, (40 - p.life) / 12);
          const ox = Math.round(p.x / 2) * 2, oy = Math.round(p.y / 2) * 2;
          // dark outline first so pink stays visible over the orange fur
          ctx.fillStyle = "#8c2f4a";
          HEART.forEach((row, r) => { for (let c = 0; c < 5; c++) if (row[c] === "1") {
            ctx.fillRect(ox + c * 2 - 2, oy + r * 2, 6, 2); ctx.fillRect(ox + c * 2, oy + r * 2 - 2, 2, 6);
          } });
          HEART.forEach((row, r) => { for (let c = 0; c < 5; c++) if (row[c] === "1") {
            ctx.fillStyle = r === 0 && c === 1 ? "#ffc2cc" : "#ff7d92";
            ctx.fillRect(ox + c * 2, oy + r * 2, 2, 2);
          } });
        }
      },
    },

    fireworks: {
      dur: 6000,
      step(e) {
        // A rocket roughly every 0.7 s for as long as the show lasts, mostly to
        // the sides so the bursts are seen against the dark, not the fox.
        e.age = (e.age || 0) + 1;
        if (e.spawning && e.age % 11 === 1) {
          const x = [rnd(18, 45), rnd(205, 250), rnd(70, 190)][Math.floor(e.age / 11) % 3];
          e.ps.push({ k: "r", x, y: H - 20, vy: -5, ty: rnd(24, 62), col: pick(PARTY) });
        }
        const out = [];
        for (const p of e.ps) {
          if (p.k === "r") {
            p.y += p.vy;
            if (p.y > p.ty) { out.push(p); continue; }
            for (let i = 0; i < 18; i++) {
              const ang = (i / 18) * 6.28, sp = i % 2 ? 3.4 : 2; // two rings
              out.push({ k: "f", x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, col: i % 2 ? p.col : "#f7f4ec" });
            }
          } else {
            p.life++; p.vx *= 0.92; p.vy = p.vy * 0.92 + 0.06; p.x += p.vx; p.y += p.vy;
            if (p.life < 26) out.push(p);
          }
        }
        e.ps = out.slice(-MAX_PARTICLES);
      },
      draw(e, a) {
        for (const p of e.ps) {
          if (p.k === "r") { ctx.globalAlpha = a; dot(p.x, p.y, 3, "#f7f4ec"); dot(p.x, p.y + 4, 2, p.col); continue; }
          const f = a * Math.max(0, 1 - Math.pow(p.life / 26, 3));
          ctx.globalAlpha = f * 0.5; dot(p.x - p.vx * 2, p.y - p.vy * 2, 2, p.col); // trail
          ctx.globalAlpha = f; dot(p.x, p.y, p.life < 14 ? 3 : 2, p.col);
        }
      },
    },
  };

  // ---- player ------------------------------------------------------------------

  function ensureCanvas() {
    if (canvas) return true;
    const app = document.getElementById("app");
    if (!app) return false;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    c.className = "fx";
    c.style.display = "none";
    const g = c.getContext("2d");
    if (!g) return false;
    const buddy = app.querySelector("canvas.buddy");
    if (buddy) buddy.after(c); else app.prepend(c);
    canvas = c; ctx = g;
    return true;
  }

  function clearScreen() {
    if (ctx) { ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H); }
    if (canvas) canvas.style.display = "none";
  }

  function killTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function finish() {
    killTimer();
    cur = null;
    clearScreen();
  }

  function frame() {
    try {
      if (!cur) return finish();
      const now = Date.now();
      // Real elapsed time (so 8 s means 8 s), but never a huge jump.
      const dt = Math.min(200, now - cur.last);
      cur.last = now;
      const steps = Math.max(1, Math.min(3, Math.round(dt / STEP_MS)));
      for (let i = 0; i < steps; i++) {
        cur.spawning = cur.t < cur.ms - FADE_MS;
        cur.def.step(cur);
        cur.t += dt / steps;
      }
      if (cur.t >= cur.ms) return finish();
      const a = cur.t > cur.ms - FADE_MS ? Math.max(0, (cur.ms - cur.t) / FADE_MS) : 1;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      cur.def.draw(cur, a);
      ctx.globalAlpha = 1;
    } catch (err) {
      console.warn("[fx]", err);
      finish();
    }
  }

  function run() {
    if (cur && !timer && !document.hidden) {
      cur.last = Date.now();
      timer = setInterval(frame, STEP_MS);
    }
  }

  function play(name, ms) {
    try {
      finish();
      const def = EFFECTS[name];
      if (!def || reduced() || !ensureCanvas()) return;
      const dur = Math.max(500, Number(ms) || def.dur);
      cur = { name, def, t: 0, ms: dur, ps: [], n: 0, spawning: true, last: Date.now() };
      canvas.style.display = "block";
      frame();
      run();
    } catch (err) {
      console.warn("[fx]", err);
      finish();
    }
  }

  document.addEventListener("visibilitychange", () => {
    try { if (document.hidden) killTimer(); else run(); } catch (e) { /* never break the page */ }
  });

  CT.fx = {
    play,
    stop: () => { try { finish(); } catch (e) { /* ignore */ } },
    playing: () => (cur ? cur.name : null),
    running: () => !!timer, // for tests: is the timer alive?
    names: () => Object.keys(EFFECTS),
  };
})();
