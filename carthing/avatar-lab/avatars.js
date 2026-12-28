/*
 * Avatar lab: original pixel characters for the Car Thing screens.
 * Everything is drawn from code on a 200x120 grid (x4 = 800x480 exactly).
 *
 *   AV.draw(canvas, { who, look, scene, t })   t = frame number (~10 per second)
 *   AV.cast    characters and their looks
 *   AV.scenes  what the avatar can be doing
 *
 * A character supplies its body and a few anchor points (eyes, shoulders, top
 * of head). Arms, eyes, props and the room are shared, so adding a scene gives
 * it to every character.
 */
(function () {
  "use strict";
  const W = 200, H = 120, DESK = 86;
  const INK = "#0b0d12", LINE = "#f6f3ea";

  // ---- pixel layer --------------------------------------------------------
  class Layer {
    constructor() { this.p = new Array(W * H).fill(null); }
    dot(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) this.p[y * W + x] = c; }
    get(x, y) { return x < 0 || y < 0 || x >= W || y >= H ? null : this.p[y * W + x]; }
    rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j, c); return this; }
    oval(cx, cy, rx, ry, c, only) {
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++)
        if (((x - cx) / (rx + .3)) ** 2 + ((y - cy) / (ry + .3)) ** 2 <= 1 && (!only || only.includes(this.get(Math.round(x), Math.round(y))))) this.dot(x, y, c);
      return this;
    }
    poly(pts, c, only) {
      const ys = pts.map((p) => p[1]);
      for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
        const xs = [];
        pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); });
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x <= Math.round(xs[i + 1]); x++) if (!only || only.includes(this.get(x, y))) this.dot(x, y, c);
      }
      return this;
    }
    line(x0, y0, x1, y1, c, th = 1) {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n; th === 1 ? this.dot(x, y, c) : this.rect(Math.round(x - th / 2), Math.round(y - th / 2), th, th, c); }
      return this;
    }
    // shoulder -> elbow -> hand, as one smooth bend
    arm(a, e, b, c, th = 3) {
      let px = a[0], py = a[1];
      for (let i = 1; i <= 10; i++) { const k = i / 10, q = 1 - k, x = q * q * a[0] + 2 * q * k * e[0] + k * k * b[0], y = q * q * a[1] + 2 * q * k * e[1] + k * k * b[1]; this.line(px, py, x, y, c, th); px = x; py = y; }
      return this;
    }
    // sticker outline round everything drawn on this layer
    outline(c = LINE) {
      const src = this.p.slice(), on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && src[y * W + x];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!src[y * W + x] && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1))) this.p[y * W + x] = c;
      return this;
    }
    over(l) { l.p.forEach((c, i) => { if (c) this.p[i] = c; }); return this; }
    text(s, x, y, c, k = 1) {
      for (const ch of String(s).toUpperCase()) {
        const g = FONT[ch] || FONT[" "], w = g.length / 5;
        for (let i = 0; i < g.length; i++) if (g[i] === "1") this.rect(x + (i % w) * k, y + Math.floor(i / w) * k, k, k, c);
        x += (w + 1) * k;
      }
      return this;
    }
  }
  const FONT = {};
  ("A010101111101101 B110101110101110 C011100100100011 D110101101101110 E111100110100111 F111100110100100 G011100101101011 H101101111101101 I111010010010111 J001001001101010 K101101110101101 L100100100100111 M101111111101101 N110101101101101 O010101101101010 P110101110100100 Q010101101110011 R110101110101101 S011100010001110 T111010010010010 U101101101101111 V101101101101010 W101101111111101 X101101010101101 Y101101010010010 Z111001010100111 " +
    "0111101101101111 1010110010010111 2110001010100111 3110001010001110 4101101111001001 5111100110001110 6011100111101111 7111001010010010 8111101111101111 9111101111001110 !010010010000010 :000010000010000 -000000111000000 '010010000000000 +000010111010000 %101001010100101").split(" ").forEach((g) => (FONT[g[0]] = g.slice(1)));
  FONT.N = "10011101101110011001"; FONT.M = "1000111011101011000110001"; FONT.W = "1000110001101011101110001";
  FONT[" "] = "000000000000000";

  const wave = (t, period, amp = 1) => Math.round(Math.sin((t / period) * Math.PI * 2) * amp);

  // ---- characters ---------------------------------------------------------
  // body(L, k) draws behind the desk; k = { x, y, t, scene, o:look options }

  const cast = {
    fox: {
      name: "Fox", nick: "Scout",
      about: "Scruffy, quick and nosy. Always looks like it knows a shortcut.",
      looks: [
        { id: "a", name: "Street fox", note: "Classic orange with a courier satchel", main: "#f07a2b", dark: "#c4541b", pale: "#fff1dc", sock: "#3a2c40", acc: "#2f9e9a", rx: 23, ry: 16, ear: 19, bag: 1 },
        { id: "b", name: "Dusk fox", note: "Midnight blue with a mustard scarf", main: "#35427a", dark: "#232c56", pale: "#f6f3ea", sock: "#2f9e9a", acc: "#f2b632", rx: 23, ry: 16, ear: 21, scarf: 1 },
      ],
      at: (k) => ({ eyeY: k.y + 53, gap: 9, erx: 6, ery: 8, top: k.y + 56 - k.o.ry, headW: k.o.rx, sho: 14, shoY: k.y + 78 }),
      body(L, k) {
        const { x, y, t, o } = k, cy = y + 56, sw = wave(t, k.scene === "done" ? 6 : 22, 3);
        // the tail is a mood gauge: wags, bristles on alert, hides on busy sides
        const side = ["needs", "commute", "match"].includes(k.scene) ? -1 : 1, tx = x + side * 38 + sw, puff = k.scene === "needs" ? 3 : 0;
        L.arm([x + side * 10, 86], [x + side * 42, 92], [tx, 68], o.main, 9);
        L.oval(tx, 64, 8 + puff, 12, o.main).poly([[tx - 7 - puff, 58], [tx - 3, 61], [tx, 58], [tx + 3, 61], [tx + 7 + puff, 58], [tx + side * 3, 43 - puff]], o.pale);
        if (puff) for (const j of [56, 63, 70]) for (const q of [-1, 1]) L.poly([[tx + q * 8, j - 2], [tx + q * 15, j - 3], [tx + q * 8, j + 4]], o.main);
        L.oval(x, y + 82, 15, 15, o.main).oval(x, y + 84, 8, 12, o.pale);
        const e = o.ear, tw = t % 40 < 3 ? 1 : 0;
        L.poly([[x - 23, cy - 4], [x - 21 - tw, cy - o.ry - e + 5], [x - 4, cy - o.ry + 3]], o.main).poly([[x + 23, cy - 4], [x + 21, cy - o.ry - e + 5], [x + 4, cy - o.ry + 3]], o.main);
        L.poly([[x - 19, cy - 9], [x - 19 - tw, cy - o.ry - e + 11], [x - 9, cy - o.ry + 3]], k.o.id === "b" ? o.acc : o.dark).poly([[x + 19, cy - 9], [x + 19, cy - o.ry - e + 11], [x + 9, cy - o.ry + 3]], k.o.id === "b" ? o.acc : o.dark);
        L.oval(x, cy, o.rx, o.ry, o.main);
        // cheek fluff, then pale face mask
        for (const s of [-1, 1]) L.poly([[x + s * (o.rx - 7), cy - 3], [x + s * (o.rx + 7), cy + 5], [x + s * (o.rx - 1), cy + 7], [x + s * (o.rx + 2), cy + 13], [x + s * (o.rx - 13), cy + 14]], o.pale);
        L.oval(x, cy + 11, 11, 7, o.pale).oval(x, cy + 9, 18, 6, o.pale, [o.main]);
        L.poly([[x - 3, cy + 6], [x + 4, cy + 6], [x, cy + 10]], INK);
        mouth(L, x, cy + 11, k);
        if (o.scarf) { L.rect(x - 14, y + 72, 29, 5, o.acc).rect(x + 6, y + 75, 6, 11, o.acc).rect(x + 6, y + 82, 6, 1, "#b9821a"); }
        if (o.bag) L.line(x - 12, y + 74, x + 12, y + 88, o.acc, 3);
      },
    },

    pigeon: {
      name: "Pigeon", nick: "Gaffer",
      about: "Self-appointed site manager. Takes the job far too seriously.",
      looks: [
        { id: "a", name: "Site manager", note: "Hi-vis, hard hat, stolen chip", main: "#9aa3b8", dark: "#5f6880", neck: "#2f9e7e", neck2: "#8d5cc4", bw: 27, hr: 21, hy: 54, vest: "#e3f03a", edge: "#7d8a14", foot: "#f2727f", hat: "#ffb01f" },
        { id: "b", name: "Market trader", note: "Flat cap, waistcoat, stolen chip", main: "#9aa3b8", dark: "#5f6880", neck: "#2f9e7e", neck2: "#8d5cc4", bw: 27, hr: 21, hy: 54, vest: "#8a4a3a", edge: "#5c2d24", foot: "#f2727f", cap: "#6d7f55" },
      ],
      at: (k) => ({ eyeY: k.y + k.o.hy - 1, gap: 10, erx: 7, ery: 8, top: k.y + k.o.hy - k.o.hr, headW: k.o.hr, sho: k.o.bw - 4, shoY: k.y + 76, ring: "#ff9b3d" }),
      body(L, k) {
        const { x, y, t, o } = k, bob = k.scene === "work" || k.scene === "music" ? wave(t, 8, 1) : 0, hy = y + o.hy + bob;
        L.poly([[x + o.bw - 6, 80], [x + o.bw + 13, 95], [x + o.bw - 2, 97]], o.dark);
        L.oval(x, y + 82, o.bw, 21, o.main);
        L.oval(x, hy, o.hr, o.hr, o.main);
        const n = hy + o.hr - 3;
        L.oval(x, n, o.hr - 1, 5, o.neck, [o.main]).oval(x, n + 3, o.hr + 1, 3, o.neck2, [o.main]);
        // folded wings: two dark bars each side
        for (const q of [-1, 1]) for (const j of [84, 89]) L.line(x + q * (o.bw - 1), y + j, x + q * (o.bw - 4), y + j + 3, o.dark, 2);
        // waistcoat / hi-vis, open at the front
        const all = [o.main, o.neck, o.neck2, o.dark];
        for (const q of [-1, 1]) {
          const v = [[x + q * 22, y + 74], [x + q * 13, y + 69], [x + q * 4, y + 82], [x + q * 4, 98], [x + q * 22, 98]];
          L.poly(v, o.vest, all).line(v[1][0], v[1][1], v[2][0], v[2][1], o.edge).line(x + q * 4, y + 82, x + q * 4, 99, o.edge).line(x + q * 22, y + 75, x + q * 22, 91, o.edge);
          if (o.hat) for (let i = 5; i < 22; i++) for (const r of [82, 83, 84]) if (L.get(x + q * i, y + r) === o.vest) L.dot(x + q * i, y + r, "#f4f8f8");
          if (o.cap) for (const j of [80, 85]) L.dot(x + q * 7, y + j, "#f2c230");
        }
        // beak with the white bump pigeons have
        const by = hy + 6, open = (k.scene === "needs" && t % 6 < 3) || k.scene === "done" || k.scene === "match";
        L.poly([[x - 4, by + 1], [x + 5, by + 1], [x + 9, by + 9], [x + 3, by + 6]], "#4b4450");
        if (open) L.poly([[x - 1, by + 4], [x + 6, by + 8], [x + 4, by + 11], [x, by + 9]], "#f2727f");
        L.oval(x - 2, by, 3, 2, LINE).oval(x + 3, by, 3, 2, LINE);
        if (k.scene !== "break" && k.scene !== "music" && k.scene !== "sleep") L.line(x + 17, hy - 1, x + 30, hy - 9, "#f2c94c", 3);
        if (HATS.has(k.scene)) return;
        const hat = new Layer(), h = hy - o.hr + 5;
        if (o.hat) hat.oval(x, h, 18, 11, o.hat).rect(x - 20, h + 1, 41, 12, null).rect(x - 21, h, 43, 3, o.hat).rect(x - 2, h - 11, 5, 11, "#ffe08a");
        else hat.oval(x + 1, h - 1, 20, 8, o.cap).rect(x - 21, h + 1, 44, 9, null).poly([[x - 17, h], [x + 10, h], [x + 4, h + 4], [x - 24, h + 4]], "#4e5d3b").rect(x, h - 9, 3, 2, "#4e5d3b");
        L.over(hat);
      },
    },

    raven: {
      name: "Raven", nick: "Nix",
      about: "Dry, clever, collects shiny things. Judges your code, kindly.",
      looks: [
        { id: "a", name: "Hoodie", note: "Night-shift coder in a purple hoodie", main: "#262a45", dark: "#1a1d33", limb: "#4a5488", sheen: "#5b61c4", acc: "#8d5cc4", foot: "#f4c542", rx: 20, ry: 17, hood: 1 },
        { id: "b", name: "Top hat", note: "Gentleman thief in hat and bow tie", main: "#262a45", dark: "#1a1d33", limb: "#4a5488", sheen: "#2f9e9a", acc: "#d8435a", foot: "#8b93b0", rx: 20, ry: 17, hat: 1 },
      ],
      at: (k) => ({ eyeY: k.y + 51, gap: 9, erx: 7, ery: 8, top: k.y + (k.o.hood ? 34 : 38), headW: k.o.hood ? 25 : 20, sho: 16, shoY: k.y + 77 }),
      body(L, k) {
        const { x, y, t, o } = k, cy = y + 55;
        L.poly([[x + 12, 80], [x + 34, 98], [x + 27, 99], [x + 24, 103], [x + 6, 100]], o.limb);
        if (o.hood) { L.oval(x, cy + 1, o.rx + 5, o.ry + 5, o.acc); L.oval(x, y + 84, 19, 17, o.acc); }
        else L.oval(x, y + 82, 18, 17, o.main);
        L.oval(x, cy, o.rx, o.ry, o.main);
        // blue-violet sheen across the brow
        for (let i = -12; i < -2; i++) if (L.get(x + i, cy - o.ry + 3 + Math.round(i * i / 40)) === o.main) L.dot(x + i, cy - o.ry + 3 + Math.round(i * i / 40), o.sheen);
        if (!o.hood) for (const s of [-1, 1]) L.line(x + s * 5, y + 78, x + s * 9, y + 83, o.sheen).line(x + s * 9, y + 83, x + s * 5, y + 86, o.sheen);
        if (o.hood) L.line(x - 5, y + 73, x - 5, y + 81, LINE).line(x + 5, y + 73, x + 5, y + 80, LINE);
        if (o.hat) { L.rect(x - 4, y + 74, 4, 4, o.acc).rect(x + 2, y + 74, 4, 4, o.acc).rect(x, y + 75, 2, 2, "#8d2233"); if (!HATS.has(k.scene)) L.rect(x - 11, cy - o.ry - 13, 23, 16, "#3a4274").rect(x - 11, cy - o.ry - 2, 23, 3, o.acc).rect(x - 17, cy - o.ry + 1, 35, 3, "#3a4274"); }
      },
      // big hooked beak, drawn over the eyes
      front(L, k) {
        const { x, y, t } = k, cy = y + 55, op = (k.scene === "needs" && t % 6 < 3) || k.scene === "done" || k.scene === "match" ? 1 : 0, b = new Layer();
        if (op) b.poly([[x - 2, cy + 8], [x + 9, cy + 10], [x + 4, cy + 15], [x - 1, cy + 13]], "#d8435a");
        b.poly([[x - 5, cy + 4], [x + 2, cy + 1], [x + 9, cy + 3], [x + 17, cy + 8], [x + 16, cy + 14], [x + 12, cy + 10], [x + 4, cy + 11], [x - 5, cy + 9]], "#8d96b8").line(x - 1, cy + 3, x + 9, cy + 4, "#c5cbe0").line(x - 4, cy + 8, x + 11, cy + 9, "#4a5170");
        L.over(b.outline(INK));
      },
    },

    mug: {
      name: "Mug of tea", nick: "Brew",
      about: "Warm, a bit wobbly. The steam gives away its mood.",
      looks: [
        { id: "a", name: "Camp mug", note: "Blue enamel, chipped, yellow wellies", main: "#2b5a8c", dark: "#1d4067", band: null, rim: "#f6f3ea", boot: "#f2c230", speck: 1 },
        { id: "b", name: "Stripy mug", note: "Kitchen classic, red trainers", main: "#ecd2a0", dark: "#c4a66f", band: "#3d7fc4", boot: "#d8435a" },
      ],
      at: (k) => ({ eyeY: k.y + 60, gap: 9, erx: 7, ery: 9, top: k.y + 40, headW: 21, sho: 20, shoY: k.y + 76, steam: 1, ring: k.o.band ? INK : null }),
      body(L, k) {
        const { x, y, t, o } = k;
        // tea steeps darker through the focus timer
        const tea = k.scene === "focus" ? ["#e8b46a", "#d2934c", "#b5652b", "#8f4a20"][(t >> 4) % 4] : "#b5652b";
        L.arm([x + 19, y + 54], [x + 43, y + 58], [x + 19, y + 78], o.dark, 5);
        L.rect(x - 21, y + 46, 43, 38, o.main).oval(x, y + 84, 21, 6, o.main).oval(x, y + 46, 21, 5, o.rim || o.dark).oval(x, y + 46, 18, 3, tea);
        if (o.band) for (const r of [79, 85]) for (let i = -21; i <= 21; i++) for (let j = 0; j < 3; j++) if (L.get(x + i, y + r + j) === o.main) L.dot(x + i, y + r + j, o.band);
        if (o.speck) [[-17, 74], [15, 80], [-8, 84], [5, 86], [-14, 81]].forEach(([a, b]) => L.rect(x + a, y + b, 2, 1, LINE));
        // teabag tag over the rim
        L.line(x - 19, y + 46, x - 19, y + 64, LINE).rect(x - 24, y + 64, 9, 9, "#f2c230").rect(x - 22, y + 67, 5, 1, "#8a5a3c").rect(x - 22, y + 69, 3, 1, "#8a5a3c");
        const m = o.speck ? LINE : INK, my = y + 73;
        if (k.scene === "done" || k.scene === "match") L.rect(x - 4, my - 1, 9, 2, INK).rect(x - 3, my + 1, 7, 2, INK).rect(x - 1, my + 2, 3, 2, "#f2727f");
        else if (k.scene === "needs") L.oval(x, my, 2, 3, INK);
        else L.line(x - 3, my - 1, x - 1, my + 1, m).line(x - 1, my + 1, x + 1, my + 1, m).line(x + 1, my + 1, x + 3, my - 1, m);
      },
    },
  };

  const HATS = new Set(["music", "sleep"]);

  function mouth(L, x, y, k) {
    if (k.scene === "done" || k.scene === "match") L.rect(x - 3, y + 1, 7, 2, INK).rect(x - 1, y + 3, 3, 1, "#f2727f");
    else if (k.scene === "needs") L.rect(x - 1, y + 1, 3, 3, INK);
    else L.dot(x - 2, y + 1, INK), L.dot(x - 1, y + 2, INK), L.dot(x, y + 1, INK), L.dot(x + 1, y + 2, INK), L.dot(x + 2, y + 1, INK);
  }

  // ---- eyes ---------------------------------------------------------------
  function eyes(L, x, a, scene, t) {
    const blink = scene !== "needs" && t % 43 < 2;
    for (const s of [-1, 1]) {
      const ex = x + s * a.gap, ey = a.eyeY;
      if (scene === "sleep" || blink) { L.oval(ex, ey, a.erx, a.ery - 1, a.lid); L.line(ex - 4, ey, ex - 2, ey + 2, a.lash, 2).line(ex - 2, ey + 2, ex + 2, ey + 2, a.lash, 2).line(ex + 2, ey + 2, ex + 4, ey, a.lash, 2); continue; }
      if (scene === "done" || (scene === "break" && a.steam)) { L.oval(ex, ey, a.erx, a.ery - 1, LINE); L.line(ex - 4, ey + 2, ex, ey - 2, INK, 2).line(ex, ey - 2, ex + 4, ey + 2, INK, 2); continue; }
      if (a.ring === INK) L.oval(ex, ey, a.erx + 1, a.ery + 1, INK); else if (a.ring) L.oval(ex, ey + 1, a.erx, a.ery, a.ring);
      L.oval(ex, ey, a.erx, a.ery, "#ffffff");
      let px = 0, py = 0, r = 3;
      if (scene === "work") { px = t % 24 < 12 ? -1 : 1; py = 3; }
      if (scene === "focus") { px = 0; py = 4; }
      if (scene === "needs") { r = 3.6; }
      if (scene === "commute") { px = -3; py = 0; }
      if (scene === "break") { px = -2; py = 3; }
      if (scene === "match") { px = 3; py = 1; }
      if (scene === "music") { px = wave(t, 16, 2); }
      L.oval(ex + px, ey + py, r - .6, r + .4, INK).rect(ex + px - 1, ey + py - 2, 2, 2, "#ffffff");
      if (scene === "focus") { L.oval(ex, ey, a.erx + 1, a.ery + 1, a.lid, null); L.oval(ex, ey, a.erx, a.ery, "#fff"); L.oval(ex + px, ey + py - 1, r - .6, r, INK); for (let j = -a.ery - 1; j <= -3; j++) for (let i = -a.erx - 1; i <= a.erx + 1; i++) if ((i / (a.erx + 1.3)) ** 2 + (j / (a.ery + 1.3)) ** 2 <= 1) L.dot(ex + i, ey + j, j === -3 ? INK : a.lid); }
    }
  }

  // ---- room ---------------------------------------------------------------
  const SKY = { day: ["#4d8fd6", "#8ec4ef"], dusk: ["#4a3b7c", "#e8875a"], night: ["#101a3a", "#1f2f5c"], rain: ["#3e5068", "#67809a"] };
  function room(L, scene, t, who) {
    const alert = scene === "needs", wall = alert ? (t % 10 < 5 ? "#c22a45" : "#9e1f38") : "#0b0d12";
    L.rect(0, 0, W, H, wall);
    // arched window with a made-up skyline
    const sky = SKY[scene === "sleep" ? "night" : scene === "commute" ? "rain" : scene === "break" || scene === "match" ? "dusk" : "day"];
    const win = new Layer(), wx = 32, wy = 34;
    win.oval(wx, wy, 19, 19, sky[0]).rect(wx - 19, wy, 39, 27, sky[0]).rect(wx - 19, wy + 9, 39, 18, sky[1]);
    if (scene === "sleep") { win.oval(wx + 7, wy - 6, 5, 5, "#fdf3c4").oval(wx + 9, wy - 7, 4, 4, sky[0]); [[-10, -4], [-3, -11], [-13, 6], [3, 5]].forEach(([a, b], i) => win.dot(wx + a, wy + b, (t + i * 9) % 30 < 24 ? "#fff" : sky[0])); }
    else if (scene !== "commute") { const c = (Math.floor(t / 6) % 60) - 30; win.oval(wx + c, wy - 4, 6, 2, "#e8f3fb", [sky[0]]).oval(wx + c + 3, wy - 6, 3, 2, "#e8f3fb", [sky[0]]); }
    [[-19, 15, 7], [-11, 10, 5], [-5, 17, 6], [2, 7, 4], [7, 13, 7], [15, 18, 5]].forEach(([a, b, w]) => { win.rect(wx + a, wy + b, w, 27 - b, "#26324e"); win.dot(wx + a + 2, wy + b + 3, "#f7cf6a"); });
    if (scene === "commute") for (let i = 0; i < 16; i++) { const rx = wx - 18 + (i * 7) % 37, ry = wy - 14 + ((i * 11 + t * 3) % 38); if (win.get(rx, ry)) win.line(rx, ry, rx - 1, ry + 3, "#cfe3f5"); }
    win.outline("#8a5a3c"); L.over(win);
    L.rect(wx - .5, wy - 18, 2, 45, "#8a5a3c").rect(wx - 19, wy + 6, 39, 2, "#8a5a3c").rect(wx - 23, wy + 27, 47, 3, "#b67a4f");
    // pendant lamp
    if (!alert && !(who === "mug" && scene === "break")) L.rect(156, 0, 1, 11, "#59607a").poly([[150, 11], [163, 11], [168, 20], [145, 20]], "#2f7f86").rect(153, 20, 7, 2, scene === "sleep" ? "#59607a" : "#ffe9a8");
    // corkboard
    L.rect(153, 34, 38, 27, "#8a5a3c").rect(155, 36, 34, 23, "#c08a5c");
    L.rect(158, 39, 9, 9, "#ffe27a").rect(170, 38, 8, 6, "#f6f3ea").rect(180, 41, 7, 9, "#8fd0c4").rect(168, 48, 10, 8, "#f29a9a").rect(158, 52, 7, 4, "#f6f3ea");
    [[162, 39], [174, 38], [183, 41], [173, 48]].forEach(([a, b]) => L.dot(a, b, "#d8435a"));
  }
  function desk(L) {
    L.rect(14, DESK, 172, 5, "#c98a52").rect(14, DESK, 172, 1, "#e9b57c").rect(14, DESK + 4, 172, 1, "#8a5a3c");
    for (const s of [24, 170]) L.poly([[s, DESK + 5], [s + 6, DESK + 5], [s + (s < 90 ? 0 : 9), 116], [s + (s < 90 ? -4 : 5), 116]], "#8a5a3c");
  }

  // ---- everything on, or in front of, the desk ----------------------------
  function props(L, k, a, arms) {
    const { x, t, scene, o } = k, add = (fn) => { const l = new Layer(); fn(l); l.outline(INK); L.over(l); };
    if (!["match", "focus", "break", "music"].includes(scene)) add((l) => { l.rect(158, 74, 9, 12, "#c9613a").rect(156, 73, 13, 3, "#de7a50").arm([162, 73], [158, 66], [154, 64], "#4fa86a", 2).arm([162, 73], [166, 64], [171, 62], "#6cc587", 2).arm([162, 73], [162, 64], [162, 58], "#4fa86a", 2); });
    if (scene === "work") add((l) => {
      l.poly([[x - 17, 73], [x + 17, 73], [x + 19, 85], [x - 19, 85]], "#c3ccd8").rect(x - 20, 84, 41, 2, "#8e99a8").oval(x, 79, 2, 2, o.acc || o.hat || o.cap || o.boot);
      for (let i = 0; i < 3; i++) if ((t + i * 5) % 15 < 8) l.dot(x - 24 - i * 3, 78 - ((t + i * 5) % 15), "#8fd0ff");
    });
    // the raven's hoard of shiny things lives where the others keep books
    if (k.who === "raven" && !["commute", "match", "break", "sleep"].includes(scene)) add((l) => {
      l.oval(40, 83, 5, 2, "#f4c542").oval(49, 83, 5, 2, "#e0a92c").oval(45, 79, 5, 2, "#f4c542").poly([[53, 78], [57, 74], [61, 78], [57, 85]], "#5ee0e0").line(33, 84, 37, 71, "#c3ccd8", 2).oval(37, 69, 2, 3, "#e8eef4");
      if (scene === "done") l.rect(43, 64, 4, 4, "#ffe27a").rect(43, 71, 4, 4, "#ffe27a").rect(42, 75, 3, 2, "#ffe27a");
      const g = (t >> 2) % 4; l.dot([39, 56, 46, 37][g], [82, 77, 78, 68][g], "#fff");
    });
    else if (scene === "work") add((l) => { [[32, "#4b9c8c"], [28, "#e2b13c"], [31, "#c9506a"]].forEach(([w, c], i) => l.rect(28 + i, 82 - i * 4, w - i * 2, 4, c)); });
    if (scene === "commute") add((l) => { l.oval(48, 85, 13, 12, "#e8453c").rect(34, 86, 29, 12, null).rect(61, 82, 4, 4, "#e8453c"); for (const s of [-6, 0, 6]) l.line(48 + s, 76 + Math.abs(s) / 3, 48 + s * 1.3, 82, "#fff", 2); });
    if (scene === "match") add((l) => { l.rect(141, 61, 36, 24, "#59607a").rect(144, 64, 24, 18, "#3f9b55").line(155, 60, 149, 52, "#8b93b0").line(158, 60, 166, 51, "#8b93b0").rect(171, 66, 3, 3, "#f2c230").rect(171, 73, 3, 3, "#d8435a").rect(156, 64, 1, 18, "#dff3e2").oval(156, 73, 3, 3, "#dff3e2").oval(156, 73, 2, 2, "#3f9b55").rect(149 + (t % 14), 71 + wave(t, 9, 3), 2, 2, "#ffffff"); });
    if (scene === "music") add((l) => { const p = t % 10 < 5 ? 1 : 0; l.rect(138, 66, 38, 19, "#d8435a").rect(143, 61, 28, 2, "#59607a").rect(143, 61, 2, 5, "#59607a").rect(169, 61, 2, 5, "#59607a").rect(151, 69, 12, 6, "#ffe9a8"); for (const c of [145, 169]) l.oval(c, 76, 5 + p, 5 + p, INK).oval(c, 76, 2 + p, 2 + p, "#c3ccd8"); for (let i = 0; i < 4; i++) l.rect(152 + i * 3, 78 - ((t + i * 3) % 5) + 3, 2, ((t + i * 3) % 5) + 1, "#ffe27a"); });
    if (scene === "focus") {
      add((l) => { const f = (t >> 3) % 6; l.poly([[138, 62], [156, 62], [148, 73], [156, 84], [138, 84], [146, 73]], "#dfeaf2").poly([[140 + f / 2, 64 + f], [154 - f / 2, 64 + f], [147, 73]], "#f4c542").poly([[147, 81 - f], [154, 84], [140, 84]], "#f4c542").rect(147, 72, 1, 10, "#f4c542").rect(136, 59, 23, 3, "#c98a52").rect(136, 83, 23, 3, "#c98a52"); });
      add((l) => { l.poly([[x - 18, 79], [x + 18, 79], [x + 22, 86], [x - 22, 86]], "#ffffff"); for (let i = 0; i < 3; i++) l.rect(x - 14, 80 + i * 2, 12 + ((t >> 2) + i * 5) % 14, 1, "#7f8aa8"); });
    }
    if (scene === "break" && k.who !== "mug") {
      add((l) => l.arm([143, 70], [154, 50], [165, 70], "#8a5a3c", 3).oval(154, 77, 13, 9, "#d8543f").rect(141, 83, 27, 3, "#a83a2b").poly([[144, 80], [132, 70], [136, 67], [146, 73]], "#d8543f").oval(154, 67, 4, 2, "#f4ead6"));
    }
    if (scene === "sleep") add((l) => l.oval(x, 84, 30, 6, "#dfe6f5").rect(x - 31, 87, 63, 9, null));
    // arms and hands go over props
    const l = new Layer(); arms(l); l.outline(); L.over(l);
  }

  // ---- hats and extras on the head ---------------------------------------
  function headgear(L, k, a) {
    const { x, t, scene } = k, y = a.top, add = (fn) => { const l = new Layer(); fn(l); l.outline(INK); L.over(l); };
    if (scene === "music") { add((l) => { const w = a.headW + 2; for (const s of [-1, 1]) l.line(x + s * w, a.eyeY, x + s * w, y + 8, "#f4c542", 3).line(x + s * w, y + 8, x + s * w * .6, y - 3, "#f4c542", 3).line(x + s * w * .6, y - 3, x, y - 5, "#f4c542", 3).oval(x + s * (w + 1), a.eyeY + 2, 4, 7, "#ffdf7a"); });
      for (let i = 0; i < 2; i++) { const s = (t + i * 14) % 28, nx = x + 34 + i * 7 + wave(t + i * 6, 14, 2), ny = 46 - s; if (ny > 8) L.rect(nx, ny, 1, 7, "#f2c230").oval(nx - 1, ny + 7, 1.5, 1, "#f2c230").rect(nx, ny, 4, 2, "#f2c230"); } }
    if (scene === "sleep") { add((l) => { const w = a.headW - 3; l.poly([[x - w, y + 7], [x + w, y + 7], [x + w + 10, y + 14], [x + 4, y - 11]], "#4c62b8").rect(x - w - 1, y + 5, w * 2 + 3, 4, LINE).oval(x + w + 10, y + 15, 3, 3, LINE); }); 
      for (let i = 0; i < 3; i++) { const s = (t + i * 12) % 36; L.text("Z", x + 30 + i * 3 + s / 5, 44 - s, "#a9b8ee", i === 1 ? 2 : 1); } }
    if (a.steam && scene !== "sleep" && scene !== "commute") {
      const c = "#ffffff", c2 = "#a9b4c2";
      if (scene === "needs") { for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const q = (t + i * 4) % 12; L.oval(x + s * (s > 0 ? 14 : 20) + s * q * .8, y - 1 - q, 1 + q / 4, 1 + q / 5, i ? c : c2); } }
      else if (scene === "done") L.oval(x - 3, y - 11, 3, 3, "#ff8aa0").oval(x + 4, y - 11, 3, 3, "#ff8aa0").poly([[x - 7, y - 10], [x + 8, y - 10], [x, y - 2]], "#ff8aa0");
      else if (scene === "focus") for (let i = 0; i < 18; i++) L.rect(x, y - 2 - i, 2, 1, (i + t) % 6 < 4 ? c : c2);
      else if (scene === "match") for (let i = 0; i < 3; i++) { const q = (t + i * 6) % 18; L.oval(x - 8 + i * 8, y - 1 - q * .7, 2, 2, i % 2 ? c : "#4c8dff"); }
      else if (scene !== "break" && scene !== "music") for (const s of [-9, 0, 9]) for (let i = 0; i < 14; i++) L.rect(x + s + Math.round(Math.sin((i + t / 2 + s) / 2.4) * 2), y - 2 - i, 2, 1, i > 9 ? c2 : c);
    }
  }

  // ---- compose ------------------------------------------------------------
  const scenes = [
    ["work", "Claude working"], ["needs", "Claude needs you"], ["done", "Claude finished"], ["commute", "Commute in the rain"],
    ["match", "Chelsea match on"], ["music", "Spotify playing"], ["focus", "Focus timer"], ["break", "Tea break"], ["sleep", "Night"],
  ];

  function render({ who = "fox", look = "a", scene = "work", t = 0, label = "" }) {
    const c = cast[who], o = c.looks.find((l) => l.id === look) || c.looks[0];
    const jump = scene === "done" ? -Math.abs(wave(t, 10, 5)) : scene === "sleep" ? 6 + wave(t, 30, 1) : scene === "needs" ? -2 : wave(t, 20, 1);
    const k = { x: 100, y: jump, t, scene, o, who }, a = c.at(k);
    a.lid = o.main; a.lash = who === "raven" || o.speck || (who === "fox" && look === "b") ? LINE : INK;
    const L = new Layer();
    room(L, scene, t, who);
    // legs and feet under the desk
    const legs = new Layer(), leg = o.sock || o.limb || o.dark, foot = o.sock || o.foot || o.boot || "#59607a", up = scene === "done" ? jump : 0;
    for (const s of [-1, 1]) { const tap = scene === "music" && t % 10 < 5 && s === 1 ? -2 : 0; legs.rect(100 + s * 8 - 2, 92, 4, 18 + up, leg).oval(100 + s * 10, 112 + up + tap, 6, 3, foot); }
    L.over(legs.outline());
    const B = new Layer(); c.body(B, k); L.over(B.outline());
    const E = new Layer(); eyes(E, k.x, a, scene, t); L.over(E); if (c.front) c.front(L, k);
    headgear(L, k, a);
    desk(L);
    const col = o.vest ? o.main : o.hood ? o.acc : o.limb || o.main, hand = who === "fox" ? o.sock : who === "mug" ? LINE : o.limb || o.dark;
    const S = (s) => [100 + s * a.sho, a.shoY];
    props(L, k, a, (l) => {
      const put = (s, e, h) => { l.arm(S(s), e, h, col, 3); l.oval(h[0], h[1], 3, 3, hand); };
      const tap = t % 4 < 2 ? 1 : 0;
      if (scene === "work") { put(-1, [72, 84], [82, 82 + tap]); put(1, [128, 84], [118, 83 - tap]); }
      else if (scene === "needs") {
        put(-1, [66, 88], [74, 85]);
        const wv = wave(t, 8, 3); put(1, [136, 74], [139 + wv, 50]);
        l.rect(138 + wv, 34, 3, 18, "#8a5a3c").rect(127 + wv, 8, 25, 27, "#ffffff").rect(138 + wv, 12, 4, 12, "#d8202f").rect(138 + wv, 27, 4, 4, "#d8202f");
      }
      else if (scene === "done") { const w = wave(t, 6, 3); put(-1, [64, 66], [66 + w, 42 + jump]); put(1, [136, 66], [134 - w, 42 + jump]); }
      else if (scene === "commute") {
        put(-1, [70, 86], [76, 83]);
        l.oval(118, 20, 33, 14, "#f2c230").rect(84, 21, 69, 15, null); for (const q of [-18, -6, 6, 18]) l.line(118 + q / 3, 7, 118 + q * 1.1, 20, "#c99712");
        for (let q = -28; q <= 28; q += 11) l.oval(118 + q, 21, 5, 2, "#f2c230"); l.line(119, 24, 132, 68, "#8a5a3c", 2); put(1, [132, 86], [131, 66]);
      }
      else if (scene === "match") {
        const w = wave(t, 8, 2);
        for (let i = 0; i <= 72; i++) l.rect(64 + i, 11 + Math.round(Math.sin(i / 72 * Math.PI) * 4 + w * Math.cos(i / 72 * Math.PI)), 1, 8, i % 16 < 9 ? "#2456b8" : "#ffffff");
        for (const q of [61, 137]) for (let j = 0; j < 9; j += 2) l.rect(q, 11 + j + (q < 90 ? w : -w), 3, 1, "#ffffff");
        put(-1, [58, 62], [65, 18 + w]); put(1, [142, 62], [135, 18 - w]);
      }
      else if (scene === "music") { const w = wave(t, 10, 4); put(-1, [66, 82], [68, 62 + w]); put(1, [134, 84], [128, 64 - w]); }
      else if (scene === "focus") { put(-1, [70, 88], [82, 84]); const p = (t >> 1) % 8; put(1, [130, 86], [106 + p, 80]); l.line(106 + p, 78, 111 + p, 70, "#f2c230", 2); }
      else if (scene === "break" && who === "mug") {
        // top-up: kettle tips over the rim
        l.poly([[126, 20], [146, 13], [153, 30], [133, 37]], "#c3ccd8").poly([[129, 27], [133, 36], [113, 33], [114, 29]], "#8e99a8").arm([129, 18], [131, 4], [145, 12], "#8a5a3c", 3); put(-1, [66, 88], [74, 85]); put(1, [146, 66], [146, 32]);
      }
      else if (scene === "break") { put(1, [130, 88], [122, 84]); put(-1, [66, 88], [73, 77 + wave(t, 24, 1)]); }
      else { put(-1, [68, 88], [84, 87]); put(1, [132, 88], [116, 87]); }
    });
    if (scene === "break") {
      if (who === "mug") { L.line(113, 34, 109, 45 + jump, "#b5652b", 2).oval(108, 46 + jump, 4, 1, "#e8b46a"); }
      else { const c = new Layer(), cy = 63 + wave(t, 24, 1); c.arm([68, cy + 3], [60, cy + 7], [68, cy + 11], "#f6f3ea", 2).rect(68, cy, 13, 14, "#f6f3ea").rect(68, cy + 4, 13, 3, "#3d7fc4").rect(69, cy, 11, 2, "#b5652b"); L.over(c.outline(INK)).oval(68, cy + 12, 3, 3, hand);
        for (const s of [0, 6]) for (let i = 0; i < 9; i++) L.dot(71 + s + Math.round(Math.sin((i + t / 2 + s) / 2) * 1.5), cy - 3 - i, i > 6 ? "#8b93a7" : "#fff"); }
    }
    if (label) { L.text(label, 7, 4, INK, 2).text(label, 6, 3, "#f6f3ea", 2); }
    if (scene === "done") for (let i = 0; i < 26; i++) L.rect((i * 37) % W, (i * 23 + t * 2) % 84, 2, 1 + (i % 2), ["#f2c230", "#d8435a", "#4c8dff", "#3ddc84", "#ff8aa0"][i % 5]);
    return L;
  }

  function draw(canvas, opts) {
    if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
    const L = render(opts), ctx = canvas.getContext("2d"), img = ctx.createImageData(W, H), d = new Uint32Array(img.data.buffer);
    for (let i = 0; i < d.length; i++) d[i] = rgba(L.p[i] || INK);
    ctx.putImageData(img, 0, 0);
  }
  const memo = {};
  function rgba(c) { if (memo[c]) return memo[c]; let s = c.slice(1); if (s.length === 3) s = [...s].map((q) => q + q).join(""); const n = parseInt(s, 16); return (memo[c] = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0); }

  window.AV = { draw, cast, scenes, W, H };
})();
