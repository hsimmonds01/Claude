/*
 * Small surprises: boops, party hats, Santa, a secret code, quips.
 *
 * Rules that keep this harmless:
 *  - It only ever swaps the buddy picture (dress), adds a short note on the
 *    clock, or replaces the time under "All quiet". Never hides data.
 *  - It never acts while Claude needs you / is working / is done.
 *  - Everything runs inside try/catch: a bug here must not stop a data screen.
 *  - config.fun.enabled = false turns the whole lot off.
 * Missing art or missing CT.fx simply means the egg is invisible.
 */
(function () {
  "use strict";
  const CT = window.CT;

  const BOOP_MS = 2500;
  const PARTY_HAT_MS = 30000, PARTY_CONFETTI_MS = 8000, CODE_WINDOW_MS = 4000;
  const SNOW_MS = 20000, SNOW_EVERY_MS = 10 * 60e3;

  const on = () => !(CT.config.fun && CT.config.fun.enabled === false);
  const safe = (fn, fallback) => { try { return fn(); } catch (e) { console.warn("[eggs]", e); return fallback; } };
  // CT.fx is made separately and may be absent: then the effect just does not show.
  const fx = (name, ms) => safe(() => { if (CT.fx && CT.fx.play) CT.fx.play(name, ms); });
  const fxBusy = () => safe(() => !!(CT.fx && CT.fx.playing && CT.fx.playing()), false);

  // ---- dates ---------------------------------------------------------------

  // Birthday lives only in the git-ignored config.local.js, as "MM-DD".
  // Anything malformed is ignored rather than guessed at.
  const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function parseBirthday(v) {
    const m = /^(\d{2})-(\d{2})$/.exec(typeof v === "string" ? v : "");
    if (!m) return null;
    const month = Number(m[1]), day = Number(m[2]);
    return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1] ? { month, day } : null;
  }
  function isBirthday(t) {
    const b = parseBirthday(CT.config.birthday);
    return !!b && b.month === t.month && b.day === t.day;
  }
  // From 18:00 on New Year's Eve to the end of 1 January.
  const isNewYear = (t) => (t.month === 12 && t.day === 31 && t.hour >= 18) || (t.month === 1 && t.day === 1);
  const isSanta = (t) => t.month === 12 && t.day >= 1 && t.day <= 26;

  // Which hat for this date: "party", "santa" or null. Birthday > New Year > Santa.
  function costumeFor(date) {
    if (!on()) return null;
    const t = CT.london(date || CT.now());
    return isBirthday(t) || isNewYear(t) ? "party" : isSanta(t) ? "santa" : null;
  }

  // The fox watches the countdown at midnight: 00:00-00:30 on 1 Jan it is awake
  // and partying instead of asleep (the clock keeps its night layout and dimmer).
  const isMidnightParty = (t) => t.month === 1 && t.day === 1 && t.minutes < 30;

  // A short line for the clock ("" = nothing). Friday only when no date egg is on.
  function clockNote(date) {
    return safe(() => {
      if (!on()) return "";
      const t = CT.london(date || CT.now());
      if (isBirthday(t)) return "Happy birthday!";
      if (t.month === 1 && t.day === 1) return "Happy New Year!";
      if (isNewYear(t)) return "New Year's Eve!";
      if (!costumeFor(date) && t.weekday === 5 && t.hour >= 16) return "Friday!";
      return "";
    }, "");
  }

  // ---- quips (claude screen, "All quiet") -----------------------------------
  // Each must fit 180px at 17px (checked in the browser; max 21 characters).
  const DAY_QUIPS = [
    "Mug is full. Fox too.", "Steady as she goes.", "Nothing on fire. Yet.", "Quietly judging you.",
    "Fox is on standby.", "Peace. Suspicious.", "All very civilised.", "Biscuit o'clock?",
    "Mug is half full.", "Do carry on.", "Tail-wag of approval", "Ears up. Nothing yet",
    "Brew now, worry later", "A rather calm one.", "Mug on, fox ready.", "Terribly well behaved",
    "Coffee level: decent.", "Just fox things.", "Awaiting your genius.", "Fox is mildly smug.",
    "Lovely and boring.", "Nothing to report.", "Not a squeak. Odd.", "Fox has opinions.",
  ];
  const NIGHT_QUIPS = ["Zzz. Do not disturb.", "Fox is off. Shh.", "Mug gone cold. Zzz."];

  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h; }

  // Changes hourly. Stepping by 5 (coprime with 24 and 3) means two
  // neighbouring hours never repeat, and a day cycles through everything.
  function quipFor(date) {
    return safe(() => {
      if (!on()) return null;
      const d = date || CT.now();
      const t = CT.london(d);
      const pool = CT.isNight(d) ? NIGHT_QUIPS : DAY_QUIPS;
      return pool[(hash(t.ymd) + t.hour * 5) % pool.length];
    }, null);
  }

  // ---- live state -----------------------------------------------------------

  const lastBase = {};          // screen id -> the scene it asked for (before dressing)
  let boopUntil = 0, boopScreen = null;
  let partyUntil = 0;
  let codeNext = 0, codeStart = 0;
  let lastSnow = 0;
  const fired = {};             // "one shot per day" markers

  // Add a costume to a base scene: hello -> hello-santa, idle -> idle-party.
  const hats = (scene, costume) => (costume && (scene === "hello" || scene === "idle") ? scene + "-" + costume : scene);

  function dress(scene, screenId) {
    return safe(() => {
      lastBase[screenId] = scene;
      if (!on()) return scene;
      const now = Date.now();
      // 1. Boop. Only on the two resting scenes; sleeping gets a one-eyed peek.
      if (now < boopUntil && boopScreen === screenId) {
        if (scene === "hello" || scene === "idle") return scene + "-boop";
        if (scene === "sleep") return "sleep-peek";
      }
      // 2. Secret code party hat.
      if (now < partyUntil) { const s = hats(scene, "party"); if (s !== scene) return s; }
      // 3. Dates. Midnight on 1 Jan wakes the sleeping fox on the clock.
      const t = CT.london();
      if (scene === "sleep" && screenId === "clock" && isMidnightParty(t)) return "idle-party";
      return hats(scene, costumeFor());
    }, scene);
  }

  function boop(screenId) {
    const now = Date.now();
    if (now < boopUntil) return;
    const base = lastBase[screenId];
    const calm = screenId === "clock" ? base === "hello" || base === "sleep" : base === "idle" || base === "sleep";
    if (!calm) return;
    boopUntil = now + BOOP_MS;
    boopScreen = screenId;
    if (base !== "sleep") fx("hearts", BOOP_MS);
    CT.refreshScene();
    setTimeout(() => safe(() => CT.refreshScene()), BOOP_MS + 100);
  }

  // Presets 1,2,3,4 within 4 seconds. Presets still navigate as normal.
  function codeStep(n, now) {
    if (n === 1) { codeStart = now; codeNext = 2; return; }
    if (n !== codeNext || now - codeStart > CODE_WINDOW_MS) { codeNext = 0; return; }
    codeNext++;
    if (n === 4) {
      codeNext = 0;
      partyUntil = now + PARTY_HAT_MS;
      fx("confetti", PARTY_CONFETTI_MS);
    }
  }

  function onAction(action, screenId) {
    safe(() => {
      if (!on()) return;
      if (/^preset[1-4]$/.test(action)) codeStep(Number(action.slice(-1)), Date.now());
      else codeNext = 0;
      if ((action === "select" || action === "tap") && (screenId === "clock" || screenId === "claude")) boop(screenId);
    });
  }

  function once(key, fn) { if (!fired[key]) { fired[key] = true; fn(); } }

  // Called every second. Effects only play while the clock is showing.
  function tick(now, screenId) {
    safe(() => {
      if (!on() || screenId !== "clock") return;
      const t = CT.london(now);
      if (isBirthday(t)) once("bday" + t.ymd, () => fx("confetti", 6000));
      if (t.month === 1 && t.day === 1 && t.minutes < 5) once("ny" + t.year, () => fx("fireworks", 30000));
      if (!costumeFor(now) && t.weekday === 5 && t.minutes >= 17 * 60 && t.minutes < 17 * 60 + 5) {
        once("fri" + t.ymd, () => fx("confetti", 5000));
      }
      // Gentle snow: when first shown, then every ~10 minutes, daytime only.
      if (isSanta(t) && !CT.isNight(now) && Date.now() - lastSnow >= SNOW_EVERY_MS && !fxBusy()) {
        lastSnow = Date.now();
        fx("snow", SNOW_MS);
      }
    });
  }

  CT.eggs = { dress, onAction, tick, costumeFor, quipFor, clockNote, parseBirthday, DAY_QUIPS, NIGHT_QUIPS };
})();
