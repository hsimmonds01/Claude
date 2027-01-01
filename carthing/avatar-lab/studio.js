/*
 * Desk buddies, clean version. 267x160 grid, shown at 3x on the 800x480 screen.
 *
 * Rules that keep it clean:
 *   - shapes are smooth vector paths snapped to hard pixels (no fuzzy edges)
 *   - only the buddy gets a white outline; props are flat, two tones at most
 *   - one accent colour per buddy, repeated in the props
 *   - words are normal crisp text laid over the top, never drawn as pixels
 * Every animation is a 16-frame loop and frames are cached, so a running
 * scene costs one image copy per tick.
 *
 *   Studio.draw(canvas, { who: "fox|coffee|both", scene, t })
 */
(function () {
  "use strict";
  const W = 267, H = 160, DESK = 112, BG = "#0c0e13", WHITE = "#f7f4ec";
  const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H;
  const cx2d = tmp.getContext("2d", { willReadFrequently: true });
  const hex = (c) => { const n = parseInt(c.slice(1), 16); return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; };

  class Layer {
    constructor(x = 0, y = 0, s = 1) { this.p = new Uint32Array(W * H); this.x = x; this.y = y; this.s = s; }
    at(x, y, s = 1) { this.x = x; this.y = y; this.s = s; return this; }
    // d = SVG path. o: { w: stroke width, m: mirror, both, inside: only paint over existing pixels }
    path(d, c, o = {}) {
      if (o.both) { this.path(d, c, { ...o, both: 0 }); return this.path(d, c, { ...o, both: 0, m: 1 }); }
      const g = cx2d, k = this.s;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      g.setTransform(o.m ? -k : k, 0, 0, k, this.x, this.y);
      const q = new Path2D(d);
      if (o.w) { g.lineWidth = o.w; g.lineCap = o.cap || "round"; g.lineJoin = "round"; g.strokeStyle = "#000"; g.stroke(q); } else { g.fillStyle = "#000"; g.fill(q); }
      const a = g.getImageData(0, 0, W, H).data, v = hex(c);
      for (let i = 0, j = 3; i < this.p.length; i++, j += 4) if (a[j] > 127 && (!o.inside || this.p[i])) this.p[i] = v;
      return this;
    }
    oval(x, y, rx, ry, c, o) { return this.path(`M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`, c, o); }
    box(x, y, w, h, c, r = 0, o) { return this.path(r ? `M${x + r} ${y}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - 2 * r}q0 ${r} ${-r} ${r}h${2 * r - w}q${-r} 0 ${-r} ${-r}v${2 * r - h}q0 ${-r} ${r} ${-r}` : `M${x} ${y}h${w}v${h}h${-w}z`, c, o); }
    line(d, c, w, o) { return this.path(d, c, { ...o, w }); }
    edge(c, n = 2) {
      const src = this.p.slice(), v = hex(c), pts = [];
      for (let y = -n; y <= n; y++) for (let x = -n; x <= n; x++) if (x * x + y * y <= n * n + .5) pts.push([x, y]);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (src[i]) continue; for (const [a, b] of pts) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < W && Y < H && src[Y * W + X]) { this.p[i] = v; break; } } }
      return this;
    }
    add(l) { for (let i = 0; i < this.p.length; i++) if (l.p[i]) this.p[i] = l.p[i]; return this; }
  }

  const SPLIT = new Set(["commute", "match", "music", "focus", "break", "hello"]);
  // "calm" = the same scene without the live-event props (umbrella and rain, scarf, headphones, raised arms).
  // Set once per frame() call so the small helpers below need no extra argument.
  let CALM = false;
  // "extra" = a small variation on a scene: goal (Chelsea scored), santa / party (hats), boop (nose booped), peek (one eye open at night).
  // Set once per frame() call like CALM; "" means the normal scene, so existing sheets are unchanged.
  let EXTRA = "";
  const HATS = new Set(["santa", "party"]);
  const FOX = { fur: "#f07d35", deep: "#c9551f", pale: "#fff2df", paw: "#33283b", nose: "#1b1620", accent: "#f07d35" };
  const CUP = { body: "#2aa198", deep: "#1c746e", rim: WHITE, hand: WHITE, shoe: "#f2c14b", mouth: "#0c0e13", accent: "#2aa198" };
  const bob = (t, a = 1) => Math.round(Math.sin((t / 16) * Math.PI * 2) * a), beat = (t) => (t % 4 < 2 ? 0 : 1);

  // two big eyes that nearly touch; everything the buddy feels is in here
  function eyes(L, y, gap, scene, t, lid, happy, peek) {
    if (peek) return peekEyes(L, y, gap, t, lid);
    const shut = scene === "sleep" || (t === 9 && scene !== "needs");
    if (shut || happy) {
      for (const s of [-1, 1]) L.line(shut ? `M${s * gap - 7} ${y + 1}q7 6 14 0` : `M${s * gap - 7} ${y + 4}q7 -11 14 0`, lid, 3);
      return;
    }
    const look = { work: [t < 8 ? -2 : 3, 5], needs: [0, 0], focus: [1, 6], commute: [CALM ? 5 : 4, CALM ? 0 : -3], match: [5, 1], music: [t < 8 ? -3 : 3, 1], break: [5, 3], idle: [Math.round(3 * Math.sin((t / 16) * Math.PI * 2)), 0], hello: [4, 1] }[scene] || [0, 0];
    for (const s of [-1, 1]) {
      const x = s * gap;
      L.oval(x, y, 10, 13, WHITE).oval(x + look[0], y + look[1], 4.6, scene === "needs" ? 6 : 5.6, "#101218").box(x + look[0] - 3, y + look[1] - 4, 3, 3, WHITE);
    }
  }
  // night peek: left eye shut, right eye half open and looking straight at the viewer; a short slow blink at the end of the loop
  function peekEyes(L, y, gap, t, lid) {
    L.line(`M${-gap - 7} ${y + 1}q7 6 14 0`, lid, 3);
    const x = gap;
    if (t === 13 || t === 14) return L.line(`M${x - 7} ${y + 1}q7 6 14 0`, lid, 3);
    const gl = t < 3 ? -3 : 0, sq = t === 12 || t === 15 ? 5 : 0;
    L.oval(x, y, 10, 13, WHITE).oval(x + gl, y + 3, 4.6, 5.6, "#101218").box(x + gl - 3, y - 1, 3, 3, WHITE);
    L.box(x - 11, y - 14, 22, 10 + sq, FOX.fur).line(`M${x - 9.5} ${y - 4 + sq}h19`, lid, 2.5);
  }
  const armsFor = (scene) => ({ needs: "sign", done: "up", match: CALM ? "desk" : "up" }[scene] || "desk");

  function fox(S, x, y, s, scene, t, tuck) {
    const c = FOX, sw = scene === "sleep" ? 0 : bob(t * (scene === "done" ? 2 : 1), 2), puff = scene === "needs";
    const tail = new Layer(x, y, s), L = new Layer(x, y, s);
    const tx = 56 + sw, k = puff ? 5 : 0;
    // tail: one fat curl, cream tip
    tail.path(`M10 58C34 66 46 50 ${tx - 20 - k} 20C${tx - 22 - k} 4 ${tx - 12} -10 ${tx - 2} -20C${tx + 12 + k} -4 ${tx + 18 + k} 26 ${tx + 4} 48C${tx - 8} 64 30 72 10 70Z`, c.fur);
    tail.path(`M${tx - 60} -30h110v36l-9 -6l-9 7l-9 -7l-9 7l-9 -7l-65 3z`, c.pale, { inside: 1 });
    if (!tuck) S.add(tail.edge(WHITE));
    // legs, body, head: one silhouette
    if (!tuck) L.box(-17, 48, 9, 32, c.paw).box(8, 48, 9, 32, c.paw).path("M-26 84q0 -8 9 -8h9v8z", c.paw).path("M26 84q0 -8 -9 -8h-9v8z", c.paw);
    L.path("M-20 14C-26 34 -26 50 -20 60H20C26 50 26 34 20 14Z", c.fur);
    L.path("M-10 20C-13 36 -11 48 0 52C11 48 13 36 10 20Z", c.pale);
    L.path("M0 -24C6 -24 12 -23 16 -21L31 -46C33 -49 36 -48 36 -45L39 -12C41 -5 45 2 50 7L42 9L45 16C34 24 16 30 0 30C-16 30 -34 24 -45 16L-42 9L-50 7C-45 2 -41 -5 -39 -12L-36 -45C-36 -48 -33 -49 -31 -46L-16 -21C-12 -23 -6 -24 0 -24Z", c.fur);
    L.path("M0 6C10 6 14 14 24 10C32 7 40 5 50 7L42 9L45 16C34 24 16 30 0 30C-16 30 -34 24 -45 16L-42 9L-50 7C-40 5 -32 7 -24 10C-14 14 -10 6 0 6Z", c.pale);
    L.edge(WHITE);
    L.path("M24 -23L32 -37L34 -17Z", c.deep, { both: 1 });
    const big = scene === "done", happy = big || EXTRA === "goal" || EXTRA === "boop";
    eyes(L, -3, 11.5, scene, t, "#1b1620", happy, EXTRA === "peek");
    L.path("M-5 13h10q0 6 -5 6t-5 -6z", c.nose);
    const m = "#1b1620";
    if (scene === "needs") L.oval(0, 24, 2.5, 2.5, m); else if (big || EXTRA === "goal" || (scene === "match" && !CALM)) L.path("M-5 21h10q-1 6 -5 6t-5 -6z", m); else L.line("M0 18v3M-4 21q4 4 8 0", m, 2);
    if (EXTRA === "boop") for (const q of [-1, 1]) L.oval(q * 28, 11, 6, 3.5, "#f59fae", { inside: 1 });
    if (scene === "match" && !CALM) scarf(L, 32, 23);
    S.add(L);
    return { fill: c.fur, hand: c.paw, sho: [20, 40], top: -24, side: 41, headY: -4, accent: c.accent };
  }

  function coffee(S, x, y, s, scene, t) {
    const c = CUP, L = new Layer(x, y, s), kick = scene === "sleep" ? 0 : bob(t, 2), n = s < .7 ? 1 : 2;
    L.line(`M-13 34L${-14 + kick} 54`, c.body, 7).line(`M13 34L${14 - kick} 54`, c.body, 7);
    for (const q of [-1, 1]) L.path(`M${q * 9 + (q < 0 ? kick : -kick)} 52h${q * 9}q${q * 8} 1 ${q * 8} 9h${q * -17}z`, c.shoe);
    L.line("M30 -14C52 -18 52 20 28 18", c.deep, 8);
    L.path("M-32 -30H32V22Q32 38 16 38H-16Q-32 38 -32 22Z", c.body).oval(0, -30, 32, 7, c.rim);
    L.edge(WHITE, n);
    L.oval(0, -30, 28, 5, "#5d3420");
    L.oval(-6, -30, 14, 2, "#a8693f");
    L.path("M25 -20h7v42q0 16 -16 16h-6q15 -2 15 -18z", c.deep, { inside: 1 });
    const happy = scene === "done" || scene === "break" || EXTRA === "goal" || EXTRA === "boop";
    eyes(L, -4, 11.5, scene, t, "#0c0e13", happy);
    if (scene === "needs") L.oval(0, 20, 3, 3.5, c.mouth); else if (scene === "done" || scene === "break" || EXTRA === "goal" || (scene === "match" && !CALM)) L.path("M-6 16h12q-1 8 -6 8t-6 -8z", c.mouth); else L.line("M-4 18q4 4 8 0", c.mouth, 2);
    if (EXTRA === "boop") for (const q of [-1, 1]) L.oval(q * 22, 9, 6, 3.5, "#f59fae");
    if (scene === "match" && !CALM) scarf(L, 29, 33);
    S.add(L);
    // steam carries the mood
    const st = new Layer(x, y, s), up = (t % 8);
    if (scene === "needs") for (const q of [-1, 1]) st.oval(q * (24 + up * 1.5), -44 - up, 3 + up / 3, 3 + up / 4, WHITE);
    else if (scene === "done" || EXTRA === "boop") st.path("M0 -40C-14 -50 -8 -60 0 -54C8 -60 14 -50 0 -40Z", "#ff7d92");
    else if (EXTRA === "goal") st.path("M0 -40C-14 -50 -8 -60 0 -54C8 -60 14 -50 0 -40Z", "#5d8ee8");
    else if (!["sleep", "music", "commute", "break"].includes(scene)) for (const q of [-9, 5]) st.line(`M${q} -42q${3 + bob(t)} -4 0 -8t0 -8`, "#cfd6de", 2.4);
    S.add(st);
    return { mug: true, fill: c.body, hand: c.hand, sho: [32, 12], top: -36, side: 33, headY: -4, accent: c.accent };
  }
  function scarf(L, y, w) { L.box(-w, y - 4, w * 2, 9, "#2a5cc7", 3); for (let i = -w + 7; i < w - 4; i += 13) L.box(i, y - 4, 5, 9, WHITE); L.box(-w + 4, y + 4, 9, 18, "#2a5cc7").box(-w + 4, y + 14, 9, 4, WHITE); }

  // ---- room ---------------------------------------------------------------
  function room(S, scene, t, split, accent) {
    S.path(`M0 0H${W}V${H}H0Z`, scene === "needs" ? "#c42b45" : BG);
    if (!split && scene !== "needs") {
      const night = scene === "sleep", w = new Layer(50, 40);
      w.path("M-22 26V-6A22 22 0 0 1 22 -6V26Z", night ? "#16224a" : "#3f7fc0").path("M-22 26V8H22V26Z", night ? "#1f2f63" : "#76b0de", { inside: 1 });
      if (night) w.oval(8, -10, 6, 6, "#f6ecc0").oval(11, -12, 5, 5, "#16224a").box(-12, -8, 2, 2, WHITE).box(-6, -18, 2, 2, WHITE); else w.path(`M-14 -2h14q0 -4 -4 -4q-2 -5 -6 -1q-4 0 -4 5z`, "#dcebf5");
      w.path("M-22 26V14h7v-4h6v6h6v-11h7v9h6v-5h7v7h5v10z", night ? "#0f1838" : "#2c5688", { inside: 1 });
      w.edge("#59616f").line("M0 -26V26M-21 6H21", "#59616f", 2, { cap: "butt" }).box(-27, 27, 54, 3, "#8d95a3");
      S.add(w);
      // wall clock, for the other side of the room
      const h = new Layer(220, 42); h.oval(0, 0, 14, 14, WHITE).edge(accent).line(night ? "M0 0L-3 -8" : "M0 0L6 -4", "#1b1620", 2).line(night ? "M0 0L8 5" : "M0 0V-10", "#1b1620", 2); S.add(h);
    }
    if (scene === "commute" && !CALM) for (let i = 0; i < 16; i++) S.at(0, 0).box(8 + (i * 29) % 126, (i * 41 + t * 6) % 96, 1, 6, "#5f97c9");
    const a = split ? 8 : 24, b = split ? 134 : 243;
    if (!split) S.at(0, 0).box(a + 6, DESK + 6, 6, 38, "#8a6040").box(b - 12, DESK + 6, 6, 38, "#8a6040");
    S.at(0, 0).box(a, DESK, b - a, 6, "#c08a58").box(a, DESK, b - a, 2, "#dcaa76");
  }

  // ---- props: flat, two tones, accent colour first ------------------------
  function props(S, x, scene, t, a, solo, who) {
    if (who === "both" && ["match", "music", "break", "hello"].includes(scene)) return;
    const add = (px, fn) => { const l = new Layer(px, DESK); fn(l); S.add(l.edge(scene === "needs" ? "#c42b45" : BG, 2)); };
    if (["work", "done", "needs", "sleep", "idle"].includes(scene)) {
      add(222, (l) => l.line("M0 -14V-32M0 -20H-9V-27M0 -17H9V-23", "#4fae7d", 7).path("M-10 -15H10L7 0H-7Z", a.accent).box(-2, -38, 4, 4, "#ff9fb0"));
      if (solo) add(54, (l) => l.line("M10 -18L18 -34", "#8f9bab", 2).box(-18, -20, 36, 20, a.accent, 3).oval(-8, -10, 7, 7, "#1f232c").oval(-8, -10, 3, 3, "#8f9bab").box(3, -16, 11, 4, WHITE).box(3, -8, 4, 4, "#1f232c").box(10, -8, 4, 4, "#1f232c"));
    }
    if (scene === "work") add(x, (l) => l.path("M-24 -22q0 -2 2 -2h44q2 0 2 2v20h-48z", "#c5cfda").box(-28, -3, 56, 3, "#8f9bab").oval(0, -12, 3.5, 3.5, a.accent));
    if (scene === "focus") {
      add(x + 56, (l) => { const f = t / 16 * 6; l.path("M-11 -34H11Q11 -24 2 -19Q11 -14 11 -4H-11Q-11 -14 -2 -19Q-11 -24 -11 -34Z", "#d6e3ec").path(`M${-9 + f / 2} ${-29 + f}H${9 - f / 2}Q7 -23 0 -19Q-7 -23 ${-9 + f / 2} ${-29 + f}Z`, "#f2c14b").path(`M-9 -4Q-6 ${-8 - f} 0 ${-9 - f}Q6 ${-8 - f} 9 -4Z`, "#f2c14b").box(-14, -38, 28, 4, a.accent, 1).box(-14, -4, 28, 4, a.accent, 1); });
      add(x, (l) => l.path("M-23 0L-19 -9H19L23 0Z", WHITE).line("M-13 -6H6M-14 -3H-1", "#9aa5b5", 1));
    }
    if (scene === "match") add(x + 56, (l) => l.oval(0, -10, 10, 10, WHITE).path("M0 -14l4 3l-2 5h-4l-2 -5z", "#1b1620").path("M-10 -12l3 -5l2 3l-2 4zM10 -12l-3 -5l-2 3l2 4zM-5 -1l2 -3h6l2 3z", "#1b1620", { inside: 1 }));
    if (scene === "music") add(x + 51, (l) => { l.box(-18, -10, 36, 10, a.accent, 2).box(-16, -13, 32, 4, "#8f9bab").oval(-3, -15, 13, 3.5, "#1f232c").oval(-3, -15, 4, 1.2, t % 8 < 4 ? "#f2c14b" : WHITE).line("M14 -14V-24L4 -17", WHITE, 2).box(-13, -6, 3, 3, WHITE).box(-7, -6, 3, 3, WHITE); });
    if (scene === "break" && who !== "coffee") add(x + 56, (l) => { l.path("M-11 0L-7 -17H7L11 0Z", "#aeb9c6").path("M-7 -18L-10 -34H10L7 -18Z", "#c5cfda").path("M-10 -34L-15 -31L-9 -26Z", "#8f9bab").box(-10, -37, 20, 3, "#8f9bab").box(-2, -41, 4, 4, "#1f232c").line("M10 -32H16V-18", "#1f232c", 4).box(-8, -19, 16, 3, "#8f9bab"); });
    if (scene === "commute") add(x + 54, (l) => l.path("M-13 -3Q-13 -17 0 -17Q13 -17 14 -3Z", a.accent).box(-14, -4, 31, 4, a.accent, 1).line("M-5 -13L-7 -7M2 -14V-7M8 -12L10 -7", "#1b1620", 2));
    if (scene === "sleep") add(x, (l) => l.path("M-34 0Q-38 -10 -28 -11H28Q38 -10 34 0Z", "#dfe5f2"));
  }

  // hands (and only as much arm as the pose needs), drawn over the desk
  function hands(S, x, y, s, a, scene, t, n) {
    const L = new Layer(x, y, s), [sx, sy] = a.sho, pose = armsFor(scene), b = beat(t), dy = (DESK - y) / s;
    const hand = (hx, hy) => L.oval(hx, hy, 7, 6, a.hand);
    const arm = (q, cx, cy, hx, hy) => { L.line(`M${q * sx} ${sy}Q${cx} ${cy} ${hx} ${hy}`, a.fill, 8); };
    const rest = (q, up = 0) => { arm(q, q * (sx + 14), sy + 4, q * (sx + 9), dy - 5 - up); hand(q * (sx + 9), dy - 3 - up); };
    if (pose === "sign") {
      const w = beat(t >> 1);
      const sg = new Layer(x, y, s); sg.line(`M${62 + w} 14V-30`, "#a87449", 4, { cap: "butt" }).box(46 + w, -58, 32, 34, WHITE, 3).box(59 + w, -52, 6, 14, "#c42b45").box(59 + w, -35, 6, 6, "#c42b45"); S.add(sg);
      arm(1, sx + 28, sy + 8, 62 + w, 12); hand(62 + w, 10); rest(-1);
    } else if (pose === "up") {
      const g = EXTRA === "goal", w = bob(t * 2, g ? 3 : 2), r = scene === "match" ? 52 : 62, hy = g ? -34 : -14; for (const q of [-1, 1]) { arm(q, q * (r - 4), sy + 6, q * r, hy + w * q); hand(q * r, hy - 4 + w * q); }
    } else if (CALM && (scene === "commute" || scene === "match")) {
      rest(-1); rest(1);
    } else if (scene === "commute") {
      arm(1, sx + 14, sy + 10, 46, 12); rest(-1);
    } else if (scene === "break" && a.kind === "coffee") {
      arm(1, sx + 30, sy + 8, 52, -34); rest(-1);
    } else if (scene === "break") { arm(-1, -sx - 22, sy + 14, -40, 24); rest(1); }
    else if (scene === "work") { hand(-22, dy - 4 - b); hand(22, dy - 5 + b); }
    else if (scene === "music") { rest(-1, CALM ? 0 : b * 4); rest(1, CALM ? 0 : (1 - b) * 4); }
    else { hand(-20, dy - 3); hand(20, dy - 3); }
    if (scene === "commute" && !CALM) {
      const u = new Layer(x, y, s), top = a.kind === "coffee" ? -46 : -44;
      u.line(`M45 12L30 ${top + 2}`, "#a87449", 3).path(`M-22 ${top}C-16 ${top - 24} 60 ${top - 24} 66 ${top}q-7 -5 -14 0q-8 -5 -15 0q-7 -5 -15 0q-7 -5 -15 0q-8 -5 -15 0q-7 -5 -14 0z`, "#f2c14b"); S.add(u.edge(BG, 1));
      hand(45, 10);
    }
    if (scene === "break" && a.kind === "coffee") { const p = new Layer(x, y, s); p.path("M34 -58L58 -66L66 -42L44 -34Z", "#c5cfda").path("M34 -58L22 -46L26 -43L38 -46Z", "#8f9bab").line("M60 -64L74 -60L68 -44", "#8a6040", 4).line("M23 -44Q19 -40 19 -31", "#5d3420", 3); S.add(p.edge(BG, 1)); hand(54, -34); }
    if (n) L.edge(WHITE, n);
    S.add(L);
    if (scene === "break" && a.kind === "fox") { const m = new Layer(x, y, s); const mc = a.solo ? "#2aa198" : "#e9edf2"; m.line("M-52 16C-62 14 -62 28 -52 27", mc, 4).box(-53, 10, 19, 21, mc, 3).box(-53, 10, 19, 4, "#5d3420").edge(BG, 1); for (const q of [-48, -40]) m.line(`M${q} 4q${2 + bob(t)} -3 0 -6t0 -6`, "#cfd6de", 1.6); S.add(m); const h = new Layer(x, y, s); h.oval(-37, 25, 6, 5, a.hand).edge(WHITE, n); S.add(h); }
    if (scene === "focus") { const p = new Layer(x, y, s), i = t % 8; p.line(`M${11 + i} ${dy - 4}L${20 + i} ${dy - 18}`, "#f2c14b", 3); S.add(p); }
  }
  // Hats are drawn on a layer whose origin/scale map the fox-head design onto either head: (px, py) is where the
  // crown centre lands in the buddy's own coordinates, sc shrinks it for the mug. Flat, two tones, dark edge.
  function hat(S, x, y, s, a, kind) {
    const mug = !!a.mug, sc = mug ? .8 : 1, px = mug ? -4 : 0, py = mug ? -35 : -25;
    const L = new Layer(x + s * px, y + s * (py + 25 * sc), s * sc);
    if (kind === "santa") {
      L.path("M-15 -28C-16 -48 2 -60 20 -53Q32 -47 31 -33L17 -28Z", "#d93a3a");
      L.path("M12 -62H40V-24H17C14 -36 12 -44 4 -50Z", "#a82a2a", { inside: 1 });
      L.box(-18, -31, 36, 9, WHITE, 4).oval(30, -31, 5.5, 5.5, WHITE);
    } else {
      const teal = mug ? "#f07d35" : "#2aa198", band = mug ? "#c9551f" : "#1c746e";
      L.path("M-13 -25L3 -59L14 -25Z", teal).line("M-14 -35L10 -43M-10 -45L7 -50", "#f2c14b", 3, { inside: 1 }).box(-14, -29, 29, 7, band, 2).oval(3, -60, 4.5, 4.5, "#f2c14b");
    }
    S.add(L.edge(BG, mug ? 1 : 1));
  }
  function headgear(S, x, y, s, a, scene, t) {
    const L = new Layer(x, y, s), w = a.side, h = a.top;
    if (HATS.has(EXTRA)) hat(S, x, y, s, a, EXTRA);
    if (scene === "music" && !CALM) { L.line(`M${-w} ${a.headY}C${-w} ${h - 16} ${w} ${h - 16} ${w} ${a.headY}`, "#e9edf2", 4).box(-w - 5, a.headY - 8, 10, 20, a.accent === "#f07d35" ? "#2aa198" : "#f2c14b", 4).box(w - 5, a.headY - 8, 10, 20, a.accent === "#f07d35" ? "#2aa198" : "#f2c14b", 4); S.add(L.edge(BG, 1)); }
    if (scene === "sleep") { L.path(`M${-w + 12} ${h + 5}C-10 ${h - 26} 22 ${h - 20} ${w + 8} ${h + 8}L${w - 10} ${h + 5}Z`, "#5870c8").box(-w + 8, h + 1, w * 2 - 16, 7, WHITE, 3).oval(w + 8, h + 9, 4, 4, WHITE); S.add(L.edge(BG, 1)); }
  }

  const memo = new Map();
  function frame({ who = "fox", scene = "work", t = 0, calm = false, extra = "" }) {
    t = ((t % 16) + 16) % 16; const key = who + scene + t + (calm ? "c" : "") + (extra ? "|" + extra : ""); if (memo.has(key)) return memo.get(key);
    CALM = !!calm; EXTRA = extra || "";
    const main = who === "coffee" ? "coffee" : "fox", split = SPLIT.has(scene), S = new Layer(), x = split ? 64 : main === "fox" ? 126 : 133;
    const hop = scene === "done" ? -Math.abs(bob(t, 4)) : EXTRA === "goal" ? -Math.abs(bob(t * 2, 4)) : scene === "sleep" ? 3 : 0, accent = (main === "fox" ? FOX : CUP).accent;
    const s = 1, y = (main === "fox" ? DESK - 48 * s : DESK - 38 * s) + hop + (scene === "sleep" && main === "coffee" ? -3 : 0);
    room(S, scene, t, split, accent);
    let a; const desk = () => { const d = new Layer(); d.box(split ? 8 : 24, DESK, split ? 126 : 219, 6, "#c08a58").box(split ? 8 : 24, DESK, split ? 126 : 219, 2, "#dcaa76"); S.add(d); };
    if (main === "fox") { a = fox(S, x, y, s, scene, t, split); if (split) S.at(0, 0).box(0, DESK + 6, 140, H, BG).box(136, 0, W, H, BG); desk(); } else a = coffee(S, x, y, s, scene, t);
    a.kind = main; a.solo = who !== "both"; headgear(S, x, y, s, a, scene, t);
    props(S, x, scene, t, a, who !== "both", who);
    hands(S, x, y, s, a, scene, t, 2);
    if (who === "both") {
      const buddy = !split || ["match", "music", "break", "hello"].includes(scene), mx = split ? x + 53 : 48, k = split ? .42 : .46;
      if (buddy) { const my = DESK - 38 * k - (scene === "done" ? Math.abs(bob(t + 4, 4)) : EXTRA === "goal" ? Math.abs(bob(t * 2 + 4, 4)) : 0), b = coffee(S, mx, my, k, scene, t); headgear(S, mx, my, k, b, scene, t); }
    }
    if (scene === "done") { const c = ["#f2c14b", "#ff7d92", "#2aa198", WHITE]; for (let i = 0; i < 18; i++) S.at(0, 0).box((i * 53 + 11) % W, (i * 31 + t * 6) % 96, 3, 3, c[i % 4]); }
    const img = new ImageData(new Uint8ClampedArray(S.p.buffer), W, H); memo.set(key, img); if (memo.size > 200) memo.delete(memo.keys().next().value);
    return img;
  }
  window.Studio = { W, H, split: (s) => SPLIT.has(s), draw(c, o) { if (c.width !== W) { c.width = W; c.height = H; } c.getContext("2d").putImageData(frame(o), 0, 0); },
    // What the device actually shows: one pre-rendered 16-frame sheet per entry (tools/render-buddy.js).
    sheets: [["work", { scene: "work" }], ["needs", { scene: "needs" }], ["done", { scene: "done" }], ["idle", { scene: "idle" }], ["sleep", { scene: "sleep" }],
      ["commute-rain", { scene: "commute" }], ["commute-dry", { scene: "commute", calm: true }],
      ["match-live", { scene: "match" }], ["match-calm", { scene: "match", calm: true }],
      ["music-on", { scene: "music" }], ["music-off", { scene: "music", calm: true }],
      ["focus", { scene: "focus" }], ["break", { scene: "break" }], ["hello", { scene: "hello" }],
      ["match-goal", { scene: "match", extra: "goal" }], ["hello-santa", { scene: "hello", extra: "santa" }], ["idle-santa", { scene: "idle", extra: "santa" }],
      ["hello-party", { scene: "hello", extra: "party" }], ["idle-party", { scene: "idle", extra: "party" }],
      ["hello-boop", { scene: "hello", extra: "boop" }], ["idle-boop", { scene: "idle", extra: "boop" }], ["sleep-peek", { scene: "sleep", extra: "peek" }]],
    scenes: [["work", "Working"], ["needs", "Needs you"], ["done", "Finished"], ["commute", "Commute"], ["match", "Chelsea"], ["music", "Spotify"], ["focus", "Focus"], ["break", "Coffee break"], ["sleep", "Night"]] };
})();
